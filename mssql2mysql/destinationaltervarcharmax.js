const database = require("./database");

// Get table names from command line arguments
const tableNames = process.argv.slice(2);

if (tableNames.length === 0) {
    console.log("❌ Tablo adı belirtilmedi!");
    console.log("📋 Kullanım: npm run destinationaltervarcharmax <tablo_adi1> [tablo_adi2] [tablo_adi3] ...");
    console.log("📋 Örnek: npm run destinationaltervarcharmax products");
    console.log("📋 Örnek: npm run destinationaltervarcharmax products users orders");
    console.log("\n📊 Mevcut destination tabloları görmek için: npm run testdestination");
    process.exit(1);
}

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to process a single table
async function processTable(tableName, destMysqlConnection) {
    console.log(`\n🔧 ${tableName} tablosundaki VARCHAR(0) sütunları MAX olarak düzeltiliyor...`);

    try {
        // Get destination table structure to find VARCHAR(0) columns
        const structure = await database.getDestMySQLTableStructure(tableName.toLowerCase());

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

                await destMysqlConnection.execute(alterQuery);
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

// Initialize destination database and run ALTER TABLE operations
(async () => {
    console.log("🔄 Destination veritabanı bağlantısı kuruluyor...");

    try {
        const init = await database.initializeDestinationDatabase();
        if (!init.destination) {
            console.log("❌ Destination veritabanına bağlanılamadı. Ortam değişkenlerini kontrol edin.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ Destination veritabanına bağlantı başarılı (SSH tüneli etkinse otomatik kullanılır)");
        console.log(`\n📋 İşlenecek tablolar: ${tableNames.join(', ')}`);

        // Get destination MySQL connection
        const destMysqlConnection = database.getDestMySQLConnection();

        let totalSuccess = 0;
        let totalError = 0;
        let totalColumns = 0;

        // Process each table
        for (const tableName of tableNames) {
            const result = await processTable(tableName, destMysqlConnection);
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
            console.log("💡 Şimdi transfer komutlarını tekrar deneyebilirsiniz:");
            tableNames.forEach(tableName => {
                console.log(`   npm run transferdataandtables Blog ${tableName}`);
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

})().catch(error => {
    console.error("❌ Destination veritabanı başlatma hatası:", error);
    process.exit(1);
});
