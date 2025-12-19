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
                source: {
                    status: dbInfo.source.connected ? "Bağlı" : "Bağlantı yok",
                    tableCount: dbInfo.source.tableCount,
                    tables: dbInfo.source.tables,
                    error: dbInfo.source.error || null
                },
                destination: {
                    status: dbInfo.destination.connected ? "Bağlı" : "Bağlantı yok",
                    tableCount: dbInfo.destination.tableCount,
                    tables: dbInfo.destination.tables,
                    error: dbInfo.destination.error || null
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

const PORT = process.env.PORT || 3000;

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

