const database = require("./database");

// Get table name from command line arguments (optional for bulk processing)
const specificTable = process.argv[2];
const processAllTables = !specificTable;

// Setup graceful shutdown
database.setupGracefulShutdown();

// Query to get Primary Keys from Source
const PRIMARY_KEY_QUERY = `
SELECT 
    t.table_name AS TableName,
    kcu.column_name AS ColumnName,
    c.data_type AS DataType,
    c.character_maximum_length AS MaxLength,
    c.is_nullable AS IsNullable,
    CASE WHEN c.column_default LIKE 'nextval%' THEN true ELSE false END AS IsIdentity
FROM information_schema.tables t
INNER JOIN information_schema.table_constraints tc 
    ON t.table_schema = tc.table_schema 
    AND t.table_name = tc.table_name
INNER JOIN information_schema.key_column_usage kcu 
    ON tc.constraint_name = kcu.constraint_name
    AND tc.table_schema = kcu.table_schema
INNER JOIN information_schema.columns c 
    ON kcu.table_schema = c.table_schema
    AND kcu.table_name = c.table_name
    AND kcu.column_name = c.column_name
WHERE tc.constraint_type = 'PRIMARY KEY' 
    AND t.table_schema = 'public'
    AND t.table_name = $1
ORDER BY kcu.ordinal_position
`;

// Function to get Primary Keys from Source
async function getPrimaryKeysFromSource(pool, tableName) {
    try {
        const result = await pool.query(PRIMARY_KEY_QUERY, [tableName]);
        return result.rows;
    } catch (error) {
        console.error("❌ Source Primary Key sorgusu çalıştırılırken hata:", error.message);
        throw error;
    }
}

// Function to get all tables with Primary Keys from Source
async function getAllTablesWithPrimaryKeys(pool) {
    const ALL_PRIMARY_KEYS_QUERY = `
SELECT 
    t.table_name AS TableName,
    kcu.column_name AS ColumnName,
    c.data_type AS DataType,
    c.character_maximum_length AS MaxLength,
    c.is_nullable AS IsNullable,
    CASE WHEN c.column_default LIKE 'nextval%' THEN true ELSE false END AS IsIdentity
FROM information_schema.tables t
INNER JOIN information_schema.table_constraints tc 
    ON t.table_schema = tc.table_schema 
    AND t.table_name = tc.table_name
INNER JOIN information_schema.key_column_usage kcu 
    ON tc.constraint_name = kcu.constraint_name
    AND tc.table_schema = kcu.table_schema
INNER JOIN information_schema.columns c 
    ON kcu.table_schema = c.table_schema
    AND kcu.table_name = c.table_name
    AND kcu.column_name = c.column_name
WHERE tc.constraint_type = 'PRIMARY KEY' 
    AND t.table_schema = 'public'
ORDER BY t.table_name, kcu.ordinal_position
    `;

    try {
        const result = await pool.query(ALL_PRIMARY_KEYS_QUERY);
        return result.rows;
    } catch (error) {
        console.error("❌ Tüm Primary Key'ler alınırken hata:", error.message);
        throw error;
    }
}

// Function to group Primary Keys by table
function groupPrimaryKeysByTable(primaryKeys) {
    const grouped = {};
    primaryKeys.forEach(pk => {
        if (!grouped[pk.tablename]) {
            grouped[pk.tablename] = [];
        }
        grouped[pk.tablename].push(pk);
    });
    return grouped;
}

