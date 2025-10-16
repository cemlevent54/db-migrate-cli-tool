const database = require("./database");

// CLI: destination table name
const destTable = process.argv[2];

if (!destTable) {
    console.log("❌ Hedef tablo adı belirtilmedi!");
    console.log("📋 Kullanım: npm run destinationtruncate <destination_table>");
    console.log("📋 Örnek: npm run destinationtruncate users");
    process.exit(1);
}

// Graceful shutdown
database.setupGracefulShutdown();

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

        // Destination tablo var mı?
        console.log("\n🔍 Hedef tablolar kontrol ediliyor...");
        const destTables = await database.getDestMySQLTableNames();
        const exists = destTables.some(t => t.toLowerCase() === destTable.toLowerCase());

        if (!exists) {
            console.log(`❌ Hedef tablo bulunamadı: ${destTable}`);
            console.log("\n📊 Mevcut destination tablolarından ilk 20:");
            destTables.slice(0, 20).forEach((t, i) => console.log(`   ${i + 1}. ${t}`));
            await database.closeAllConnections();
            process.exit(1);
        }

        // Satır sayısı önce/sonra (opsiyonel)
        const destConn = database.getDestMySQLConnection();
        const [dbRow] = await destConn.execute('SELECT DATABASE() AS db_name');
        const dbName = dbRow[0].db_name;
        const [beforeRows] = await destConn.execute(`SELECT COUNT(*) AS cnt FROM ${destTable}`);
        const before = beforeRows[0]?.cnt ?? 0;

        console.log(`\n🗑️  Hedef tablo temizleniyor: ${dbName}.${destTable}`);
        await database.clearDestMySQLTableData(destTable);

        const [afterRows] = await destConn.execute(`SELECT COUNT(*) AS cnt FROM ${destTable}`);
        const after = afterRows[0]?.cnt ?? 0;

        console.log("\n🎉 İşlem tamamlandı");
        console.log("=".repeat(60));
        console.log(`📋 Tablo: ${dbName}.${destTable}`);
        console.log(`📊 Önceki Satır Sayısı: ${before}`);
        console.log(`✅ Sonraki Satır Sayısı: ${after}`);
        console.log("=".repeat(60));

        await database.closeAllConnections();
        process.exit(0);
    } catch (error) {
        console.error("❌ Destination truncate sırasında hata:", error.message);
        await database.closeAllConnections();
        process.exit(1);
    }
})();


