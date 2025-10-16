const database = require("./database");

// Get optional table name from command line arguments
const specificTable = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to get table row count
async function getTableRowCount(tableName, connection, isDestination = false) {
    try {
        const [rows] = await connection.execute(`SELECT COUNT(*) as count FROM ${tableName}`);
        return rows[0].count;
    } catch (error) {
        console.log(`   ⚠️ ${isDestination ? 'Destination' : 'Source'} ${tableName}: ${error.message}`);
        return -1; // Error indicator
    }
}

// Function to compare a single table
async function compareTable(tableName, sourceConnection, destConnection) {
    console.log(`\n🔍 ${tableName} tablosu karşılaştırılıyor...`);

    const sourceCount = await getTableRowCount(tableName, sourceConnection, false);
    const destCount = await getTableRowCount(tableName, destConnection, true);

    if (sourceCount === -1 && destCount === -1) {
        console.log(`   ❌ Her iki veritabanında da tablo bulunamadı`);
        return { table: tableName, sourceCount: 0, destCount: 0, match: false, status: 'BOTH_MISSING' };
    } else if (sourceCount === -1) {
        console.log(`   ⚠️ Source'da tablo bulunamadı, Destination'da ${destCount} satır`);
        return { table: tableName, sourceCount: 0, destCount, match: false, status: 'SOURCE_MISSING' };
    } else if (destCount === -1) {
        console.log(`   ⚠️ Destination'da tablo bulunamadı, Source'da ${sourceCount} satır`);
        return { table: tableName, sourceCount, destCount: 0, match: false, status: 'DEST_MISSING' };
    } else {
        const match = sourceCount === destCount;
        const status = match ? 'MATCH' : 'DIFFERENT';
        console.log(`   📊 Source: ${sourceCount} | Destination: ${destCount} | ${match ? '✅' : '❌'} ${match ? 'EŞLEŞİYOR' : 'EŞLEŞMİYOR'}`);
        return { table: tableName, sourceCount, destCount, match, status };
    }
}

// Main comparison function
(async () => {
    console.log("🔄 Source ve Destination MySQL bağlantıları kuruluyor...");

    try {
        // Initialize transfer databases (both source and destination MySQL)
        const init = await database.initializeTransferDatabases();
        if (!init.source || !init.destination) {
            console.log("❌ Bağlantılar kurulamadı. .env ayarlarını kontrol edin.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ Source ve Destination MySQL bağlantıları başarılı!");
        console.log("=".repeat(80));

        // Get connections
        const sourceConnection = database.getMySQLConnection();
        const destConnection = database.getDestMySQLConnection();

        let results = [];

        if (specificTable) {
            // Compare specific table
            console.log(`\n🎯 Belirli tablo karşılaştırması: ${specificTable}`);
            console.log("=".repeat(80));

            const result = await compareTable(specificTable, sourceConnection, destConnection);
            results.push(result);

        } else {
            // Compare all tables
            console.log("\n🔍 Tüm tablolar karşılaştırılıyor...");
            console.log("=".repeat(80));

            // Get table lists from both databases
            const sourceTables = await database.getMySQLTableNames();
            const destTables = await database.getDestMySQLTableNames();

            // Get unique table names (union of both)
            const allTables = [...new Set([...sourceTables, ...destTables])];

            console.log(`📋 Toplam ${allTables.length} tablo bulundu:`);
            console.log(`   - Source: ${sourceTables.length} tablo`);
            console.log(`   - Destination: ${destTables.length} tablo`);
            console.log(`   - Ortak: ${sourceTables.filter(t => destTables.includes(t)).length} tablo`);

            // Compare each table
            for (let i = 0; i < allTables.length; i++) {
                const tableName = allTables[i];
                const result = await compareTable(tableName, sourceConnection, destConnection);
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
            console.log(`   ${result.table}: ${result.sourceCount} satır`);
        });

        if (mismatches.length > 0) {
            console.log(`\n❌ Eşleşmeyen Tablolar (${mismatches.length}):`);
            console.log("-".repeat(60));
            mismatches.forEach(result => {
                if (result.status === 'DIFFERENT') {
                    console.log(`   ${result.table}: Source(${result.sourceCount}) ≠ Destination(${result.destCount})`);
                } else if (result.status === 'SOURCE_MISSING') {
                    console.log(`   ${result.table}: Source(YOK) ≠ Destination(${result.destCount})`);
                } else if (result.status === 'DEST_MISSING') {
                    console.log(`   ${result.table}: Source(${result.sourceCount}) ≠ Destination(YOK)`);
                }
            });
        }

        if (bothMissing.length > 0) {
            console.log(`\n⚠️ Her İki Veritabanında da Bulunmayan Tablolar (${bothMissing.length}):`);
            console.log("-".repeat(60));
            bothMissing.forEach(result => {
                console.log(`   ${result.table}`);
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
