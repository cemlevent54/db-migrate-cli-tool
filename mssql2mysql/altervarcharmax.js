const database = require("./database");

// Get table names from command line arguments
const tableNames = process.argv.slice(2);

if (tableNames.length === 0) {
    console.log("❌ Tablo adı belirtilmedi!");
    console.log("📋 Kullanım: npm run altervarcharmax <tablo_adi1> [tablo_adi2] [tablo_adi3] ...");
    console.log("📋 Örnek: npm run altervarcharmax products");
    console.log("📋 Örnek: npm run altervarcharmax products users orders");
    console.log("\n📊 Mevcut tabloları görmek için: npm run tables");
    process.exit(1);
}

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to process a single table
async function processTable(tableName, mysqlConnection) {
    console.log(`\n🔧 ${tableName} tablosundaki VARCHAR(0) sütunları MAX olarak düzeltiliyor...`);

    try {
        // Get table structure to find VARCHAR(0) columns
        const structure = await database.getMySQLTableStructure(tableName.toLowerCase());

        console.log(`🔍 ${tableName} tablosu yapısı analiz ediliyor...`);

        const varchar0Columns = structure.filter(col =>
            col.DATA_TYPE === 'varchar' &&
            col.CHARACTER_MAXIMUM_LENGTH === 0
        );

        if (varchar0Columns.length === 0) {
            console.log(`✅ ${tableName}: VARCHAR(0) sütunu bulunamadı. Tablo zaten düzgün tanımlanmış.`);
            return { success: 0, error: 0, total: 0 };
        }

        console.log(`⚠️  ${tableName}: ${varchar0Columns.length} adet VARCHAR(0) sütunu bulundu:`);
        varchar0Columns.forEach(col => {
            console.log(`   - ${col.COLUMN_NAME}: ${col.DATA_TYPE}(0)`);
        });

        console.log(`🔧 ${tableName}: Bu sütunlar TEXT (MAX) olarak değiştiriliyor...`);

        let successCount = 0;
        let errorCount = 0;

        for (const column of varchar0Columns) {
            try {
                const alterQuery = `ALTER TABLE ${tableName.toLowerCase()} MODIFY COLUMN ${column.COLUMN_NAME} TEXT`;
                console.log(`   🔄 ${column.COLUMN_NAME} sütunu güncelleniyor...`);

                await mysqlConnection.execute(alterQuery);
                console.log(`   ✅ ${column.COLUMN_NAME} → TEXT (MAX) başarılı`);
                successCount++;

            } catch (error) {
                console.log(`   ❌ ${column.COLUMN_NAME} güncellenemedi: ${error.message}`);
                errorCount++;
            }
        }

        console.log(`\n📋 ${tableName} Sonuç:`);
        console.log(`   ✅ Başarılı: ${successCount}`);
        console.log(`   ❌ Hatalı: ${errorCount}`);
        console.log(`   📈 Toplam: ${varchar0Columns.length}`);

        return { success: successCount, error: errorCount, total: varchar0Columns.length };

    } catch (error) {
        console.error(`❌ ${tableName} tablosu işlenirken hata:`, error.message);
        return { success: 0, error: 1, total: 0 };
    }
}

// Initialize databases and run ALTER TABLE operations
database.initializeDatabases().then(async () => {
    console.log("🚀 Veritabanı bağlantıları kuruldu!");
    console.log(`\n📋 İşlenecek tablolar: ${tableNames.join(', ')}`);

    try {
        // Get MySQL connection
        const mysqlConnection = await database.getMySQLConnection();

        let totalSuccess = 0;
        let totalError = 0;
        let totalColumns = 0;

        // Process each table
        for (const tableName of tableNames) {
            const result = await processTable(tableName, mysqlConnection);
            totalSuccess += result.success;
            totalError += result.error;
            totalColumns += result.total;
        }

        console.log("\n" + "=".repeat(60));
        console.log("📊 GENEL SONUÇ:");
        console.log(`📋 İşlenen Tablo Sayısı: ${tableNames.length}`);
        console.log(`✅ Toplam Başarılı: ${totalSuccess}`);
        console.log(`❌ Toplam Hatalı: ${totalError}`);
        console.log(`📈 Toplam Sütun: ${totalColumns}`);

        if (totalSuccess > 0) {
            console.log("\n🎉 VARCHAR(0) sütunları başarıyla TEXT (MAX) olarak düzeltildi!");
            console.log("💡 Şimdi migrate komutlarını tekrar deneyebilirsiniz:");
            tableNames.forEach(tableName => {
                console.log(`   npm run migrate Acentalar ${tableName}`);
            });
        }

        if (totalError > 0) {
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
