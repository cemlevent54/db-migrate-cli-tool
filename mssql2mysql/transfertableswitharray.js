const fs = require("fs");
const path = require("path");
const database = require("./database");

// Optional: JSON path via CLI. If provided, read mappings from file.
// JSON format examples:
// [
//   { "source": "products", "destination": "products_archive" },
//   { "source": "users", "destination": "users" }
// ]
// or
// [ ["products","products_archive"], ["users","users"] ]
const jsonPathArg = process.argv[2];

// Inline mappings (edit as needed if no JSON provided)
let mappings = [
    { source: "products", destination: "products" },
    { source: "users", destination: "users" },
    { source: "orders", destination: "orders" },
];

if (jsonPathArg) {
    try {
        const abs = path.isAbsolute(jsonPathArg) ? jsonPathArg : path.join(process.cwd(), jsonPathArg);
        const txt = fs.readFileSync(abs, "utf8");
        const arr = JSON.parse(txt);
        mappings = arr.map(item => {
            if (Array.isArray(item)) {
                return { source: item[0], destination: item[1] || item[0] };
            }
            return { source: item.source, destination: item.destination || item.source };
        });
    } catch (e) {
        console.log("❌ JSON dosyası okunamadı veya geçersiz:", e.message);
        process.exit(1);
    }
}

if (!mappings || mappings.length === 0) {
    console.log("❌ Aktarılacak tablo eşleştirmesi bulunamadı.");
    console.log("📋 Kullanım:");
    console.log("   npm run transfertableswitharray                 # dosyasız, script içindeki dizi kullanılır");
    console.log("   npm run transfertableswitharray ./tables.json  # JSON dosyasından eşleştirme");
    process.exit(1);
}

database.setupGracefulShutdown();

