// dbinfo.js
const database = require("./database");

// Setup graceful shutdown
database.setupGracefulShutdown();

// Initialize databases and show information
database.initializeDatabases().then(async () => {
    // Get and display database information in console
    try {
        console.log("\n📊 Veritabanı Bilgileri:");
        console.log("=".repeat(50));

        const dbInfo = await database.getDatabaseInfo();

        // Display Source information
        console.log("\n🗄️  Source Supabase Veritabanı:");
        console.log(`   Durum: ${dbInfo.source.connected ? "✅ Bağlı" : "❌ Bağlantı yok"}`);
        if (dbInfo.source.connected) {
            console.log(`   Tablo Sayısı: ${dbInfo.source.tableCount}`);
            if (dbInfo.source.tables.length > 0) {
                console.log(`   Tablolar: ${dbInfo.source.tables.join(", ")}`);
            } else {
                console.log("   Tablolar: Tablo bulunamadı");
            }
            if (dbInfo.source.error) {
                console.log(`   ⚠️  Hata: ${dbInfo.source.error}`);
            }
        }

        // Display Destination information
        console.log("\n🐬 Destination Supabase Veritabanı:");
        console.log(`   Durum: ${dbInfo.destination.connected ? "✅ Bağlı" : "❌ Bağlantı yok"}`);
        if (dbInfo.destination.connected) {
            console.log(`   Tablo Sayısı: ${dbInfo.destination.tableCount}`);
            if (dbInfo.destination.tables.length > 0) {
                console.log(`   Tablolar: ${dbInfo.destination.tables.join(", ")}`);
            } else {
                console.log("   Tablolar: Tablo bulunamadı");
            }
            if (dbInfo.destination.error) {
                console.log(`   ⚠️  Hata: ${dbInfo.destination.error}`);
            }
        }

        console.log("\n" + "=".repeat(50));

        // Compare table names between databases
        console.log("\n🔄 Tablo isimleri karşılaştırılıyor...");
        const comparison = await database.compareTableNames();

        console.log("\n📊 Tablo Karşılaştırma Sonuçları:");
        console.log("=".repeat(50));

        console.log(`\n📈 Özet:`);
        console.log(`   Source Toplam Tablo: ${comparison.differences.totalSource}`);
        console.log(`   Destination Toplam Tablo: ${comparison.differences.totalDest}`);
        console.log(`   Ortak Tablo: ${comparison.differences.commonCount}`);
        console.log(`   Sadece Source'da: ${comparison.sourceOnly.length}`);
        console.log(`   Sadece Destination'da: ${comparison.destOnly.length}`);

        if (comparison.sourceOnly.length > 0) {
            console.log(`\n🔸 Sadece Source'da bulunan tablolar (${comparison.sourceOnly.length}):`);
            comparison.sourceOnly.slice(0, 10).forEach(table => {
                console.log(`   - ${table}`);
            });
            if (comparison.sourceOnly.length > 10) {
                console.log(`   ... ve ${comparison.sourceOnly.length - 10} tablo daha`);
            }
        }

        if (comparison.destOnly.length > 0) {
            console.log(`\n🔹 Sadece Destination'da bulunan tablolar (${comparison.destOnly.length}):`);
            comparison.destOnly.slice(0, 10).forEach(table => {
                console.log(`   - ${table}`);
            });
            if (comparison.destOnly.length > 10) {
                console.log(`   ... ve ${comparison.destOnly.length - 10} tablo daha`);
            }
        }

        if (comparison.sourceOnly.length === 0 && comparison.destOnly.length === 0) {
            console.log(`\n✅ Mükemmel! Her iki veritabanında da aynı tablolar mevcut.`);
        }

        console.log("\n" + "=".repeat(50));

    } catch (error) {
        console.error("❌ Veritabanı bilgileri alınırken hata:", error.message);
    }

    console.log("\n✅ Veritabanı bilgileri başarıyla alındı!");

    // Close connections and exit
    await database.closeAllConnections();
    process.exit(0);

}).catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});

