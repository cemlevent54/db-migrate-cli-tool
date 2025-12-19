// migrate.js
const database = require("./database");

// Get table names from command line arguments
const sourceTableName = process.argv[2];
const destinationTableName = process.argv[3];

if (!sourceTableName || !destinationTableName) {
    console.log("❌ Kaynak ve hedef tablo adları belirtilmedi!");
    console.log("📋 Kullanım: npm run migrate <kaynak_tablo> <hedef_tablo>");
    console.log("📋 Örnek: npm run migrate products products");
    console.log("📋 Örnek: npm run migrate users users");
    console.log("\n📊 Mevcut tabloları görmek için: npm run tables");
    process.exit(1);
}

// Setup graceful shutdown
database.setupGracefulShutdown();

// Initialize databases and run migration
database.initializeTransferDatabases().then(async () => {
    console.log("🚀 Veritabanı bağlantıları kuruldu!");
    console.log(`\n📋 Migrasyon: ${sourceTableName} → ${destinationTableName}`);

    let result = { success: false };

    try {
        // Run migration
        result = await database.transferSourceToDest(sourceTableName, destinationTableName, true);

        if (result.success) {
            console.log("\n🎉 Migrasyon başarıyla tamamlandı!");
            console.log("=".repeat(50));
            console.log(`📋 Tablo: ${result.sourceTable} → ${result.destinationTable}`);
            console.log(`📊 Toplam Veri: ${result.total}`);
            console.log(`✅ Eklenen Veri: ${result.inserted}`);
            console.log(`📈 Başarı Oranı: ${result.total > 0 ? ((result.inserted / result.total) * 100).toFixed(2) : 100}%`);
        } else {
            console.log("\n❌ Migrasyon başarısız!");
            console.log("=".repeat(50));
            console.log(`📋 Kaynak Tablo: ${sourceTableName}`);
            console.log(`📋 Hedef Tablo: ${destinationTableName}`);
            console.log(`❌ Hata: ${result.error}`);
        }

    } catch (error) {
        console.error("❌ Migrasyon sırasında beklenmeyen hata:", error.message);
        result = { success: false, error: error.message };
    }

    // Close connections and exit
    await database.closeAllConnections();
    process.exit(result.success ? 0 : 1);

}).catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});

