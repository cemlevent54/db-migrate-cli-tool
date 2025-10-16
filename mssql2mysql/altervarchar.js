const database = require("./database");

// Get table name from command line arguments
const tableName = process.argv[2];

if (!tableName) {
    console.log("❌ Tablo adı belirtilmedi!");
    console.log("📋 Kullanım: npm run altervarchar <tablo_adi>");
    console.log("📋 Örnek: npm run altervarchar products");
    console.log("\n📊 Mevcut tabloları görmek için: npm run tables");
    process.exit(1);
}

// Setup graceful shutdown
database.setupGracefulShutdown();

// Initialize databases and run ALTER TABLE operations
database.initializeDatabases().then(async () => {
    console.log("🚀 Veritabanı bağlantıları kuruldu!");

    try {
        console.log(`\n🔧 ${tableName} tablosundaki VARCHAR(0) sütunları düzeltiliyor...`);

        // Get MySQL connection
        const mysqlConnection = await database.getMySQLConnection();

        // Get table structure to find VARCHAR(0) columns
        const structure = await database.getMySQLTableStructure(tableName.toLowerCase());

        console.log(`\n🔍 ${tableName} tablosu yapısı analiz ediliyor...`);

        const varchar0Columns = structure.filter(col =>
            col.DATA_TYPE === 'varchar' &&
            col.CHARACTER_MAXIMUM_LENGTH === 0
        );

        if (varchar0Columns.length === 0) {
            console.log("✅ VARCHAR(0) sütunu bulunamadı. Tablo zaten düzgün tanımlanmış.");
            await database.closeAllConnections();
            process.exit(0);
        }

        console.log(`\n⚠️  ${varchar0Columns.length} adet VARCHAR(0) sütunu bulundu:`);
        varchar0Columns.forEach(col => {
            console.log(`   - ${col.COLUMN_NAME}: ${col.DATA_TYPE}(0)`);
        });

        console.log(`\n🔧 Bu sütunlar VARCHAR(255) olarak değiştiriliyor...`);

        let successCount = 0;
        let errorCount = 0;

        for (const column of varchar0Columns) {
            try {
                const alterQuery = `ALTER TABLE ${tableName.toLowerCase()} MODIFY COLUMN ${column.COLUMN_NAME} VARCHAR(255)`;
                console.log(`   🔄 ${column.COLUMN_NAME} sütunu güncelleniyor...`);

                await mysqlConnection.execute(alterQuery);
                console.log(`   ✅ ${column.COLUMN_NAME} → VARCHAR(255) başarılı`);
                successCount++;

            } catch (error) {
                console.log(`   ❌ ${column.COLUMN_NAME} güncellenemedi: ${error.message}`);
                errorCount++;
            }
        }

        console.log("\n" + "=".repeat(50));
        console.log(`📋 Tablo: ${tableName}`);
        console.log(`✅ Başarılı: ${successCount}`);
        console.log(`❌ Hatalı: ${errorCount}`);
        console.log(`📈 Toplam: ${varchar0Columns.length}`);

        if (successCount > 0) {
            console.log("\n🎉 VARCHAR(0) sütunları başarıyla düzeltildi!");
            console.log("💡 Şimdi migrate komutunu tekrar deneyebilirsiniz:");
            console.log(`   npm run migrate Acentalar ${tableName}`);
        }

        if (errorCount > 0) {
            console.log("\n⚠️  Bazı sütunlar güncellenemedi. Manuel kontrol gerekebilir.");
        }

    } catch (error) {
        console.error("❌ ALTER TABLE işlemi sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections and exit
    await database.closeAllConnections();
    process.exit(0);

}).catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});
