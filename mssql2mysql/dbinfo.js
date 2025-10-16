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

        // Display MSSQL information
        console.log("\n🗄️  MSSQL Veritabanı:");
        console.log(`   Durum: ${dbInfo.mssql.connected ? "✅ Bağlı" : "❌ Bağlantı yok"}`);
        if (dbInfo.mssql.connected) {
            console.log(`   Tablo Sayısı: ${dbInfo.mssql.tableCount}`);
            if (dbInfo.mssql.tables.length > 0) {
                console.log(`   Tablolar: ${dbInfo.mssql.tables.join(", ")}`);
            } else {
                console.log("   Tablolar: Tablo bulunamadı");
            }
            if (dbInfo.mssql.error) {
                console.log(`   ⚠️  Hata: ${dbInfo.mssql.error}`);
            }
        }

        // Display MySQL information
        console.log("\n🐬 MySQL Veritabanı:");
        console.log(`   Durum: ${dbInfo.mysql.connected ? "✅ Bağlı" : "❌ Bağlantı yok"}`);
        if (dbInfo.mysql.connected) {
            console.log(`   Tablo Sayısı: ${dbInfo.mysql.tableCount}`);
            if (dbInfo.mysql.tables.length > 0) {
                console.log(`   Tablolar: ${dbInfo.mysql.tables.join(", ")}`);
            } else {
                console.log("   Tablolar: Tablo bulunamadı");
            }
            if (dbInfo.mysql.error) {
                console.log(`   ⚠️  Hata: ${dbInfo.mysql.error}`);
            }
        }

        console.log("\n" + "=".repeat(50));

        // Compare table names between databases
        console.log("\n🔄 Tablo isimleri karşılaştırılıyor...");
        const comparison = await database.compareTableNames();

        console.log("\n📊 Tablo Karşılaştırma Sonuçları:");
        console.log("=".repeat(50));

        console.log(`\n📈 Özet:`);
        console.log(`   MSSQL Toplam Tablo: ${comparison.differences.totalMssql}`);
        console.log(`   MySQL Toplam Tablo: ${comparison.differences.totalMysql}`);
        console.log(`   Ortak Tablo: ${comparison.differences.commonCount}`);
        console.log(`   Sadece MSSQL'de: ${comparison.mssqlOnly.length}`);
        console.log(`   Sadece MySQL'de: ${comparison.mysqlOnly.length}`);
        console.log(`   Büyük/Küçük Harf Farkı: ${comparison.differences.caseSensitive.length}`);

        if (comparison.mssqlOnly.length > 0) {
            console.log(`\n🔸 Sadece MSSQL'de bulunan tablolar (${comparison.mssqlOnly.length}):`);
            comparison.mssqlOnly.slice(0, 10).forEach(table => {
                console.log(`   - ${table}`);
            });
            if (comparison.mssqlOnly.length > 10) {
                console.log(`   ... ve ${comparison.mssqlOnly.length - 10} tablo daha`);
            }
        }

        if (comparison.mysqlOnly.length > 0) {
            console.log(`\n🔹 Sadece MySQL'de bulunan tablolar (${comparison.mysqlOnly.length}):`);
            comparison.mysqlOnly.slice(0, 10).forEach(table => {
                console.log(`   - ${table}`);
            });
            if (comparison.mysqlOnly.length > 10) {
                console.log(`   ... ve ${comparison.mysqlOnly.length - 10} tablo daha`);
            }
        }

        if (comparison.differences.caseSensitive.length > 0) {
            console.log(`\n🔤 Büyük/Küçük harf farkı olan tablolar (${comparison.differences.caseSensitive.length}):`);
            comparison.differences.caseSensitive.slice(0, 5).forEach(diff => {
                console.log(`   - MSSQL: ${diff.mssql} | MySQL: ${diff.mysql}`);
            });
            if (comparison.differences.caseSensitive.length > 5) {
                console.log(`   ... ve ${comparison.differences.caseSensitive.length - 5} tablo daha`);
            }
        }

        if (comparison.mssqlOnly.length === 0 && comparison.mysqlOnly.length === 0 && comparison.differences.caseSensitive.length === 0) {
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
