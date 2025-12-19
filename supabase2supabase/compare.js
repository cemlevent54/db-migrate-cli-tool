const database = require("./database");

// Get table name from command line arguments (optional)
const tableName = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to compare a single table
async function compareTable(sourceTableName, destTableName, index, total) {
    console.log(`\n🔍 [${index}/${total}] ${sourceTableName} / ${destTableName} karşılaştırması başlıyor...`);

    try {
        // Get row counts from both databases
        const sourceData = await database.getSourceTableData(sourceTableName);
        const sourceCount = sourceData.length;

        const destData = await database.getDestTableData(destTableName);
        const destCount = destData.length;

        // Compare row counts
        const rowCountMatch = sourceCount === destCount;

        console.log(`   📊 Source: ${sourceCount} satır | Destination: ${destCount} satır | ${rowCountMatch ? '✅' : '❌'} ${rowCountMatch ? 'EŞLEŞİYOR' : 'EŞLEŞMİYOR'}`);

        if (!rowCountMatch) {
            const diff = Math.abs(sourceCount - destCount);
            if (sourceCount > destCount) {
                console.log(`   ⚠️  Source'da ${diff} satır daha fazla`);
            } else {
                console.log(`   ⚠️  Destination'da ${diff} satır daha fazla`);
            }
        }

        return {
            tableName: sourceTableName,
            sourceCount,
            destCount,
            match: rowCountMatch,
            matchRate: Math.max(sourceCount, destCount) > 0 ? ((Math.min(sourceCount, destCount) / Math.max(sourceCount, destCount)) * 100).toFixed(2) : 100
        };

    } catch (error) {
        console.log(`   ❌ Hata: ${error.message}`);
        return {
            tableName: sourceTableName,
            sourceCount: 0,
            destCount: 0,
            match: false,
            matchRate: 0,
            error: error.message
        };
    }
}

// Initialize databases and compare table structures
database.initializeTransferDatabases().then(async () => {
    console.log("🚀 Veritabanı bağlantıları kuruldu!");

    try {
        if (tableName) {
            // Single table comparison
            console.log(`\n🔍 ${tableName} tablosu karşılaştırması başlıyor...`);

            const sourceTables = await database.getSourceTableNames();
            const destTables = await database.getDestTableNames();

            const sourceTableName = sourceTables.find(t => t.toLowerCase() === tableName.toLowerCase());
            const destTableName = destTables.find(t => t.toLowerCase() === tableName.toLowerCase());

            if (!sourceTableName || !destTableName) {
                console.log(`❌ ${tableName} tablosu bulunamadı`);
                await database.closeAllConnections();
                process.exit(1);
            }

            const result = await compareTable(sourceTableName, destTableName, 1, 1);

            console.log(`\n📊 KARŞILAŞTIRMA SONUCU:`);
            console.log(`📋 Tablo: ${result.tableName}`);
            console.log(`✅ Eşleşen Satırlar: ${Math.min(result.sourceCount, result.destCount)}`);
            console.log(`📊 Source Toplam: ${result.sourceCount} satır`);
            console.log(`📊 Destination Toplam: ${result.destCount} satır`);
            console.log(`📈 Eşleşme Oranı: ${result.matchRate}%`);

        } else {
            // All tables comparison
            console.log(`\n🔍 Tüm tablolar karşılaştırması başlıyor...`);

            // Get table names
            const sourceTables = await database.getSourceTableNames();
            const destTables = await database.getDestTableNames();

            console.log(`📋 Source'da ${sourceTables.length} tablo, Destination'da ${destTables.length} tablo bulundu`);

            // Find common tables (case-insensitive)
            const commonTables = [];

            for (const sourceTable of sourceTables) {
                const destTable = destTables.find(t => t.toLowerCase() === sourceTable.toLowerCase());
                if (destTable) {
                    commonTables.push({
                        source: sourceTable,
                        dest: destTable
                    });
                }
            }

            if (commonTables.length === 0) {
                console.log(`❌ Ortak tablo bulunamadı`);
                await database.closeAllConnections();
                process.exit(1);
            }

            console.log(`\n📋 ${commonTables.length} ortak tablo bulundu, karşılaştırılıyor...`);

            const results = [];

            // Compare each table
            for (let i = 0; i < commonTables.length; i++) {
                const { source, dest } = commonTables[i];
                const result = await compareTable(source, dest, i + 1, commonTables.length);
                results.push(result);
            }

            // Summary
            console.log("\n" + "=".repeat(80));
            console.log("📊 GENEL SONUÇ:");
            console.log("=".repeat(80));
            console.log(`${'Tablo Adı'.padEnd(25)} | ${'Source'.padEnd(8)} | ${'Dest'.padEnd(8)} | ${'Durum'.padEnd(12)} | ${'Oran'}`);
            console.log("=".repeat(80));

            let totalSource = 0;
            let totalDest = 0;
            let matchCount = 0;

            results.forEach(result => {
                const status = result.match ? '✅ EŞLEŞİYOR' : '❌ FARKLI';
                console.log(`${result.tableName.padEnd(25)} | ${result.sourceCount.toString().padEnd(8)} | ${result.destCount.toString().padEnd(8)} | ${status.padEnd(12)} | ${result.matchRate}%`);

                totalSource += result.sourceCount;
                totalDest += result.destCount;
                if (result.match) matchCount++;
            });

            console.log("=".repeat(80));
            console.log(`${'TOPLAM'.padEnd(25)} | ${totalSource.toString().padEnd(8)} | ${totalDest.toString().padEnd(8)} | ${`${matchCount}/${results.length}`.padEnd(12)} | ${((matchCount / results.length) * 100).toFixed(1)}%`);

            // Recommendations
            console.log(`\n💡 ÖNERİLER:`);
            const unmatchTables = results.filter(r => !r.match);

            if (unmatchTables.length === 0) {
                console.log(`🎉 Mükemmel! Tüm tablolar eşleşiyor. Migrasyon başarılı.`);
            } else {
                console.log(`⚠️  ${unmatchTables.length} tabloda fark var:`);
                unmatchTables.forEach(table => {
                    console.log(`   - ${table.tableName}: Source(${table.sourceCount}) vs Destination(${table.destCount})`);
                });
                console.log(`\n💡 Eksik verileri migrate etmek için:`);
                unmatchTables.forEach(table => {
                    if (table.sourceCount > table.destCount) {
                        console.log(`   npm run migrate ${table.tableName} ${table.tableName.toLowerCase()}`);
                    }
                });
            }
        }

    } catch (error) {
        console.error("❌ Karşılaştırma sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections and exit
    await database.closeAllConnections();
    process.exit(0);

}).catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});

