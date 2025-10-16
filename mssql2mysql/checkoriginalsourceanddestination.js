const database = require("./database");

// Get optional table name from command line arguments
const specificTable = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to get MSSQL table row count
async function getMSSQLTableRowCount(tableName) {
    try {
        const data = await database.getMSSQLTableData(tableName);
        return data.length;
    } catch (error) {
        console.log(`   ⚠️ MSSQL ${tableName}: ${error.message}`);
        return -1; // Error indicator
    }
}

// Function to get MySQL table row count
async function getMySQLTableRowCount(tableName, connection) {
    try {
        const [rows] = await connection.execute(`SELECT COUNT(*) as count FROM ${tableName}`);
        return rows[0].count;
    } catch (error) {
        console.log(`   ⚠️ MySQL ${tableName}: ${error.message}`);
        return -1; // Error indicator
    }
}

// Function to compare a single table
async function compareTable(mssqlTableName, mysqlTableName, mssqlConnection, mysqlConnection) {
    console.log(`\n🔍 ${mssqlTableName} / ${mysqlTableName} karşılaştırması yapılıyor...`);

    const mssqlCount = await getMSSQLTableRowCount(mssqlTableName);
    const mysqlCount = await getMySQLTableRowCount(mysqlTableName, mysqlConnection);

    if (mssqlCount === -1 && mysqlCount === -1) {
        console.log(`   ❌ Her iki veritabanında da tablo bulunamadı`);
        return {
            mssqlTable: mssqlTableName,
            mysqlTable: mysqlTableName,
            mssqlCount: 0,
            mysqlCount: 0,
            match: false,
            status: 'BOTH_MISSING'
        };
    } else if (mssqlCount === -1) {
        console.log(`   ⚠️ MSSQL'de tablo bulunamadı, MySQL'de ${mysqlCount} satır`);
        return {
            mssqlTable: mssqlTableName,
            mysqlTable: mysqlTableName,
            mssqlCount: 0,
            mysqlCount,
            match: false,
            status: 'MSSQL_MISSING'
        };
    } else if (mysqlCount === -1) {
        console.log(`   ⚠️ MySQL'de tablo bulunamadı, MSSQL'de ${mssqlCount} satır`);
        return {
            mssqlTable: mssqlTableName,
            mysqlTable: mysqlTableName,
            mssqlCount,
            mysqlCount: 0,
            match: false,
            status: 'MYSQL_MISSING'
        };
    } else {
        const match = mssqlCount === mysqlCount;
        const status = match ? 'MATCH' : 'DIFFERENT';
        console.log(`   📊 MSSQL: ${mssqlCount} | MySQL: ${mysqlCount} | ${match ? '✅' : '❌'} ${match ? 'EŞLEŞİYOR' : 'EŞLEŞMİYOR'}`);
        return {
            mssqlTable: mssqlTableName,
            mysqlTable: mysqlTableName,
            mssqlCount,
            mysqlCount,
            match,
            status
        };
    }
}

