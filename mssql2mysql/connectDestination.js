const mysql = require("mysql2/promise");
const { Client } = require("ssh2");
const fs = require("fs");
require("dotenv").config();

// Destination MySQL Database Configuration
const destMysqlConfig = {
    host: process.env.DEST_MYSQL_HOST,
    port: parseInt(process.env.DEST_MYSQL_PORT),
    database: process.env.DEST_MYSQL_DATABASE,
    user: process.env.DEST_MYSQL_USER,
    password: process.env.DEST_MYSQL_PASSWORD
};

console.log("🔄 Destination MySQL bağlantısı test ediliyor...");
console.log(`📋 Host: ${destMysqlConfig.host}`);
console.log(`📋 Port: ${destMysqlConfig.port}`);
console.log(`📋 Database: ${destMysqlConfig.database}`);
console.log(`📋 User: ${destMysqlConfig.user}`);
console.log(`📋 Password: ${destMysqlConfig.password ? '***' : 'YOK'}`);

// SSH Tunnel Configuration
const sshConfig = {
    host: process.env.SSH_HOST,
    port: parseInt(process.env.SSH_PORT || '22'),
    username: process.env.SSH_USER,
    password: process.env.SSH_PASSWORD || undefined,
    privateKey: process.env.SSH_PRIVATE_KEY_PATH ? fs.readFileSync(process.env.SSH_PRIVATE_KEY_PATH) : undefined,
    passphrase: process.env.SSH_PRIVATE_KEY_PASSPHRASE || undefined,
    // Robustness
    readyTimeout: parseInt(process.env.SSH_READY_TIMEOUT || '20000'),
    keepaliveInterval: parseInt(process.env.SSH_KEEPALIVE_INTERVAL || '10000'),
    keepaliveCountMax: parseInt(process.env.SSH_KEEPALIVE_COUNT || '3')
};

console.log("\n🔐 SSH tüneli ile bağlanılacak...");
console.log(`📋 SSH Host: ${sshConfig.host}`);
console.log(`📋 SSH Port: ${sshConfig.port}`);
console.log(`📋 SSH User: ${sshConfig.username}`);
console.log(`📋 SSH Auth: ${sshConfig.privateKey ? 'privateKey' : (sshConfig.password ? 'password' : 'YOK')}`);

