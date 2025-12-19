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
        const sourceTables = await database.getSourceTableNames();
        const destTables = await database.getDestTableNames();

        console.log(`\n🗄️  Source Tabloları (${sourceTables.length} adet):`);
        console.log("-".repeat(40));

        let filteredSourceTables = sourceTables;
        if (searchTerm) {
            filteredSourceTables = sourceTables.filter(table =>
                table.toLowerCase().includes(searchTerm.toLowerCase())
            );
            console.log(`🔍 "${searchTerm}" araması için ${filteredSourceTables.length} sonuç:`);
        }

        filteredSourceTables.forEach((table, index) => {
            console.log(`   ${index + 1}. ${table}`);
        });

        console.log(`\n🐬 Destination Tabloları (${destTables.length} adet):`);
        console.log("-".repeat(40));

        let filteredDestTables = destTables;
        if (searchTerm) {
            filteredDestTables = destTables.filter(table =>
                table.toLowerCase().includes(searchTerm.toLowerCase())
            );
            console.log(`🔍 "${searchTerm}" araması için ${filteredDestTables.length} sonuç:`);
        }

        filteredDestTables.forEach((table, index) => {
            console.log(`   ${index + 1}. ${table}`);
        });

        // Show migration commands
        console.log("\n" + "=".repeat(80));
        console.log("🚀 Migrasyon Komutları:");
        console.log("-".repeat(40));

        if (searchTerm && filteredSourceTables.length > 0) {
            console.log(`\n📝 "${searchTerm}" için önerilen komutlar:`);
            filteredSourceTables.forEach(table => {
                console.log(`   npm run migrate ${table} ${table}`);
            });
        } else if (searchTerm) {
            console.log(`\n❌ "${searchTerm}" için tablo bulunamadı`);
            console.log("💡 Tüm tabloları görmek için: npm run tables");
        } else {
            console.log(`\n📝 İlk 10 tablo için örnek komutlar:`);
            sourceTables.slice(0, 10).forEach(table => {
                console.log(`   npm run migrate ${table} ${table}`);
            });
            if (sourceTables.length > 10) {
                console.log(`   ... ve ${sourceTables.length - 10} tablo daha`);
            }
        }

        console.log("\n💡 Kullanım:");
        console.log("   npm run tables                    # Tüm tabloları listele");
        console.log("   npm run tables user               # 'user' içeren tabloları ara");
        console.log("   npm run migrate <tablo_adi> <tablo_adi>       # Tablo migre et");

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

