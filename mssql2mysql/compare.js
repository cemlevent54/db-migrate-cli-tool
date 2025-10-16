const database = require("./database");

// Get table name from command line arguments (optional)
const tableName = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to compare a single table
async function compareTable(mssqlTableEntry, mysqlTableName, index, total) {
    console.log(`\n🔍 [${index}/${total}] ${mssqlTableEntry.name} / ${mysqlTableName} karşılaştırması başlıyor...`);

    try {
        // Get row counts from both databases
        const actualMssqlTable = `${mssqlTableEntry.schema}.[${mssqlTableEntry.name}]`;

        // Get MSSQL row count
        const mssqlRowCount = await database.getMSSQLTableData(actualMssqlTable);
        const mssqlCount = mssqlRowCount.length;

        // Get MySQL row count  
        const mysqlRowCount = await database.getMySQLTableData(mysqlTableName);
        const mysqlCount = mysqlRowCount.length;

        // Compare row counts
        const rowCountMatch = mssqlCount === mysqlCount;

        console.log(`   📊 MSSQL: ${mssqlCount} satır | MySQL: ${mysqlCount} satır | ${rowCountMatch ? '✅' : '❌'} ${rowCountMatch ? 'EŞLEŞİYOR' : 'EŞLEŞMİYOR'}`);

        if (!rowCountMatch) {
            const diff = Math.abs(mssqlCount - mysqlCount);
            if (mssqlCount > mysqlCount) {
                console.log(`   ⚠️  MSSQL'de ${diff} satır daha fazla`);
            } else {
                console.log(`   ⚠️  MySQL'de ${diff} satır daha fazla`);
            }
        }

        return {
            tableName: mssqlTableEntry.name,
            mssqlCount,
            mysqlCount,
            match: rowCountMatch,
            matchRate: Math.max(mssqlCount, mysqlCount) > 0 ? ((Math.min(mssqlCount, mysqlCount) / Math.max(mssqlCount, mysqlCount)) * 100).toFixed(2) : 100
        };

    } catch (error) {
        console.log(`   ❌ Hata: ${error.message}`);
        return {
            tableName: mssqlTableEntry.name,
            mssqlCount: 0,
            mysqlCount: 0,
            match: false,
            matchRate: 0,
            error: error.message
        };
    }
}

// Initialize databases and compare table structures
database.initializeDatabases().then(async () => {
    console.log("🚀 Veritabanı bağlantıları kuruldu!");

    try {
        if (tableName) {
            // Single table comparison (existing logic)
            console.log(`\n🔍 ${tableName} tablosu karşılaştırması başlıyor...`);

            const mssqlTables = await database.getMSSQLTableNames();
            const mysqlTables = await database.getMySQLTableNames();

            const mssqlTableEntry = mssqlTables.find(t => t.name.toLowerCase() === tableName.toLowerCase());
            const mysqlTableName = mysqlTables.find(t => t.toLowerCase() === tableName.toLowerCase());

            if (!mssqlTableEntry || !mysqlTableName) {
                console.log(`❌ ${tableName} tablosu bulunamadı`);
                await database.closeAllConnections();
                process.exit(1);
            }

            const result = await compareTable(mssqlTableEntry, mysqlTableName, 1, 1);

            console.log(`\n📊 KARŞILAŞTIRMA SONUCU:`);
            console.log(`📋 Tablo: ${result.tableName}`);
            console.log(`✅ Eşleşen Satırlar: ${Math.min(result.mssqlCount, result.mysqlCount)}`);
            console.log(`📊 MSSQL Toplam: ${result.mssqlCount} satır`);
            console.log(`📊 MySQL Toplam: ${result.mysqlCount} satır`);
            console.log(`📈 Eşleşme Oranı: ${result.matchRate}%`);

        } else {
            // All tables comparison
            console.log(`\n🔍 Tüm tablolar karşılaştırması başlıyor...`);

            // Get table names
            const mssqlTables = await database.getMSSQLTableNames();
            const mysqlTables = await database.getMySQLTableNames();

            console.log(`📋 MSSQL'de ${mssqlTables.length} tablo, MySQL'de ${mysqlTables.length} tablo bulundu`);

            // Find common tables (case-insensitive)
            const commonTables = [];

            for (const mssqlTable of mssqlTables) {
                const mysqlTable = mysqlTables.find(t => t.toLowerCase() === mssqlTable.name.toLowerCase());
                if (mysqlTable) {
                    commonTables.push({
                        mssql: mssqlTable,
                        mysql: mysqlTable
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
                const { mssql, mysql } = commonTables[i];
                const result = await compareTable(mssql, mysql, i + 1, commonTables.length);
                results.push(result);
            }

            // Summary
            console.log("\n" + "=".repeat(80));
            console.log("📊 GENEL SONUÇ:");
            console.log("=".repeat(80));
            console.log(`${'Tablo Adı'.padEnd(25)} | ${'MSSQL'.padEnd(8)} | ${'MySQL'.padEnd(8)} | ${'Durum'.padEnd(12)} | ${'Oran'}`);
            console.log("=".repeat(80));

            let totalMssql = 0;
            let totalMysql = 0;
            let matchCount = 0;

            results.forEach(result => {
                const status = result.match ? '✅ EŞLEŞİYOR' : '❌ FARKLI';
                console.log(`${result.tableName.padEnd(25)} | ${result.mssqlCount.toString().padEnd(8)} | ${result.mysqlCount.toString().padEnd(8)} | ${status.padEnd(12)} | ${result.matchRate}%`);

                totalMssql += result.mssqlCount;
                totalMysql += result.mysqlCount;
                if (result.match) matchCount++;
            });

            console.log("=".repeat(80));
            console.log(`${'TOPLAM'.padEnd(25)} | ${totalMssql.toString().padEnd(8)} | ${totalMysql.toString().padEnd(8)} | ${`${matchCount}/${results.length}`.padEnd(12)} | ${((matchCount / results.length) * 100).toFixed(1)}%`);

            // Recommendations
            console.log(`\n💡 ÖNERİLER:`);
            const unmatchTables = results.filter(r => !r.match);

            if (unmatchTables.length === 0) {
                console.log(`🎉 Mükemmel! Tüm tablolar eşleşiyor. Migrasyon başarılı.`);
            } else {
                console.log(`⚠️  ${unmatchTables.length} tabloda fark var:`);
                unmatchTables.forEach(table => {
                    console.log(`   - ${table.tableName}: MSSQL(${table.mssqlCount}) vs MySQL(${table.mysqlCount})`);
                });
                console.log(`\n💡 Eksik verileri migrate etmek için:`);
                unmatchTables.forEach(table => {
                    if (table.mssqlCount > table.mysqlCount) {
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
