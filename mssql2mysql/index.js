// index.js
const http = require("http");
const database = require("./database");

const server = http.createServer(async (req, res) => {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");

    try {
        const dbInfo = await database.getDatabaseInfo();

        const response = {
            message: "Merhaba Node.js!",
            databases: {
                mssql: {
                    status: dbInfo.mssql.connected ? "Bağlı" : "Bağlantı yok",
                    tableCount: dbInfo.mssql.tableCount,
                    tables: dbInfo.mssql.tables,
                    error: dbInfo.mssql.error || null
                },
                mysql: {
                    status: dbInfo.mysql.connected ? "Bağlı" : "Bağlantı yok",
                    tableCount: dbInfo.mysql.tableCount,
                    tables: dbInfo.mysql.tables,
                    error: dbInfo.mysql.error || null
                }
            },
            timestamp: new Date().toISOString()
        };

        res.end(JSON.stringify(response, null, 2));
    } catch (error) {
        res.statusCode = 500;
        res.end(JSON.stringify({
            error: "Veritabanı bilgileri alınırken hata oluştu",
            message: error.message,
            timestamp: new Date().toISOString()
        }, null, 2));
    }
});

const PORT = process.env.PORT;

// Setup graceful shutdown
database.setupGracefulShutdown();

// Start server after database connections are established
database.initializeDatabases().then(() => {
    server.listen(PORT, () => {
        console.log(`🚀 Sunucu çalışıyor: http://localhost:${PORT}`);
        console.log("📋 Veritabanı durumu kontrol etmek için sunucuya istek gönderin");
        console.log("💡 Detaylı veritabanı bilgileri için: npm run dbinfo");
    });
}).catch(error => {
    console.error("❌ Sunucu başlatma hatası:", error);
    process.exit(1);
});
