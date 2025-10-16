const database = require("./database");

// Get parameters from command line arguments
const args = process.argv.slice(2);

if (args.length < 3) {
    console.log("❌ Yeterli parametre belirtilmedi!");
    console.log("📋 Kullanım: npm run destinationaltervarcharn <varchar_sayisi> <tablo_adi> [sütun_adi1] [sütun_adi2] ...");
    console.log("📋 Örnek: npm run destinationaltervarcharn 500 products ShortDescription Description");
    console.log("📋 Örnek: npm run destinationaltervarcharn 255 users UserName ShortBio");
    console.log("📋 Tüm VARCHAR sütunları: npm run destinationaltervarcharn 1000 products");
    console.log("\n📊 Mevcut destination tabloları görmek için: npm run testdestination");
    process.exit(1);
}

const varcharLength = parseInt(args[0]);
const tableName = args[1];
const columnNames = args.slice(2);

// Validate varchar length
if (isNaN(varcharLength) || varcharLength <= 0 || varcharLength > 65535) {
    console.log("❌ Geçersiz VARCHAR uzunluğu!");
    console.log("📋 VARCHAR uzunluğu 1-65535 arasında olmalıdır");
    console.log("📋 Örnek: npm run destinationaltervarcharn 500 products Description");
    process.exit(1);
}

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to process a single column
async function processColumn(tableName, columnName, varcharLength, destMysqlConnection) {
    console.log(`\n🔧 ${tableName}.${columnName} sütunu VARCHAR(${varcharLength}) olarak düzeltiliyor...`);

    try {
        // Get destination table structure to verify column exists and get current type
        const structure = await database.getDestMySQLTableStructure(tableName.toLowerCase());

        const column = structure.find(col => col.COLUMN_NAME.toLowerCase() === columnName.toLowerCase());

        if (!column) {
            console.log(`❌ ${tableName}: ${columnName} sütunu bulunamadı`);
            return { success: false, error: `Sütun bulunamadı: ${columnName}` };
        }

        console.log(`🔍 ${tableName}.${columnName} mevcut tip: ${column.DATA_TYPE} (Max: ${column.CHARACTER_MAXIMUM_LENGTH})`);

        // Check if already VARCHAR with same length
        if (column.DATA_TYPE.toLowerCase() === 'varchar' && column.CHARACTER_MAXIMUM_LENGTH === varcharLength) {
            console.log(`✅ ${tableName}.${columnName} zaten VARCHAR(${varcharLength}) tipinde`);
            return { success: true, error: null };
        }

        // Convert to VARCHAR with specified length
        const alterQuery = `ALTER TABLE ${tableName.toLowerCase()} MODIFY COLUMN ${column.COLUMN_NAME} VARCHAR(${varcharLength})`;
        console.log(`   🔄 ${column.COLUMN_NAME} → VARCHAR(${varcharLength}) güncelleniyor...`);

        await destMysqlConnection.execute(alterQuery);
        console.log(`   ✅ ${column.COLUMN_NAME} → VARCHAR(${varcharLength}) başarılı`);

        return { success: true, error: null };

    } catch (error) {
        console.log(`   ❌ ${columnName} güncellenemedi: ${error.message}`);
        return { success: false, error: error.message };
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
        console.log(`\n🔧 ${tableName} tablosundaki sütunlar VARCHAR(${varcharLength}) olarak düzeltiliyor...`);

        // Get destination MySQL connection
        const destMysqlConnection = database.getDestMySQLConnection();

        // Get destination table structure
        const structure = await database.getDestMySQLTableStructure(tableName.toLowerCase());

        console.log(`\n🔍 ${tableName} tablosu yapısı analiz ediliyor...`);

        let columnsToProcess = [];

        if (columnNames.length === 0) {
            // No column names provided - find all VARCHAR columns
            columnsToProcess = structure.filter(col =>
                col.DATA_TYPE.toLowerCase() === 'varchar'
            );

            if (columnsToProcess.length === 0) {
                console.log(`✅ ${tableName}: VARCHAR sütunu bulunamadı. Değiştirilecek sütun yok.`);
                await database.closeAllConnections();
                process.exit(0);
            }

            console.log(`\n⚠️  ${columnsToProcess.length} adet VARCHAR sütunu bulundu:`);
            columnsToProcess.forEach(col => {
                console.log(`   - ${col.COLUMN_NAME}: ${col.DATA_TYPE}(${col.CHARACTER_MAXIMUM_LENGTH})`);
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

        console.log(`\n🔧 Bu sütunlar VARCHAR(${varcharLength}) olarak değiştiriliyor...`);

        let successCount = 0;
        let errorCount = 0;

        for (const column of columnsToProcess) {
            const result = await processColumn(tableName, column.COLUMN_NAME, varcharLength, destMysqlConnection);

            if (result.success) {
                successCount++;
            } else {
                errorCount++;
            }
        }

        console.log("\n" + "=".repeat(60));
        console.log(`📊 GENEL SONUÇ:`);
        console.log(`📋 Tablo: ${tableName}`);
        console.log(`📏 VARCHAR Uzunluğu: ${varcharLength}`);
        console.log(`✅ Başarılı: ${successCount}`);
        console.log(`❌ Hatalı: ${errorCount}`);
        console.log(`📈 Toplam: ${columnsToProcess.length}`);

        if (successCount > 0) {
            console.log(`\n🎉 Sütunlar başarıyla VARCHAR(${varcharLength}) olarak düzeltildi!`);
            console.log("💡 Şimdi transfer komutlarını tekrar deneyebilirsiniz:");
            console.log(`   npm run transferdataandtables Blog ${tableName}`);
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

})().catch(error => {
    console.error("❌ Destination veritabanı başlatma hatası:", error);
    process.exit(1);
});