// Main comparison function
(async () => {
    console.log("🔄 MSSQL ve Destination MySQL bağlantıları kuruluyor...");

    try {
        // Initialize MSSQL connection
        const init = await database.initializeDatabases();
        if (!init.mssql) {
            console.log("❌ MSSQL bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        // Initialize destination MySQL connection
        const destInit = await database.initializeDestinationDatabase();
        if (!destInit.destination) {
            console.log("❌ Destination MySQL bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ MSSQL ve Destination MySQL bağlantıları başarılı!");
        console.log("=".repeat(80));

        // Get connections
        const mssqlConnection = database.getMSSQLConnection();
        const mysqlConnection = database.getDestMySQLConnection();

        let results = [];

        if (specificTable) {
            // Compare specific table
            console.log(`\n🎯 Belirli tablo karşılaştırması: ${specificTable}`);
            console.log("=".repeat(80));

            // Convert to MSSQL format (with schema if needed)
            const mssqlTableName = specificTable.includes('.') ? specificTable : `dbo.[${specificTable}]`;
            const mysqlTableName = specificTable.toLowerCase();

            const result = await compareTable(mssqlTableName, mysqlTableName, mssqlConnection, mysqlConnection);
            results.push(result);

        } else {
            // Compare all tables
            console.log("\n🔍 Tüm tablolar karşılaştırılıyor...");
            console.log("=".repeat(80));

            // Get MSSQL table names
            const mssqlTables = await database.getMSSQLTableNames();
            console.log(`📋 MSSQL'den ${mssqlTables.length} tablo bulundu`);

            // Get MySQL table names
            const mysqlTables = await database.getDestMySQLTableNames();
            console.log(`📋 MySQL'den ${mysqlTables.length} tablo bulundu`);

            // Compare each MSSQL table with corresponding MySQL table (lowercase)
            for (let i = 0; i < mssqlTables.length; i++) {
                const mssqlTable = mssqlTables[i];
                // MSSQL tablo objesi: { name: 'TabloAdi', schema: 'dbo' }
                const mysqlTable = mssqlTable.name.toLowerCase(); // Convert to lowercase
                const mssqlFullName = `${mssqlTable.schema}.[${mssqlTable.name}]`; // Create full name

                console.log(`\n🔍 [${i + 1}/${mssqlTables.length}] ${mssqlTable.name} / ${mysqlTable} karşılaştırması başlıyor...`);

                const result = await compareTable(mssqlFullName, mysqlTable, mssqlConnection, mysqlConnection);
                results.push(result);
            }
        }

        // Generate summary report
        console.log("\n📋 Karşılaştırma Raporu");
        console.log("=".repeat(80));

        const matches = results.filter(r => r.match);
        const mismatches = results.filter(r => !r.match);
        const mssqlMissing = results.filter(r => r.status === 'MSSQL_MISSING');
        const mysqlMissing = results.filter(r => r.status === 'MYSQL_MISSING');
        const bothMissing = results.filter(r => r.status === 'BOTH_MISSING');

        console.log(`\n✅ Eşleşen Tablolar (${matches.length}):`);
        console.log("-".repeat(60));
        matches.forEach(result => {
            console.log(`   ${result.mssqlTable} / ${result.mysqlTable}: ${result.mssqlCount} satır`);
        });

        if (mismatches.length > 0) {
            console.log(`\n❌ Eşleşmeyen Tablolar (${mismatches.length}):`);
            console.log("-".repeat(60));
            mismatches.forEach(result => {
                if (result.status === 'DIFFERENT') {
                    console.log(`   ${result.mssqlTable} / ${result.mysqlTable}: MSSQL(${result.mssqlCount}) ≠ MySQL(${result.mysqlCount})`);
                } else if (result.status === 'MSSQL_MISSING') {
                    console.log(`   ${result.mssqlTable} / ${result.mysqlTable}: MSSQL(YOK) ≠ MySQL(${result.mysqlCount})`);
                } else if (result.status === 'MYSQL_MISSING') {
                    console.log(`   ${result.mssqlTable} / ${result.mysqlTable}: MSSQL(${result.mssqlCount}) ≠ MySQL(YOK)`);
                }
            });
        }

        if (mysqlMissing.length > 0) {
            console.log(`\n⚠️ MSSQL'de Olup MySQL'de Olmayan Tablolar (${mysqlMissing.length}):`);
            console.log("-".repeat(60));
            mysqlMissing.forEach(result => {
                console.log(`   ${result.mssqlTable} → ${result.mysqlTable} (MySQL'de oluşturulmalı)`);
            });
        }

        if (bothMissing.length > 0) {
            console.log(`\n⚠️ Her İki Veritabanında da Bulunmayan Tablolar (${bothMissing.length}):`);
            console.log("-".repeat(60));
            bothMissing.forEach(result => {
                console.log(`   ${result.mssqlTable} / ${result.mysqlTable}`);
            });
        }

        // Statistics
        const totalMssqlRows = results.reduce((sum, r) => sum + r.mssqlCount, 0);
        const totalMysqlRows = results.reduce((sum, r) => sum + r.mysqlCount, 0);
        const totalTables = results.length;

        console.log("\n📊 İstatistikler:");
        console.log("-".repeat(40));
        console.log(`📋 Toplam Tablo: ${totalTables}`);
        console.log(`✅ Eşleşen: ${matches.length} (${((matches.length / totalTables) * 100).toFixed(1)}%)`);
        console.log(`❌ Eşleşmeyen: ${mismatches.length} (${((mismatches.length / totalTables) * 100).toFixed(1)}%)`);
        console.log(`📊 Toplam MSSQL Satır: ${totalMssqlRows.toLocaleString()}`);
        console.log(`📊 Toplam MySQL Satır: ${totalMysqlRows.toLocaleString()}`);
        console.log(`📈 Toplam Satır Farkı: ${Math.abs(totalMssqlRows - totalMysqlRows).toLocaleString()}`);

        if (matches.length === totalTables) {
            console.log("\n🎉 Tüm tablolar başarıyla eşleşiyor!");
        } else {
            console.log(`\n⚠️ ${mismatches.length} tabloda eşleşmeyenlik var. Kontrol edilmesi önerilir.`);

            if (mysqlMissing.length > 0) {
                console.log(`\n💡 MySQL'de eksik ${mysqlMissing.length} tablo için aktarım yapılması önerilir:`);
                mysqlMissing.forEach(result => {
                    console.log(`   npm run transferdataandtables ${result.mysqlTable}`);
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
