// tables.js
const database = require("./database");

// Get table name from command line arguments (optional)
const searchTerm = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Initialize databases and show table names
database.initializeDatabases().then(async () => {
    console.log("🚀 Veritabanı bağlantıları kuruldu!");

    try {
        console.log("\n📋 Tablo Listesi:");
        console.log("=".repeat(80));

        // Get table names from both databases
        const mssqlTables = await database.getMSSQLTableNames();
        const mysqlTables = await database.getMySQLTableNames();

        console.log(`\n🗄️  MSSQL Tabloları (${mssqlTables.length} adet):`);
        console.log("-".repeat(40));

        let filteredMssqlTables = mssqlTables;
        if (searchTerm) {
            filteredMssqlTables = mssqlTables.filter(table =>
                table.toLowerCase().includes(searchTerm.toLowerCase())
            );
            console.log(`🔍 "${searchTerm}" araması için ${filteredMssqlTables.length} sonuç:`);
        }

        filteredMssqlTables.forEach((table, index) => {
            console.log(`   ${index + 1}. ${table}`);
        });

        console.log(`\n🐬 MySQL Tabloları (${mysqlTables.length} adet):`);
        console.log("-".repeat(40));

        let filteredMysqlTables = mysqlTables;
        if (searchTerm) {
            filteredMysqlTables = mysqlTables.filter(table =>
                table.toLowerCase().includes(searchTerm.toLowerCase())
            );
            console.log(`🔍 "${searchTerm}" araması için ${filteredMysqlTables.length} sonuç:`);
        }

        filteredMysqlTables.forEach((table, index) => {
            console.log(`   ${index + 1}. ${table}`);
        });

        // Show migration commands
        console.log("\n" + "=".repeat(80));
        console.log("🚀 Migrasyon Komutları:");
        console.log("-".repeat(40));

        if (searchTerm && filteredMssqlTables.length > 0) {
            console.log(`\n📝 "${searchTerm}" için önerilen komutlar:`);
            filteredMssqlTables.forEach(table => {
                console.log(`   npm run migrate ${table.toLowerCase()}`);
            });
        } else if (searchTerm) {
            console.log(`\n❌ "${searchTerm}" için tablo bulunamadı`);
            console.log("💡 Tüm tabloları görmek için: npm run tables");
        } else {
            console.log(`\n📝 İlk 10 tablo için örnek komutlar:`);
            mssqlTables.slice(0, 10).forEach(table => {
                console.log(`   npm run migrate ${table.toLowerCase()}`);
            });
            if (mssqlTables.length > 10) {
                console.log(`   ... ve ${mssqlTables.length - 10} tablo daha`);
            }
        }

        console.log("\n💡 Kullanım:");
        console.log("   npm run tables                    # Tüm tabloları listele");
        console.log("   npm run tables user               # 'user' içeren tabloları ara");
        console.log("   npm run migrate <tablo_adi>       # Tablo migre et");

    } catch (error) {
        console.error("❌ Tablo listesi alınırken hata:", error.message);
    }

    // Close connections and exit
    await database.closeAllConnections();
    process.exit(0);

}).catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});
