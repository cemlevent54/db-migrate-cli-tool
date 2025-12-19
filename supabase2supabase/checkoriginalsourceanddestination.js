const database = require("./database");

// Get optional table name from command line arguments
const specificTable = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to get Source table row count
async function getSourceTableRowCount(tableName) {
    try {
        const data = await database.getSourceTableData(tableName);
        return data.length;
    } catch (error) {
        console.log(`   ⚠️ Source ${tableName}: ${error.message}`);
        return -1; // Error indicator
    }
}

// Function to get Destination table row count
async function getDestTableRowCount(tableName, pool) {
    try {
        const result = await pool.query(`SELECT COUNT(*) as count FROM "${tableName}"`);
        return parseInt(result.rows[0].count);
    } catch (error) {
        console.log(`   ⚠️ Destination ${tableName}: ${error.message}`);
        return -1; // Error indicator
    }
}

// Function to compare a single table
async function compareTable(sourceTableName, destTableName, sourcePool, destPool) {
    console.log(`\n🔍 ${sourceTableName} / ${destTableName} karşılaştırması yapılıyor...`);

    const sourceCount = await getSourceTableRowCount(sourceTableName);
    const destCount = await getDestTableRowCount(destTableName, destPool);

    if (sourceCount === -1 && destCount === -1) {
        console.log(`   ❌ Her iki veritabanında da tablo bulunamadı`);
        return {
            sourceTable: sourceTableName,
            destTable: destTableName,
            sourceCount: 0,
            destCount: 0,
            match: false,
            status: 'BOTH_MISSING'
        };
    } else if (sourceCount === -1) {
        console.log(`   ⚠️ Source'da tablo bulunamadı, Destination'da ${destCount} satır`);
        return {
            sourceTable: sourceTableName,
            destTable: destTableName,
            sourceCount: 0,
            destCount,
            match: false,
            status: 'SOURCE_MISSING'
        };
    } else if (destCount === -1) {
        console.log(`   ⚠️ Destination'da tablo bulunamadı, Source'da ${sourceCount} satır`);
        return {
            sourceTable: sourceTableName,
            destTable: destTableName,
            sourceCount,
            destCount: 0,
            match: false,
            status: 'DEST_MISSING'
        };
    } else {
        const match = sourceCount === destCount;
        const status = match ? 'MATCH' : 'DIFFERENT';
        console.log(`   📊 Source: ${sourceCount} | Destination: ${destCount} | ${match ? '✅' : '❌'} ${match ? 'EŞLEŞİYOR' : 'EŞLEŞMİYOR'}`);
        return {
            sourceTable: sourceTableName,
            destTable: destTableName,
            sourceCount,
            destCount,
            match,
            status
        };
    }
}

