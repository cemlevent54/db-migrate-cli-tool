const database = require("./database");

// Get table name and column name from command line arguments
const args = process.argv.slice(2);

if (args.length === 0) {
    console.log("❌ Tablo adı belirtilmedi!");
    console.log("📋 Kullanım: npm run alterlongtext <tablo_adi> [sütun_adi1] [sütun_adi2] ...");
    console.log("📋 Örnek: npm run alterlongtext products Aciklama");
    console.log("📋 Çoklu: npm run alterlongtext products Aciklama KisaAciklama");
    console.log("\n📊 Mevcut tabloları görmek için: npm run tables");
    process.exit(1);
}

const tableName = args[0];
const columnNames = args.slice(1);

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to process a single column
async function processColumn(tableName, columnName, mysqlConnection) {
    console.log(`\n🔧 ${tableName}.${columnName} sütunu LONGTEXT olarak düzeltiliyor...`);

    try {
        // Get table structure to verify column exists and get current type
        const structure = await database.getMySQLTableStructure(tableName.toLowerCase());

        const column = structure.find(col => col.COLUMN_NAME.toLowerCase() === columnName.toLowerCase());

        if (!column) {
            console.log(`❌ ${tableName}: ${columnName} sütunu bulunamadı`);
            return { success: false, error: `Sütun bulunamadı: ${columnName}` };
        }

        console.log(`🔍 ${tableName}.${columnName} mevcut tip: ${column.DATA_TYPE} (Max: ${column.CHARACTER_MAXIMUM_LENGTH})`);

        // Check if already LONGTEXT
        if (column.DATA_TYPE.toLowerCase() === 'longtext') {
            console.log(`✅ ${tableName}.${columnName} zaten LONGTEXT tipinde`);
            return { success: true, error: null };
        }

        // Convert to LONGTEXT
        const alterQuery = `ALTER TABLE ${tableName.toLowerCase()} MODIFY COLUMN ${column.COLUMN_NAME} LONGTEXT`;
        console.log(`   🔄 ${column.COLUMN_NAME} → LONGTEXT güncelleniyor...`);

        await mysqlConnection.execute(alterQuery);
        console.log(`   ✅ ${column.COLUMN_NAME} → LONGTEXT başarılı`);

        return { success: true, error: null };

    } catch (error) {
        console.log(`   ❌ ${columnName} güncellenemedi: ${error.message}`);
        return { success: false, error: error.message };
    }
}

// Initialize databases and run ALTER TABLE operations
database.initializeDatabases().then(async () => {
    console.log("🚀 Veritabanı bağlantıları kuruldu!");

    try {
        console.log(`\n🔧 ${tableName} tablosundaki sütunlar LONGTEXT olarak düzeltiliyor...`);

        // Get MySQL connection
        const mysqlConnection = await database.getMySQLConnection();

        // Get table structure
        const structure = await database.getMySQLTableStructure(tableName.toLowerCase());

        console.log(`\n🔍 ${tableName} tablosu yapısı analiz ediliyor...`);

        let columnsToProcess = [];

        if (columnNames.length === 0) {
            // No column names provided - find all TEXT columns
            columnsToProcess = structure.filter(col =>
                col.DATA_TYPE.toLowerCase() === 'text'
            );

            if (columnsToProcess.length === 0) {
                console.log(`✅ ${tableName}: TEXT sütunu bulunamadı. LONGTEXT'e dönüştürülecek sütun yok.`);
                await database.closeAllConnections();
                process.exit(0);
            }

            console.log(`\n⚠️  ${columnsToProcess.length} adet TEXT sütunu bulundu:`);
            columnsToProcess.forEach(col => {
                console.log(`   - ${col.COLUMN_NAME}: ${col.DATA_TYPE} (Max: ${col.CHARACTER_MAXIMUM_LENGTH})`);
            });
        } else {
            // Specific column names provided
            columnsToProcess = columnNames.map(name => {
                const col = structure.find(c => c.COLUMN_NAME.toLowerCase() === name.toLowerCase());
                if (!col) {
                    console.log(`⚠️  ${name} sütunu ${tableName} tablosunda bulunamadı`);
                    return null;
                }
                return col;
            }).filter(col => col !== null);

            if (columnsToProcess.length === 0) {
                console.log(`❌ Hiçbir geçerli sütun bulunamadı`);
                await database.closeAllConnections();
                process.exit(1);
            }

            console.log(`\n📋 Belirtilen sütunlar: ${columnNames.join(', ')}`);
        }

        console.log(`\n🔧 Bu sütunlar LONGTEXT olarak değiştiriliyor...`);

        let successCount = 0;
        let errorCount = 0;

        for (const column of columnsToProcess) {
            const result = await processColumn(tableName, column.COLUMN_NAME, mysqlConnection);

            if (result.success) {
                successCount++;
            } else {
                errorCount++;
            }
        }

        console.log("\n" + "=".repeat(60));
        console.log(`📊 GENEL SONUÇ:`);
        console.log(`📋 Tablo: ${tableName}`);
        console.log(`✅ Başarılı: ${successCount}`);
        console.log(`❌ Hatalı: ${errorCount}`);
        console.log(`📈 Toplam: ${columnsToProcess.length}`);

        if (successCount > 0) {
            console.log("\n🎉 TEXT sütunları başarıyla LONGTEXT olarak düzeltildi!");
            console.log("💡 Şimdi migrate komutunu tekrar deneyebilirsiniz:");
            console.log(`   npm run migrate Blog ${tableName}`);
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
