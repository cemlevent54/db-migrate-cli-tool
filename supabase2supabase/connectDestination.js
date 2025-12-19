const { Pool } = require('pg');
require("dotenv").config();

// Destination Supabase PostgreSQL Configuration
const destConfig = {
    connectionString: process.env.DESTINATION_DATABASE_URL,
    ssl: process.env.DEST_SSL === 'true' ? { rejectUnauthorized: false } : false
};

console.log("🔄 Destination Supabase bağlantısı test ediliyor...");
console.log(`📋 Connection String: ${process.env.DESTINATION_DATABASE_URL ? '***' : 'YOK'}`);

// Test destination connection
async function testDestinationConnection() {
    let pool = null;

    try {
        console.log("\n🔄 Bağlantı kuruluyor...");

        pool = new Pool(destConfig);

        // Test connection
        const client = await pool.connect();
        await client.query('SELECT NOW()');
        client.release();
        console.log("✅ Destination Supabase bağlantısı başarılı!");

        // Get database info
        console.log("\n🔄 Veritabanı bilgileri alınıyor...");
        const dbInfo = await pool.query("SELECT current_database() as current_db, version() as pg_version");
        console.log("✅ Veritabanı bilgileri alındı!");
        console.log(`📊 Mevcut DB: ${dbInfo.rows[0].current_db}`);
        console.log(`📊 PostgreSQL Versiyonu: ${dbInfo.rows[0].pg_version}`);

        // Get table count
        console.log("\n🔄 Tablo sayısı alınıyor...");
        const tableCount = await pool.query(
            "SELECT COUNT(*) as table_count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
        );
        console.log("✅ Tablo sayısı alındı!");
        console.log(`📊 Toplam Tablo Sayısı: ${tableCount.rows[0].table_count}`);

        // List all table names with row counts
        console.log("\n🔄 Tüm tablolar ve satır sayıları alınıyor...");
        const allTables = await pool.query(
            "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
        );

        if (allTables.rows.length === 0) {
            console.log("⚠️  Bu veritabanında tablo bulunmuyor.");
        } else {
            let grandTotal = 0;
            for (const t of allTables.rows) {
                const tableName = t.table_name;
                try {
                    const cntResult = await pool.query(`SELECT COUNT(*) AS cnt FROM "${tableName}"`);
                    const cnt = parseInt(cntResult.rows[0]?.cnt ?? 0);
                    grandTotal += cnt;
                    console.log(`   - ${tableName}: ${cnt}`);
                } catch (e) {
                    console.log(`   - ${tableName}: sayım hatası (${e.message})`);
                }
            }
            console.log(`\n📈 Toplam satır (tüm tablolar): ${grandTotal}`);
        }

        console.log("\n🎉 Destination Supabase bağlantısı tamamen başarılı!");
        console.log("=".repeat(60));
        console.log("✅ Bağlantı: BAŞARILI");
        console.log("✅ Test Sorgusu: BAŞARILI");
        console.log("✅ Veritabanı Bilgileri: BAŞARILI");
        console.log("✅ Tablo Sayısı: BAŞARILI");
        console.log("=".repeat(60));

        return { success: true, message: "Tüm testler başarılı!" };

    } catch (error) {
        console.error("\n❌ Destination Supabase bağlantı hatası!");
        console.error("=".repeat(60));
        console.error(`❌ Hata Türü: ${error.code || 'UNKNOWN'}`);
        console.error(`❌ Hata Mesajı: ${error.message}`);
        console.error("=".repeat(60));

        // Common error solutions
        console.log("\n💡 Çözüm Önerileri:");
        if (error.code === 'ECONNREFUSED') {
            console.log("   - Sunucu adresini kontrol edin");
            console.log("   - Port numarasını kontrol edin");
            console.log("   - Sunucu çalışıyor mu?");
        } else if (error.code === '28P01') {
            console.log("   - Kullanıcı adını kontrol edin");
            console.log("   - Şifreyi kontrol edin");
            console.log("   - Kullanıcı izinlerini kontrol edin");
        } else if (error.code === '3D000') {
            console.log("   - Veritabanı adını kontrol edin");
            console.log("   - Veritabanı mevcut mu?");
        } else if (error.code === 'ENOTFOUND') {
            console.log("   - Host adresini kontrol edin");
            console.log("   - DNS çözümlemesini kontrol edin");
        }

        return { success: false, error: error.message };

    } finally {
        // Close connection
        if (pool) {
            try {
                await pool.end();
                console.log("\n🔄 PostgreSQL bağlantısı kapatıldı");
            } catch (closeError) {
                console.error("❌ PostgreSQL bağlantısı kapatılırken hata:", closeError.message);
            }
        }
    }
}

// Run the test
testDestinationConnection().then(result => {
    if (result.success) {
        console.log("\n🎯 Test Sonucu: BAŞARILI");
        process.exit(0);
    } else {
        console.log("\n🎯 Test Sonucu: BAŞARISIZ");
        process.exit(1);
    }
}).catch(error => {
    console.error("\n❌ Beklenmeyen hata:", error.message);
    process.exit(1);
});

