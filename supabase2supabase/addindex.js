const database = require("./database");

// Get table name and column name from command line arguments
const tableName = process.argv[2];
const columnNames = process.argv.slice(3);

if (!tableName) {
    console.log("❌ Tablo adı belirtilmedi!");
    console.log("📋 Kullanım: npm run addindex <tablo_adi> [sütun_adi1] [sütun_adi2] ...");
    console.log("📋 Örnek: npm run addindex products name");
    console.log("📋 Örnek: npm run addindex users email username");
    console.log("\n📊 Mevcut tabloları görmek için: npm run tables");
    process.exit(1);
}

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to check if index already exists
async function checkIndexExists(pool, tableName, indexName) {
    try {
        const result = await pool.query(`
            SELECT COUNT(*) as count 
            FROM pg_indexes 
            WHERE schemaname = 'public' 
            AND tablename = $1 
            AND indexname = $2
        `, [tableName.toLowerCase(), indexName.toLowerCase()]);
        return parseInt(result.rows[0].count) > 0;
    } catch (error) {
        console.error("❌ Index varlık kontrolü hatası:", error.message);
        return false;
    }
}

// Function to add index to Destination table
async function addIndexToDest(pool, tableName, columnNames) {
    const indexName = `idx_${tableName}_${columnNames.join('_')}`.toLowerCase();

    try {
        console.log(`\n🔍 ${tableName} tablosu kontrol ediliyor...`);

        // Check if table exists
        const tableExists = await pool.query(`
            SELECT COUNT(*) as count 
            FROM information_schema.tables 
            WHERE table_schema = 'public' 
            AND table_name = $1
        `, [tableName.toLowerCase()]);

        if (parseInt(tableExists.rows[0].count) === 0) {
            console.log(`❌ ${tableName}: Tablo Destination'de bulunamadı`);
            return { success: false, reason: 'Tablo bulunamadı' };
        }

        // Check if index already exists
        const indexExists = await checkIndexExists(pool, tableName, indexName);
        if (indexExists) {
            console.log(`⚠️ ${tableName}: Index '${indexName}' zaten mevcut`);
            return { success: true, reason: 'Index zaten mevcut', indexName };
        }

        // Build index columns
        const indexColumns = columnNames.map(col => `"${col}"`).join(', ');

        // Build CREATE INDEX statement
        const createIndexQuery = `CREATE INDEX "${indexName}" ON "${tableName.toLowerCase()}" (${indexColumns})`;

        console.log(`🔧 ${tableName} için CREATE INDEX komutu hazırlandı:`);
        console.log(`   ${createIndexQuery}`);

        console.log(`⚡ ${tableName} tablosuna Index ekleniyor...`);
        await pool.query(createIndexQuery);

        console.log(`✅ ${tableName}: Index '${indexName}' başarıyla eklendi!`);
        console.log(`   📋 Index kolonları: ${columnNames.join(', ')}`);

        return { success: true, reason: 'Index başarıyla eklendi', indexName };

    } catch (error) {
        console.log(`❌ ${tableName}: ${error.message}`);
        return { success: false, reason: error.message };
    }
}

// Main function
(async () => {
    console.log("🔄 Destination veritabanı bağlantısı kuruluyor...");

    try {
        // Initialize Destination connection
        const destInit = await database.initializeDestinationDatabase();
        if (!destInit.destination) {
            console.log("❌ Destination bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ Destination bağlantısı başarılı!");
        console.log("=".repeat(80));

        // Get Destination connection
        const destPool = database.getDestConnection();

        // If no column names provided, try to get from table structure
        let columnsToIndex = columnNames;
        if (columnsToIndex.length === 0) {
            console.log(`\n⚠️  Sütun adları belirtilmedi. Tablo yapısı kontrol ediliyor...`);
            const structure = await database.getDestTableStructure(tableName);
            if (structure.length === 0) {
                console.log(`❌ ${tableName} tablosu bulunamadı veya yapısı alınamadı`);
                await database.closeAllConnections();
                process.exit(1);
            }
            // Use first column as default
            columnsToIndex = [structure[0].COLUMN_NAME];
            console.log(`📋 Varsayılan olarak ilk sütun kullanılıyor: ${columnsToIndex[0]}`);
        }

        console.log(`\n🎯 ${tableName} tablosuna Index ekleniyor...`);
        console.log("=".repeat(80));

        const result = await addIndexToDest(destPool, tableName, columnsToIndex);

        // Summary
        console.log("\n📊 ÖZET");
        console.log("=".repeat(80));
        console.log(`📋 Tablo: ${tableName}`);
        console.log(`📋 Index Kolonları: ${columnsToIndex.join(', ')}`);
        console.log(`🎯 Durum: ${result.success ? '✅ BAŞARILI' : '❌ BAŞARISIZ'}`);
        console.log(`💬 Açıklama: ${result.reason}`);
        if (result.indexName) {
            console.log(`🔑 Index Adı: ${result.indexName}`);
        }

        if (result.success) {
            console.log(`\n🎉 ${tableName} tablosuna Index başarıyla eklendi!`);
        } else {
            console.log(`\n❌ ${tableName} tablosuna Index eklenemedi!`);
        }

    } catch (error) {
        console.error("❌ Index ekleme sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections
    await database.closeAllConnections();
    process.exit(0);

})().catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});