// Function to check if Destination table exists
async function checkDestTableExists(pool, tableName) {
    try {
        const result = await pool.query(
            `SELECT COUNT(*) as count FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
            [tableName.toLowerCase()]
        );
        return parseInt(result.rows[0].count) > 0;
    } catch (error) {
        console.error("❌ Destination tablo varlık kontrolü hatası:", error.message);
        return false;
    }
}

// Function to add Primary Key to Destination table
async function addPrimaryKeyToDest(pool, tableName, primaryKeys) {
    const result = {
        tableName: tableName,
        success: false,
        reason: '',
        pkColumns: primaryKeys.map(pk => pk.columnname),
        pkCount: primaryKeys.length,
        startTime: Date.now(),
        endTime: null,
        duration: 0,
        alterQuery: ''
    };

    try {
        console.log(`\n🔍 ${tableName} tablosu kontrol ediliyor...`);

        const tableExists = await checkDestTableExists(pool, tableName);

        if (!tableExists) {
            result.reason = 'Tablo Destination\'de bulunamadı';
            result.endTime = Date.now();
            result.duration = result.endTime - result.startTime;
            console.log(`❌ ${tableName}: ${result.reason}`);
            return result;
        }

        console.log(`✅ ${tableName} tablosu Destination'de mevcut`);

        // Check if Primary Key already exists
        console.log(`🔍 ${tableName} tablosunda Primary Key kontrolü yapılıyor...`);
        const pkCheck = await pool.query(`
            SELECT COUNT(*) as count 
            FROM information_schema.table_constraints 
            WHERE table_schema = 'public' 
            AND table_name = $1 
            AND constraint_type = 'PRIMARY KEY'
        `, [tableName.toLowerCase()]);

        if (parseInt(pkCheck.rows[0].count) > 0) {
            result.reason = 'Primary Key zaten mevcut';
            result.endTime = Date.now();
            result.duration = result.endTime - result.startTime;
            console.log(`⚠️ ${tableName}: ${result.reason}`);
            return result;
        }

        console.log(`✅ ${tableName} tablosunda Primary Key bulunamadı, eklenebilir`);

        // Build Primary Key columns
        const pkColumns = primaryKeys.map(pk => `"${pk.columnname}"`).join(', ');

        // Build ALTER TABLE statement
        result.alterQuery = `ALTER TABLE "${tableName.toLowerCase()}" ADD PRIMARY KEY (${pkColumns})`;

        console.log(`🔧 ${tableName} için ALTER TABLE komutu hazırlandı:`);
        console.log(`   ${result.alterQuery}`);

        console.log(`⚡ ${tableName} tablosuna Primary Key ekleniyor...`);
        const queryStartTime = Date.now();

        await pool.query(result.alterQuery);

        const queryEndTime = Date.now();
        const queryDuration = queryEndTime - queryStartTime;

        result.success = true;
        result.reason = 'Primary Key başarıyla eklendi';
        result.endTime = Date.now();
        result.duration = result.endTime - result.startTime;

        console.log(`✅ ${tableName}: Primary Key başarıyla eklendi!`);
        console.log(`   ⏱️ Toplam süre: ${result.duration}ms (Query: ${queryDuration}ms)`);
        console.log(`   📋 Eklenen kolonlar: ${result.pkColumns.join(', ')}`);

        return result;

    } catch (error) {
        result.reason = `Hata: ${error.message}`;
        result.endTime = Date.now();
        result.duration = result.endTime - result.startTime;

        console.log(`❌ ${tableName}: ${result.reason}`);
        console.log(`   ⏱️ Süre: ${result.duration}ms`);

        return result;
    }
}

// Main function
(async () => {
    console.log("🔄 Veritabanı bağlantıları kuruluyor...");

    try {
        // Initialize Source connection
        const sourceInit = await database.initializeDatabases();
        if (!sourceInit.source) {
            console.log("❌ Source bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        // Initialize Destination connection
        const destInit = await database.initializeDestinationDatabase();
        if (!destInit.destination) {
            console.log("❌ Destination bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ Veritabanı bağlantıları başarılı!");
        console.log("=".repeat(80));

        // Get connections
        const sourcePool = database.getSourceConnection();
        const destPool = database.getDestConnection();

        if (processAllTables) {
            // Process all tables
            console.log(`\n🎯 Tüm tabloların Primary Key'leri ekleniyor...`);
            console.log("=".repeat(80));

            // Get all Primary Keys from Source
            console.log(`🔍 Source'dan tüm Primary Key bilgileri alınıyor...`);
            const allPrimaryKeys = await getAllTablesWithPrimaryKeys(sourcePool);
            const groupedPKs = groupPrimaryKeysByTable(allPrimaryKeys);

            if (Object.keys(groupedPKs).length === 0) {
                console.log(`❌ Source'da Primary Key'li tablo bulunamadı!`);
                await database.closeAllConnections();
                process.exit(1);
            }

            console.log(`📋 ${Object.keys(groupedPKs).length} tablo Primary Key ile bulundu`);

            const results = [];
            const tableNames = Object.keys(groupedPKs);

            // Process each table
            for (let i = 0; i < tableNames.length; i++) {
                const tableName = tableNames[i];
                const primaryKeys = groupedPKs[tableName];

                console.log(`\n[${i + 1}/${tableNames.length}] 🔧 ${tableName} işleniyor...`);
                const result = await addPrimaryKeyToDest(destPool, tableName, primaryKeys);
                results.push(result);
            }

            // Display bulk processing summary
            console.log("\n📊 TOPLU İŞLEM ÖZETİ");
            console.log("=".repeat(80));

            const successful = results.filter(r => r.success);
            const failed = results.filter(r => !r.success);
            const skipped = results.filter(r => r.reason.includes('zaten mevcut'));
            const notFound = results.filter(r => r.reason.includes('bulunamadı'));

            const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);
            const avgDuration = results.length > 0 ? totalDuration / results.length : 0;

            console.log(`📋 Toplam İşlenen Tablo: ${results.length}`);
            console.log(`✅ Başarılı: ${successful.length}`);
            console.log(`❌ Başarısız: ${failed.length}`);
            console.log(`⚠️ Zaten Mevcut: ${skipped.length}`);
            console.log(`🔍 Bulunamadı: ${notFound.length}`);
            console.log(`📈 Başarı Oranı: ${((successful.length / results.length) * 100).toFixed(1)}%`);
            console.log(`⏱️ Toplam Süre: ${totalDuration}ms`);
            console.log(`⏱️ Ortalama Süre: ${avgDuration.toFixed(0)}ms`);

            if (successful.length > 0) {
                console.log(`\n✅ Başarılı Tablolar (${successful.length}):`);
                console.log("-".repeat(60));
                successful.forEach((result, index) => {
                    console.log(`   ${index + 1}. ${result.tableName}: ${result.pkColumns.join(', ')} (${result.duration}ms)`);
                });
            }

            if (failed.length > 0) {
                console.log(`\n❌ Başarısız Tablolar (${failed.length}):`);
                console.log("-".repeat(60));
                failed.forEach((result, index) => {
                    console.log(`   ${index + 1}. ${result.tableName}: ${result.reason} (${result.duration}ms)`);
                });
            }

        } else {
            // Process single table
            console.log(`\n🎯 ${specificTable} tablosunun Primary Key'i ekleniyor...`);
            console.log("=".repeat(80));

            // Get Primary Keys from Source
            console.log(`🔍 Source'dan Primary Key bilgileri alınıyor...`);
            const primaryKeys = await getPrimaryKeysFromSource(sourcePool, specificTable);

            if (primaryKeys.length === 0) {
                console.log(`❌ ${specificTable} tablosunda Primary Key bulunamadı!`);
                await database.closeAllConnections();
                process.exit(1);
            }

            // Add Primary Key to Destination
            console.log(`🔧 Destination'e Primary Key ekleniyor...`);
            const result = await addPrimaryKeyToDest(destPool, specificTable, primaryKeys);

            // Detailed Summary
            console.log("\n📊 DETAYLI ÖZET");
            console.log("=".repeat(80));
            console.log(`🔑 Tablo: ${result.tableName}`);
            console.log(`📋 Primary Key Kolonları: ${result.pkCount}`);
            console.log(`⏱️ Toplam Süre: ${result.duration}ms`);
            console.log(`🎯 Durum: ${result.success ? '✅ BAŞARILI' : '❌ BAŞARISIZ'}`);
            console.log(`💬 Açıklama: ${result.reason}`);

            if (result.pkColumns.length > 0) {
                console.log(`\n📋 Primary Key Kolonları:`);
                primaryKeys.forEach((pk, index) => {
                    const icon = pk.isidentity ? "🔢" : "📋";
                    const nullable = pk.isnullable === 'YES' ? " (⚠️ Nullable!)" : "";
                    console.log(`   ${index + 1}. ${icon} ${pk.columnname} (${pk.datatype})${nullable}`);
                });
            }

            if (result.alterQuery) {
                console.log(`\n🔧 Çalıştırılan Komut:`);
                console.log(`   ${result.alterQuery}`);
            }

            // Final result
            if (result.success) {
                console.log(`\n🎉 ${specificTable} tablosuna Primary Key başarıyla eklendi!`);
            } else {
                console.log(`\n❌ ${specificTable} tablosuna Primary Key eklenemedi!`);
                console.log(`💡 Çözüm önerileri:`);
                if (result.reason.includes('bulunamadı')) {
                    console.log(`   - Tabloyu önce aktardığınızdan emin olun: npm run transferdataandtables ${specificTable}`);
                } else if (result.reason.includes('zaten mevcut')) {
                    console.log(`   - Tabloda zaten Primary Key mevcut`);
                } else {
                    console.log(`   - Hata mesajını kontrol edin ve gerekli düzeltmeleri yapın`);
                }
            }
        }

        console.log("\n" + "=".repeat(80));

        if (processAllTables) {
            console.log(`\n💡 Belirli tablo için:`);
            console.log(`   npm run addpk <tablo_adi>`);
            console.log(`   Örnek: npm run addpk products`);
        } else {
            console.log(`\n💡 Tüm tablolar için:`);
            console.log(`   npm run addpk`);
        }

    } catch (error) {
        console.error("❌ Primary Key ekleme sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections
    await database.closeAllConnections();
    process.exit(0);

})().catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});