(async () => {
    const startedAt = Date.now();
    let grandInserted = 0;
    let grandTotal = 0;
    let grandBytes = 0;
    let failures = 0;

    // Tablo durumlarını takip etmek için
    const tableResults = [];

    console.log("🔄 Transfer veritabanı bağlantıları kuruluyor...");
    const init = await database.initializeTransferDatabases();
    if (!init.source || !init.destination) {
        console.log("❌ Bağlantılar kurulamadı. .env ayarlarını kontrol edin.");
        await database.closeAllConnections();
        process.exit(1);
    }
    console.log("🎉 Transfer veritabanı bağlantıları başarılı!");
    console.log("=".repeat(80));
    console.log("🚀 Veritabanı bağlantıları kuruldu!");
    console.log("=".repeat(80));

    for (const map of mappings) {
        const sourceTable = map.source;
        const destTable = map.destination || map.source;
        const tableStart = Date.now();

        console.log("\n" + "=".repeat(80));
        console.log(`📋 Kaynak Tablo (source): ${sourceTable}`);
        console.log(`🎯 Hedef Tablo (destination): ${destTable}`);
        console.log("=".repeat(80));

        try {
            // Source exists?
            console.log("\n🔍 Kaynak tablo varlık kontrolü yapılıyor...");
            const sourceTables = await database.getMySQLTableNames();
            const srcExists = sourceTables.some(t => t.toLowerCase() === sourceTable.toLowerCase());
            if (!srcExists) {
                console.log(`❌ Kaynak tablo bulunamadı: ${sourceTable}`);
                failures++;
                tableResults.push({
                    source: sourceTable,
                    destination: destTable,
                    status: 'FAILED',
                    reason: 'Kaynak tablo bulunamadı',
                    records: 0,
                    inserted: 0,
                    bytes: 0,
                    duration: Date.now() - tableStart
                });
                continue;
            }

            // Destination exists?
            console.log("\n🔍 Hedef tablo varlık kontrolü yapılıyor...");
            const destTables = await database.getDestMySQLTableNames();
            const dstExists = destTables.some(t => t.toLowerCase() === destTable.toLowerCase());
            let tableCreated = false;
            if (!dstExists) {
                console.log(`🏗️  Hedef tablo bulunamadı, oluşturma başlatılıyor: ${destTable}`);
                const sourceStructure = await database.getMySQLTableStructure(sourceTable);
                const createStart = Date.now();
                await database.createDestMySQLTableFromStructure(destTable, sourceStructure);
                const createMs = Date.now() - createStart;
                console.log(`✅ Destination tablo başarıyla oluşturuldu: ${destTable} (⏱️ ${createMs} ms)`);
                tableCreated = true;
            } else {
                console.log(`❌ Hedef tablo zaten mevcut: ${destTable}. Güvenlik gereği işlem durduruluyor.`);
                const totalMs = Date.now() - startedAt;
                console.log("\n📦 Genel Özet (erken sonlandırma)");
                console.log("-".repeat(40));
                console.log(`✅ Toplam Eklenen: ${grandInserted}`);
                console.log(`📊 Toplam Kaynak Kayıt: ${grandTotal}`);
                console.log(`📦 Toplam Aktarım Boyutu (yaklaşık): ${grandBytes} B`);
                console.log(`⏱️ Toplam Süre: ${totalMs} ms`);
                console.log(`⚠️  Başarısız Tablo Sayısı: ${failures + 1}`);
                await database.closeAllConnections();
                process.exit(1);
            }

            // Fetch data
            console.log("\n📊 Kaynak veriler alınıyor...");
            const sourceData = await database.getMySQLTableData(sourceTable);
            console.log(`   Toplam alınan kayıt: ${sourceData.length}`);
            grandTotal += sourceData.length;

            if (sourceData.length === 0) {
                const tookMs = Date.now() - tableStart;
                console.log("⚠️  Kaynak tablo boş, aktarılacak veri yok.");
                console.log("\n🎉 Aktarım tamamlandı!");
                console.log("=".repeat(80));
                console.log(`📋 Tablo: ${sourceTable} → ${destTable}`);
                console.log(`📊 Toplam Veri: 0`);
                console.log(`✅ Eklenen Veri: 0`);
                console.log(`📈 Başarı Oranı: 100.00%`);
                if (tableCreated) console.log(`🏗️  Hedef tablo bu işlemde oluşturuldu: ${destTable}`);
                console.log(`⏱️ Süre: ${tookMs} ms`);
                console.log("=".repeat(80));

                tableResults.push({
                    source: sourceTable,
                    destination: destTable,
                    status: 'SUCCESS',
                    reason: 'Boş tablo',
                    records: 0,
                    inserted: 0,
                    bytes: 0,
                    duration: tookMs,
                    tableCreated: tableCreated
                });
                continue;
            }

            // Insert into destination with progress logging inside
            const destStructure = await database.getDestMySQLTableStructure(destTable);
            console.log("\n📥 Veriler hedef tabloya ekleniyor...");
            const insertStart = Date.now();
            const { inserted, totalBytes } = await database.insertDestMySQLTableData(destTable, sourceData, destStructure);
            const insertMs = Date.now() - insertStart;
            console.log(`   ⏱️ Ekleme süresi: ${insertMs} ms`);

            grandInserted += inserted;
            grandBytes += (totalBytes || 0);

            // Human-readable size
            let sizeStr = '0 B';
            if (typeof totalBytes === 'number') {
                const bytes = totalBytes;
                if (bytes >= 1024 * 1024 * 1024) sizeStr = `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
                else if (bytes >= 1024 * 1024) sizeStr = `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
                else if (bytes >= 1024) sizeStr = `${(bytes / 1024).toFixed(2)} KB`;
                else sizeStr = `${bytes} B`;
            }

            const tableMs = Date.now() - tableStart;
            const successRate = sourceData.length > 0 ? ((inserted / sourceData.length) * 100).toFixed(2) : '100.00';

            console.log("\n🎉 Aktarım tamamlandı!");
            console.log("=".repeat(80));
            console.log(`📋 Tablo: ${sourceTable} → ${destTable}`);
            console.log(`📊 Toplam Veri: ${sourceData.length}`);
            console.log(`✅ Eklenen Veri: ${inserted}`);
            console.log(`📦 Aktarılan Veri Boyutu (yaklaşık): ${sizeStr}`);
            console.log(`📈 Başarı Oranı: ${successRate}%`);
            if (tableCreated) console.log(`🏗️  Hedef tablo bu işlemde oluşturuldu: ${destTable}`);
            console.log(`⏱️ Süre: ${tableMs} ms`);
            console.log("=".repeat(80));

            // Başarılı işlem sonucunu kaydet
            tableResults.push({
                source: sourceTable,
                destination: destTable,
                status: 'SUCCESS',
                reason: 'Veri aktarımı başarılı',
                records: sourceData.length,
                inserted: inserted,
                bytes: totalBytes || 0,
                duration: tableMs,
                tableCreated: tableCreated,
                successRate: parseFloat(successRate)
            });

        } catch (err) {
            console.error("❌ Aktarım hatası:", err.message);
            failures++;

            // Hatalı işlem sonucunu kaydet
            tableResults.push({
                source: sourceTable,
                destination: destTable,
                status: 'FAILED',
                reason: err.message,
                records: 0,
                inserted: 0,
                bytes: 0,
                duration: Date.now() - tableStart
            });
        }
    }

    const totalMs = Date.now() - startedAt;
    // Human-readable size for grandBytes
    let grandSizeStr = '0 B';
    if (grandBytes >= 1024 * 1024 * 1024) grandSizeStr = `${(grandBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    else if (grandBytes >= 1024 * 1024) grandSizeStr = `${(grandBytes / (1024 * 1024)).toFixed(2)} MB`;
    else if (grandBytes >= 1024) grandSizeStr = `${(grandBytes / 1024).toFixed(2)} KB`;
    else grandSizeStr = `${grandBytes} B`;

    console.log("\n📦 Genel Özet");
    console.log("-".repeat(40));
    console.log(`✅ Toplam Eklenen: ${grandInserted}`);
    console.log(`📊 Toplam Kaynak Kayıt: ${grandTotal}`);
    console.log(`📦 Toplam Aktarım Boyutu (yaklaşık): ${grandSizeStr}`);
    console.log(`⏱️ Toplam Süre: ${totalMs} ms`);
    console.log(`⚠️  Başarısız Tablo Sayısı: ${failures}`);

    // Detaylı tablo raporu
    console.log("\n📋 Tablo Detay Raporu");
    console.log("=".repeat(80));

    if (tableResults.length === 0) {
        console.log("❌ İşlenen tablo bulunamadı.");
    } else {
        // Başarılı tablolar
        const successfulTables = tableResults.filter(t => t.status === 'SUCCESS');
        const failedTables = tableResults.filter(t => t.status === 'FAILED');

        console.log(`\n✅ Başarılı Tablolar (${successfulTables.length}):`);
        console.log("-".repeat(60));
        successfulTables.forEach((table, index) => {
            const sizeStr = table.bytes >= 1024 ? `${(table.bytes / 1024).toFixed(2)} KB` : `${table.bytes} B`;
            const createdIcon = table.tableCreated ? "🏗️ " : "   ";
            const successRateStr = table.successRate !== undefined ? ` (${table.successRate}%)` : '';
            console.log(`${index + 1}. ${createdIcon}${table.source} → ${table.destination}`);
            console.log(`   📊 Kayıt: ${table.records} → ${table.inserted}${successRateStr}`);
            console.log(`   📦 Boyut: ${sizeStr} | ⏱️ Süre: ${table.duration}ms`);
            console.log(`   💬 ${table.reason}`);
            console.log("");
        });

        if (failedTables.length > 0) {
            console.log(`\n❌ Başarısız Tablolar (${failedTables.length}):`);
            console.log("-".repeat(60));
            failedTables.forEach((table, index) => {
                console.log(`${index + 1}. ${table.source} → ${table.destination}`);
                console.log(`   ❌ Hata: ${table.reason}`);
                console.log(`   ⏱️ Süre: ${table.duration}ms`);
                console.log("");
            });
        }

        // İstatistikler
        const totalTables = tableResults.length;
        const createdTables = tableResults.filter(t => t.tableCreated).length;
        const totalRecords = tableResults.reduce((sum, t) => sum + t.records, 0);
        const totalInserted = tableResults.reduce((sum, t) => sum + t.inserted, 0);
        const totalBytes = tableResults.reduce((sum, t) => sum + t.bytes, 0);
        const avgDuration = tableResults.reduce((sum, t) => sum + t.duration, 0) / totalTables;

        console.log("📊 İstatistikler:");
        console.log("-".repeat(40));
        console.log(`📋 Toplam İşlenen Tablo: ${totalTables}`);
        console.log(`🏗️ Oluşturulan Tablo: ${createdTables}`);
        console.log(`✅ Başarılı: ${successfulTables.length}`);
        console.log(`❌ Başarısız: ${failedTables.length}`);
        console.log(`📈 Başarı Oranı: ${((successfulTables.length / totalTables) * 100).toFixed(1)}%`);
        console.log(`📊 Toplam Kayıt: ${totalRecords} → ${totalInserted}`);
        console.log(`📦 Toplam Boyut: ${grandSizeStr}`);
        console.log(`⏱️ Ortalama Süre: ${avgDuration.toFixed(0)}ms`);
    }

    console.log("=".repeat(80));

    await database.closeAllConnections();
    process.exit(failures > 0 ? 1 : 0);
})();


