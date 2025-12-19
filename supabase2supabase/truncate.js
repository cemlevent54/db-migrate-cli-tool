// truncate.js
const database = require("./database");
const readline = require("readline");

// Create readline interface for user input
const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

// Function to ask user confirmation
function askConfirmation(question) {
    return new Promise((resolve) => {
        rl.question(question, (answer) => {
            resolve(answer.toLowerCase().trim());
        });
    });
}

// Get table names from command line arguments
const tableNames = process.argv.slice(2);

// Truncate specified Source tables or all tables
async function truncateSourceTables() {
    console.log("🚀 Source Supabase veritabanına bağlanılıyor...");

    try {
        // Initialize database connections
        await database.initializeDatabases();

        if (!database.isSourceConnected()) {
            throw new Error("Source bağlantısı kurulamadı");
        }

        console.log("✅ Source Supabase veritabanına başarıyla bağlanıldı!");

        let tablesToTruncate = [];

        if (tableNames.length === 0) {
            // No table names provided - truncate all tables
            console.log("📋 Tablo listesi alınıyor...");
            const allTables = await database.getSourceTableNames();

            if (allTables.length === 0) {
                console.log("⚠️  Source'da tablo bulunamadı");
                return;
            }

            tablesToTruncate = allTables;
            console.log(`\n📊 Toplam ${allTables.length} tablo bulundu:`);
            allTables.forEach((table, index) => {
                console.log(`   ${index + 1}. ${table}`);
            });
        } else {
            // Specific table names provided
            tablesToTruncate = tableNames.map(name => name.toLowerCase());
            console.log(`\n📋 Belirtilen tablolar: ${tableNames.join(', ')}`);

            // Verify tables exist
            const allTables = await database.getSourceTableNames();
            const nonExistentTables = tablesToTruncate.filter(table => !allTables.includes(table));

            if (nonExistentTables.length > 0) {
                console.log(`\n⚠️  Aşağıdaki tablolar Source'da bulunamadı:`);
                nonExistentTables.forEach(table => {
                    console.log(`   - ${table}`);
                });
                console.log("\n📋 Mevcut tablolar:");
                allTables.forEach((table, index) => {
                    console.log(`   ${index + 1}. ${table}`);
                });
                return;
            }
        }

        // Ask for confirmation
        console.log("\n⚠️  DİKKAT: Bu işlem belirtilen tablolardaki verileri kalıcı olarak silecektir!");
        console.log("⚠️  Bu işlem geri alınamaz!");

        const confirmation = await askConfirmation("\n❓ Devam etmek istediğinizden emin misiniz? (EVET/yazın): ");

        if (confirmation !== "evet") {
            console.log("❌ İşlem iptal edildi.");
            return;
        }

        // Truncate specified tables
        console.log("\n🗑️  Tablolar temizleniyor...");
        console.log("=".repeat(50));

        let successCount = 0;
        let errorCount = 0;
        const errors = [];
        const sourcePool = database.getSourceConnection();

        for (const table of tablesToTruncate) {
            try {
                await sourcePool.query(`DELETE FROM "${table}"`);
                successCount++;
                console.log(`✅ ${table} - Temizlendi`);
            } catch (error) {
                errorCount++;
                errors.push({ table, error: error.message });
                console.log(`❌ ${table} - Hata: ${error.message}`);
            }
        }

        // Show results
        console.log("\n" + "=".repeat(50));
        console.log("📊 Temizleme Sonuçları:");
        console.log(`✅ Başarılı: ${successCount} tablo`);
        console.log(`❌ Hatalı: ${errorCount} tablo`);
        console.log(`📈 Başarı Oranı: ${((successCount / tablesToTruncate.length) * 100).toFixed(2)}%`);

        if (errors.length > 0) {
            console.log("\n❌ Hata Detayları:");
            errors.forEach(({ table, error }) => {
                console.log(`   - ${table}: ${error}`);
            });
        }

        if (successCount > 0) {
            console.log("\n🎉 Tablolar başarıyla temizlendi!");
        }

    } catch (error) {
        console.error("❌ Truncate işlemi sırasında hata:", error.message);
    } finally {
        // Close readline interface
        rl.close();

        // Close database connections
        await database.closeAllConnections();
        process.exit(0);
    }
}

// Handle process termination
process.on('SIGINT', async () => {
    console.log("\n\n⚠️  İşlem kullanıcı tarafından iptal edildi.");
    rl.close();
    await database.closeAllConnections();
    process.exit(0);
});

// Start the truncate process
truncateSourceTables().catch(async (error) => {
    console.error("❌ Beklenmeyen hata:", error);
    rl.close();
    await database.closeAllConnections();
    process.exit(1);
});

