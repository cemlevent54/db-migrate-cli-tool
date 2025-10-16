const database = require("./database");

// CLI: destination table name and optional limit
const tableNameArg = process.argv[2];
const limitArg = process.argv[3];

if (!tableNameArg) {
    console.log("❌ Hedef tablo adı belirtilmedi!");
    console.log("📋 Kullanım: npm run selectstar <destination_table> [limit]");
    console.log("📋 Örnek: npm run selectstar users 50");
    process.exit(1);
}

const rowLimit = Number.isInteger(Number(limitArg)) && Number(limitArg) > 0 ? Number(limitArg) : 100;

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

        const destConn = database.getDestMySQLConnection();

        // DB adı ve tablo varlık kontrolü
        const [dbRow] = await destConn.execute('SELECT DATABASE() AS db_name');
        const dbName = dbRow[0].db_name;

        console.log(`✅ Destination veritabanına bağlandı: ${dbName}`);
        console.log("\n🔍 Hedef tablo varlık kontrolü yapılıyor...");
        const destTables = await database.getDestMySQLTableNames();
        const exists = destTables.some(t => t.toLowerCase() === tableNameArg.toLowerCase());
        if (!exists) {
            console.log(`❌ Hedef tabloda kayıt bulunamadı: ${tableNameArg}`);
            console.log("\n📊 Mevcut destination tablolarından ilk 20:");
            destTables.slice(0, 20).forEach((t, i) => console.log(`   ${i + 1}. ${t}`));
            await database.closeAllConnections();
            process.exit(1);
        }

        // Güvenli tablo adı için backtick ve whitelist (listeden eşleşeni al)
        const actualDestTable = destTables.find(t => t.toLowerCase() === tableNameArg.toLowerCase());
        const quotedTable = `\`${actualDestTable}\``;

        console.log(`\n📥 Veri çekiliyor: ${dbName}.${actualDestTable} (ilk ${rowLimit} satır)`);
        const query = `SELECT * FROM ${quotedTable} LIMIT ${rowLimit}`; // limit sayısal olduğundan güvenli
        const [rows] = await destConn.execute(query);

        if (!rows || rows.length === 0) {
            console.log("⚠️  Tablo boş veya seçilen limitte veri yok.");
        } else {
            // Konsol tablosu
            console.log("\n📋 Sonuçlar:");
            console.table(rows);
        }

        // Toplam satır sayısı bilgisi
        const [cntRows] = await destConn.execute(`SELECT COUNT(*) AS cnt FROM ${quotedTable}`);
        const totalCnt = cntRows[0]?.cnt ?? 0;
        console.log(`\n📈 Toplam satır sayısı: ${totalCnt}`);

        await database.closeAllConnections();
        process.exit(0);
    } catch (error) {
        console.error("❌ SELECT * çalıştırılırken hata:", error.message);
        await database.closeAllConnections();
        process.exit(1);
    }
})();