// Test destination MySQL connection
async function testDestinationConnection() {
    let connection = null;
    let ssh = null;

    try {
        console.log("\n🔄 Bağlantı kuruluyor...");

        // Establish SSH tunnel first
        ssh = new Client();
        await new Promise((resolve, reject) => {
            ssh.on('ready', resolve).on('error', reject).connect(sshConfig);
        });
        console.log("✅ SSH bağlantısı kuruldu");

        // Forward a connection through SSH to MySQL host:port
        const stream = await new Promise((resolve, reject) => {
            ssh.forwardOut(
                '127.0.0.1',
                0,
                destMysqlConfig.host,
                destMysqlConfig.port,
                (err, s) => (err ? reject(err) : resolve(s))
            );
        });
        console.log("✅ SSH tüneli oluşturuldu");

        // Create MySQL connection over the SSH stream
        connection = await mysql.createConnection({
            user: destMysqlConfig.user,
            password: destMysqlConfig.password,
            database: destMysqlConfig.database,
            stream
        });
        console.log("✅ Destination MySQL bağlantısı (SSH tüneli üzerinden) başarılı!");

        // Test query
        console.log("\n🔄 Test sorgusu çalıştırılıyor...");
        const [rows] = await connection.execute("SELECT 1 as test, NOW() as current_datetime");
        console.log("✅ Test sorgusu başarılı!");
        console.log(`📊 Sonuç: ${JSON.stringify(rows[0])}`);

        // Get database info
        console.log("\n🔄 Veritabanı bilgileri alınıyor...");
        const [dbInfo] = await connection.execute("SELECT DATABASE() as current_db, VERSION() as mysql_version");
        console.log("✅ Veritabanı bilgileri alındı!");
        console.log(`📊 Mevcut DB: ${dbInfo[0].current_db}`);
        console.log(`📊 MySQL Versiyonu: ${dbInfo[0].mysql_version}`);

        // Get table count
        console.log("\n🔄 Tablo sayısı alınıyor...");
        const [tableCount] = await connection.execute(
            "SELECT COUNT(*) as table_count FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'",
            [destMysqlConfig.database]
        );
        console.log("✅ Tablo sayısı alındı!");
        console.log(`📊 Toplam Tablo Sayısı: ${tableCount[0].table_count}`);

        // List all table names with row counts
        console.log("\n🔄 Tüm tablolar ve satır sayıları alınıyor...");
        const [allTables] = await connection.execute(
            "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME",
            [destMysqlConfig.database]
        );

        if (allTables.length === 0) {
            console.log("⚠️  Bu veritabanında tablo bulunmuyor.");
        } else {
            let grandTotal = 0;
            for (const t of allTables) {
                const tableName = t.TABLE_NAME;
                try {
                    const [cntRows] = await connection.execute(`SELECT COUNT(*) AS cnt FROM \`${tableName}\``);
                    const cnt = cntRows[0]?.cnt ?? 0;
                    grandTotal += cnt;
                    console.log(`   - ${tableName}: ${cnt}`);
                } catch (e) {
                    console.log(`   - ${tableName}: sayım hatası (${e.message})`);
                }
            }
            console.log(`\n📈 Toplam satır (tüm tablolar): ${grandTotal}`);
        }

        console.log("\n🎉 Destination MySQL bağlantısı tamamen başarılı!");
        console.log("=".repeat(60));
        console.log("✅ Bağlantı: BAŞARILI");
        console.log("✅ Test Sorgusu: BAŞARILI");
        console.log("✅ Veritabanı Bilgileri: BAŞARILI");
        console.log("✅ Tablo Sayısı: BAŞARILI");
        console.log("=".repeat(60));

        return { success: true, message: "Tüm testler başarılı!" };

    } catch (error) {
        console.error("\n❌ Destination MySQL bağlantı hatası!");
        console.error("=".repeat(60));
        console.error(`❌ Hata Türü: ${error.code || 'UNKNOWN'}`);
        console.error(`❌ Hata Mesajı: ${error.message}`);
        console.error(`❌ SQL State: ${error.sqlState || 'N/A'}`);
        console.error(`❌ Errno: ${error.errno || 'N/A'}`);
        console.error("=".repeat(60));

        // Common error solutions
        console.log("\n💡 Çözüm Önerileri:");
        if (error.code === 'ECONNREFUSED') {
            console.log("   - Sunucu adresini kontrol edin");
            console.log("   - Port numarasını kontrol edin");
            console.log("   - Sunucu çalışıyor mu?");
        } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
            console.log("   - Kullanıcı adını kontrol edin");
            console.log("   - Şifreyi kontrol edin");
            console.log("   - Kullanıcı izinlerini kontrol edin");
        } else if (error.code === 'ER_BAD_DB_ERROR') {
            console.log("   - Veritabanı adını kontrol edin");
            console.log("   - Veritabanı mevcut mu?");
        } else if (error.code === 'ENOTFOUND') {
            console.log("   - Host adresini kontrol edin");
            console.log("   - DNS çözümlemesini kontrol edin");
        }

        return { success: false, error: error.message };

    } finally {
        // Close connection
        if (connection) {
            try {
                await connection.end();
                console.log("\n🔄 MySQL bağlantısı kapatıldı");
            } catch (closeError) {
                console.error("❌ MySQL bağlantısı kapatılırken hata:", closeError.message);
            }
        }
        if (ssh) {
            try {
                ssh.end();
                console.log("🔄 SSH bağlantısı kapatıldı");
            } catch (sshCloseError) {
                console.error("❌ SSH bağlantısı kapatılırken hata:", sshCloseError.message);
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