// Main comparison function
(async () => {
    console.log("🔄 Source ve Destination Supabase bağlantıları kuruluyor...");

    try {
        // Initialize Source connection
        const sourceInit = await database.initializeDatabases();
        if (!sourceInit.source) {
            console.log("❌ Source bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        // Initialize Destination connection
        const destInit = await database.initializeDestinationDatabase();
        if (!destInit.destination) {
            console.log("❌ Destination bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ Source ve Destination Supabase bağlantıları başarılı!");
        console.log("=".repeat(80));

        // Get connections
        const sourcePool = database.getSourceConnection();
        const destPool = database.getDestConnection();

        let results = [];

        if (specificTable) {
            // Compare specific table
            console.log(`\n🎯 Belirli tablo karşılaştırması: ${specificTable}`);
            console.log("=".repeat(80));

            const result = await compareTable(specificTable, specificTable.toLowerCase(), sourcePool, destPool);
            results.push(result);

        } else {
            // Compare all tables
            console.log("\n🔍 Tüm tablolar karşılaştırılıyor...");
            console.log("=".repeat(80));

            // Get Source table names
            const sourceTables = await database.getSourceTableNames();
            console.log(`📋 Source'dan ${sourceTables.length} tablo bulundu`);

            // Get Destination table names
            const destTables = await database.getDestTableNames();
            console.log(`📋 Destination'dan ${destTables.length} tablo bulundu`);

            // Compare each Source table with corresponding Destination table (lowercase)
            for (let i = 0; i < sourceTables.length; i++) {
                const sourceTable = sourceTables[i];
                const destTable = sourceTable.toLowerCase();

                console.log(`\n🔍 [${i + 1}/${sourceTables.length}] ${sourceTable} / ${destTable} karşılaştırması başlıyor...`);

                const result = await compareTable(sourceTable, destTable, sourcePool, destPool);
                results.push(result);
            }
        }

        // Generate summary report
        console.log("\n📋 Karşılaştırma Raporu");
        console.log("=".repeat(80));

        const matches = results.filter(r => r.match);
        const mismatches = results.filter(r => !r.match);
        const sourceMissing = results.filter(r => r.status === 'SOURCE_MISSING');
        const destMissing = results.filter(r => r.status === 'DEST_MISSING');
        const bothMissing = results.filter(r => r.status === 'BOTH_MISSING');

        console.log(`\n✅ Eşleşen Tablolar (${matches.length}):`);
        console.log("-".repeat(60));
        matches.forEach(result => {
            console.log(`   ${result.sourceTable} / ${result.destTable}: ${result.sourceCount} satır`);
        });

        if (mismatches.length > 0) {
            console.log(`\n❌ Eşleşmeyen Tablolar (${mismatches.length}):`);
            console.log("-".repeat(60));
            mismatches.forEach(result => {
                if (result.status === 'DIFFERENT') {
                    console.log(`   ${result.sourceTable} / ${result.destTable}: Source(${result.sourceCount}) ≠ Destination(${result.destCount})`);
                } else if (result.status === 'SOURCE_MISSING') {
                    console.log(`   ${result.sourceTable} / ${result.destTable}: Source(YOK) ≠ Destination(${result.destCount})`);
                } else if (result.status === 'DEST_MISSING') {
                    console.log(`   ${result.sourceTable} / ${result.destTable}: Source(${result.sourceCount}) ≠ Destination(YOK)`);
                }
            });
        }

        if (destMissing.length > 0) {
            console.log(`\n⚠️ Source'da Olup Destination'da Olmayan Tablolar (${destMissing.length}):`);
            console.log("-".repeat(60));
            destMissing.forEach(result => {
                console.log(`   ${result.sourceTable} → ${result.destTable} (Destination'de oluşturulmalı)`);
            });
        }

        if (bothMissing.length > 0) {
            console.log(`\n⚠️ Her İki Veritabanında da Bulunmayan Tablolar (${bothMissing.length}):`);
            console.log("-".repeat(60));
            bothMissing.forEach(result => {
                console.log(`   ${result.sourceTable} / ${result.destTable}`);
            });
        }

        // Statistics
        const totalSourceRows = results.reduce((sum, r) => sum + r.sourceCount, 0);
        const totalDestRows = results.reduce((sum, r) => sum + r.destCount, 0);
        const totalTables = results.length;

        console.log("\n📊 İstatistikler:");
        console.log("-".repeat(40));
        console.log(`📋 Toplam Tablo: ${totalTables}`);
        console.log(`✅ Eşleşen: ${matches.length} (${((matches.length / totalTables) * 100).toFixed(1)}%)`);
        console.log(`❌ Eşleşmeyen: ${mismatches.length} (${((mismatches.length / totalTables) * 100).toFixed(1)}%)`);
        console.log(`📊 Toplam Source Satır: ${totalSourceRows.toLocaleString()}`);
        console.log(`📊 Toplam Destination Satır: ${totalDestRows.toLocaleString()}`);
        console.log(`📈 Toplam Satır Farkı: ${Math.abs(totalSourceRows - totalDestRows).toLocaleString()}`);

        if (matches.length === totalTables) {
            console.log("\n🎉 Tüm tablolar başarıyla eşleşiyor!");
        } else {
            console.log(`\n⚠️ ${mismatches.length} tabloda eşleşmeyenlik var. Kontrol edilmesi önerilir.`);

            if (destMissing.length > 0) {
                console.log(`\n💡 Destination'de eksik ${destMissing.length} tablo için aktarım yapılması önerilir:`);
                destMissing.forEach(result => {
                    console.log(`   npm run transferdataandtables ${result.sourceTable} ${result.destTable}`);
                });
            }
        }

        console.log("=".repeat(80));

    } catch (error) {
        console.error("❌ Karşılaştırma sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections
    await database.closeAllConnections();
    process.exit(0);

})().catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});

