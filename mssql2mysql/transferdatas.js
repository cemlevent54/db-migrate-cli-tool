const database = require("./database");

// Get source and destination table names from command line arguments
const sourceTableName = process.argv[2];
const destinationTableNameArg = process.argv[3];

if (!sourceTableName || !destinationTableNameArg) {
    console.log("❌ Gerekli argümanlar eksik!");
    console.log("📋 Kullanım: npm run transferdataandtables <source_table> <destination_table>");
    console.log("📋 Örnek: npm run transferdataandtables products products_copy");
    console.log("\n📊 Mevcut tabloları görmek için: npm run tables");
    process.exit(1);
}

// Setup graceful shutdown
database.setupGracefulShutdown();

// Initialize databases and run transfer
database.initializeTransferDatabases().then(async () => {
    console.log("🚀 Veritabanı bağlantıları kuruldu!");
    console.log("=".repeat(80));
    console.log(`📋 Kaynak Tablo (source): ${sourceTableName}`);
    console.log(`🎯 Hedef Tablo (destination): ${destinationTableNameArg}`);
    console.log("=".repeat(80));

    const startTime = Date.now();
    let result = { success: false };
    let destTableExists = false;

    try {
        // Check if source table exists
        console.log("\n🔍 Kaynak tablo varlık kontrolü yapılıyor...");
        const sourceTables = await database.getMySQLTableNames();
        const sourceTableExists = sourceTables.find(t => t.toLowerCase() === sourceTableName.toLowerCase());

        if (!sourceTableExists) {
            console.log(`❌ Kaynak tablo '${sourceTableName}' bulunamadı!`);
            console.log("\n📊 Mevcut source tablolarından ilk 20:");
            sourceTables.slice(0, 20).forEach((table, index) => {
                console.log(`   ${index + 1}. ${table}`);
            });
            await database.closeAllConnections();
            process.exit(1);
        }

        // Check if destination table exists
        console.log("\n🔍 Hedef tablo varlık kontrolü yapılıyor...");
        const destTables = await database.getDestMySQLTableNames();
        destTableExists = destTables.find(t => t.toLowerCase() === destinationTableNameArg.toLowerCase());

        if (!destTableExists) {
            console.log(`🏗️  Hedef tablo bulunamadı, oluşturma başlatılıyor: ${destinationTableNameArg}`);
            const createStart = Date.now();
            // Read source structure and create destination table
            const sourceStructure = await database.getMySQLTableStructure(sourceTableName);
            await database.createDestMySQLTableFromStructure(destinationTableNameArg, sourceStructure);
            const createMs = Date.now() - createStart;
            console.log(`✅ Hedef tablo oluşturuldu: ${destinationTableNameArg} (⏱️ ${createMs} ms)`);
        } else {
            console.log(`✅ Hedef tablo mevcut: ${destinationTableNameArg}`);
        }

        // Fetch data from source
        console.log("\n📊 Kaynak veriler alınıyor...");
        const sourceData = await database.getMySQLTableData(sourceTableName);
        console.log(`   Toplam alınan kayıt: ${sourceData.length}`);

        if (sourceData.length === 0) {
            console.log("⚠️  Kaynak tablo boş, aktarılacak veri yok.");
            result = {
                success: true,
                sourceTable: sourceTableName,
                destinationTable: destinationTableNameArg,
                total: 0,
                inserted: 0,
                tableCreated: !destTableExists
            };
        } else {
            // Get destination structure to validate and truncate strings if needed
            const destStructure = await database.getDestMySQLTableStructure(destinationTableNameArg);

            console.log("\n📥 Veriler hedef tabloya ekleniyor...");
            const insertStart = Date.now();
            const { inserted, totalBytes } = await database.insertDestMySQLTableData(destinationTableNameArg, sourceData, destStructure);
            const insertMs = Date.now() - insertStart;
            console.log(`   ⏱️ Ekleme süresi: ${insertMs} ms`);

            result = {
                success: true,
                sourceTable: sourceTableName,
                destinationTable: destinationTableNameArg,
                total: sourceData.length,
                inserted,
                totalBytes,
                tableCreated: !destTableExists
            };
        }

    } catch (error) {
        console.error("❌ Aktarım sırasında beklenmeyen hata:", error.message);
        result = { success: false, error: error.message };
    }

    // Unified final summary (migrate.js benzeri)
    const durationMs = Date.now() - startTime;
    if (result.success) {
        const successRate = result.total > 0 ? ((result.inserted / result.total) * 100).toFixed(2) : '100.00';
        // Human-readable size
        let sizeStr = '0 B';
        if (typeof result.totalBytes === 'number') {
            const bytes = result.totalBytes;
            if (bytes >= 1024 * 1024 * 1024) sizeStr = `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
            else if (bytes >= 1024 * 1024) sizeStr = `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
            else if (bytes >= 1024) sizeStr = `${(bytes / 1024).toFixed(2)} KB`;
            else sizeStr = `${bytes} B`;
        }
        console.log("\n🎉 Aktarım tamamlandı!");
        console.log("=".repeat(80));
        console.log(`📋 Tablo: ${result.sourceTable} → ${result.destinationTable}`);
        console.log(`📊 Toplam Veri: ${result.total}`);
        console.log(`✅ Eklenen Veri: ${result.inserted}`);
        console.log(`📦 Aktarılan Veri Boyutu (yaklaşık): ${sizeStr}`);
        console.log(`📈 Başarı Oranı: ${successRate}%`);
        if (result.tableCreated) {
            console.log(`🏗️  Hedef tablo bu işlemde oluşturuldu: ${result.destinationTable}`);
        }
        console.log(`⏱️ Süre: ${durationMs} ms`);
        console.log("=".repeat(80));
    }

    // Close connections and exit
    await database.closeAllConnections();
    process.exit(result.success ? 0 : 1);

}).catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});
