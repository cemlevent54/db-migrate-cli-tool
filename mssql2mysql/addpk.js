const database = require("./database");

// Get table name from command line arguments (optional for bulk processing)
const specificTable = process.argv[2];
const processAllTables = !specificTable;

// Setup graceful shutdown
database.setupGracefulShutdown();

// Query to get Primary Keys from MSSQL
const PRIMARY_KEY_QUERY = `
SELECT 
    t.name AS TableName,
    c.name AS ColumnName,
    ty.name AS DataType,
    c.max_length AS MaxLength,
    c.is_nullable AS IsNullable,
    c.is_identity AS IsIdentity,
    i.name AS IndexName,
    i.type_desc AS IndexType
FROM sys.tables t
INNER JOIN sys.columns c ON t.object_id = c.object_id
INNER JOIN sys.types ty ON c.user_type_id = ty.user_type_id
INNER JOIN sys.indexes i ON t.object_id = i.object_id
INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id AND c.column_id = ic.column_id
WHERE i.is_primary_key = 1 AND t.name = @tableName
ORDER BY ic.key_ordinal
`;

// Function to get Primary Keys from MSSQL
async function getPrimaryKeysFromMSSQL(connection, tableName) {
    try {
        const result = await connection.request()
            .input('tableName', tableName)
            .query(PRIMARY_KEY_QUERY);

        return result.recordset;
    } catch (error) {
        console.error("❌ MSSQL Primary Key sorgusu çalıştırılırken hata:", error.message);
        throw error;
    }
}

// Function to get all tables with Primary Keys from MSSQL
async function getAllTablesWithPrimaryKeys(connection) {
    const ALL_PRIMARY_KEYS_QUERY = `
SELECT
    t.name AS TableName,
    c.name AS ColumnName,
    ty.name AS DataType,
    c.max_length AS MaxLength,
    c.is_nullable AS IsNullable,
    c.is_identity AS IsIdentity,
        i.name AS IndexName,
        i.type_desc AS IndexType
    FROM sys.tables t
    INNER JOIN sys.columns c ON t.object_id = c.object_id
    INNER JOIN sys.types ty ON c.user_type_id = ty.user_type_id
    INNER JOIN sys.indexes i ON t.object_id = i.object_id
    INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id AND c.column_id = ic.column_id
    WHERE i.is_primary_key = 1
    ORDER BY t.name, ic.key_ordinal
    `;

    try {
        const result = await connection.request().query(ALL_PRIMARY_KEYS_QUERY);
        return result.recordset;
    } catch (error) {
        console.error("❌ Tüm Primary Key'ler alınırken hata:", error.message);
        throw error;
    }
}

// Function to group Primary Keys by table
function groupPrimaryKeysByTable(primaryKeys) {
    const grouped = {};
    primaryKeys.forEach(pk => {
        if (!grouped[pk.TableName]) {
            grouped[pk.TableName] = [];
        }
        grouped[pk.TableName].push(pk);
    });
    return grouped;
}

// Function to display bulk processing summary
function displayBulkProcessingSummary(results) {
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

    if (skipped.length > 0) {
        console.log(`\n⚠️ Zaten Mevcut Primary Key'ler (${skipped.length}):`);
        console.log("-".repeat(60));
        skipped.forEach((result, index) => {
            console.log(`   ${index + 1}. ${result.tableName} (${result.duration}ms)`);
        });
    }

    if (notFound.length > 0) {
        console.log(`\n🔍 MySQL'de Bulunamayan Tablolar (${notFound.length}):`);
        console.log("-".repeat(60));
        notFound.forEach((result, index) => {
            console.log(`   ${index + 1}. ${result.tableName} (${result.duration}ms)`);
        });
    }
}

// Function to check if MySQL table exists
async function checkMySQLTableExists(connection, tableName) {
    try {
        const [rows] = await connection.execute(
            `SELECT COUNT(*) as count FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?`,
            [tableName.toLowerCase()]
        );
        return rows[0].count > 0;
    } catch (error) {
        console.error("❌ MySQL tablo varlık kontrolü hatası:", error.message);
        return false;
    }
}

// Function to convert MSSQL data type to MySQL
function convertDataTypeToMySQL(dataType, maxLength) {
    const typeMapping = {
        'bigint': 'BIGINT',
        'int': 'INT',
        'smallint': 'SMALLINT',
        'tinyint': 'TINYINT',
        'bit': 'BOOLEAN',
        'decimal': 'DECIMAL',
        'numeric': 'DECIMAL',
        'money': 'DECIMAL(19,4)',
        'smallmoney': 'DECIMAL(10,4)',
        'float': 'DOUBLE',
        'real': 'FLOAT',
        'datetime': 'DATETIME',
        'datetime2': 'DATETIME',
        'smalldatetime': 'DATETIME',
        'date': 'DATE',
        'time': 'TIME',
        'char': 'CHAR',
        'varchar': 'VARCHAR',
        'nchar': 'CHAR',
        'nvarchar': 'VARCHAR',
        'text': 'TEXT',
        'ntext': 'TEXT',
        'binary': 'BINARY',
        'varbinary': 'VARBINARY',
        'image': 'LONGBLOB',
        'uniqueidentifier': 'CHAR(36)'
    };

    let mysqlType = typeMapping[dataType.toLowerCase()] || dataType.toUpperCase();

    // Add length for appropriate types
    if (maxLength && maxLength > 0 && maxLength !== 255) {
        if (['CHAR', 'VARCHAR', 'BINARY', 'VARBINARY'].includes(mysqlType)) {
            mysqlType += `(${maxLength})`;
        }
    }

    return mysqlType;
}

// Function to add Primary Key to MySQL table
async function addPrimaryKeyToMySQL(connection, tableName, primaryKeys) {
    const result = {
        tableName: tableName,
        success: false,
        reason: '',
        pkColumns: primaryKeys.map(pk => pk.ColumnName),
        pkCount: primaryKeys.length,
        startTime: Date.now(),
        endTime: null,
        duration: 0,
        alterQuery: ''
    };

    try {
        console.log(`\n🔍 ${tableName} tablosu kontrol ediliyor...`);

        const tableExists = await checkMySQLTableExists(connection, tableName);

        if (!tableExists) {
            result.reason = 'Tablo MySQL\'de bulunamadı';
            result.endTime = Date.now();
            result.duration = result.endTime - result.startTime;
            console.log(`❌ ${tableName}: ${result.reason}`);
            return result;
        }

        console.log(`✅ ${tableName} tablosu MySQL'de mevcut`);

        // Check if Primary Key already exists
        console.log(`🔍 ${tableName} tablosunda Primary Key kontrolü yapılıyor...`);
        const [pkCheck] = await connection.execute(`
            SELECT COUNT(*) as count 
            FROM information_schema.table_constraints 
            WHERE table_schema = DATABASE() 
            AND table_name = ? 
            AND constraint_type = 'PRIMARY KEY'
        `, [tableName.toLowerCase()]);

        if (pkCheck[0].count > 0) {
            result.reason = 'Primary Key zaten mevcut';
            result.endTime = Date.now();
            result.duration = result.endTime - result.startTime;
            console.log(`⚠️ ${tableName}: ${result.reason}`);
            return result;
        }

        console.log(`✅ ${tableName} tablosunda Primary Key bulunamadı, eklenebilir`);

        // Build Primary Key columns
        const pkColumns = primaryKeys.map(pk => `\`${pk.ColumnName}\``).join(', ');

        // Build ALTER TABLE statement
        result.alterQuery = `ALTER TABLE \`${tableName.toLowerCase()}\` ADD PRIMARY KEY (${pkColumns})`;

        console.log(`🔧 ${tableName} için ALTER TABLE komutu hazırlandı:`);
        console.log(`   ${result.alterQuery}`);

        console.log(`⚡ ${tableName} tablosuna Primary Key ekleniyor...`);
        const queryStartTime = Date.now();

        await connection.execute(result.alterQuery);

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

// Function to display Primary Key information
function displayPrimaryKeyInfo(primaryKeys) {
    console.log("\n🔑 Primary Key Bilgileri");
    console.log("=".repeat(80));

    primaryKeys.forEach((pk, index) => {
        const identityIcon = pk.IsIdentity ? "🔢" : "📋";
        const nullableIcon = pk.IsNullable ? "❌" : "✅";
        const indexIcon = pk.IndexType === 'CLUSTERED' ? "📊" : "📈";

        console.log(`   ${identityIcon}${nullableIcon}${indexIcon} ${pk.ColumnName} (${pk.DataType})`);

        if (pk.MaxLength && pk.MaxLength > 0 && pk.MaxLength !== 255) {
            console.log(`      └─ Uzunluk: ${pk.MaxLength}`);
        }

        if (pk.IsIdentity) {
            console.log(`      └─ Identity: Evet`);
        }

        if (pk.IsNullable) {
            console.log(`      └─ Nullable: Evet (⚠️ Uyarı: PK null olabilir!)`);
        }

        console.log(`      └─ Index: ${pk.IndexName} (${pk.IndexType})`);
        console.log("");
    });
}

// Main function
(async () => {
    console.log("🔄 Veritabanı bağlantıları kuruluyor...");

    try {
        // Initialize MSSQL connection
        const mssqlInit = await database.initializeDatabases();
        if (!mssqlInit.mssql) {
            console.log("❌ MSSQL bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        // Initialize destination MySQL connection
        const mysqlInit = await database.initializeDestinationDatabase();
        if (!mysqlInit.destination) {
            console.log("❌ Destination MySQL bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ Veritabanı bağlantıları başarılı!");
        console.log("=".repeat(80));

        // Get connections
        const mssqlConnection = database.getMSSQLConnection();
        const mysqlConnection = database.getDestMySQLConnection();

        if (processAllTables) {
            // Process all tables
            console.log(`\n🎯 Tüm tabloların Primary Key'leri ekleniyor...`);
            console.log("=".repeat(80));

            // Get all Primary Keys from MSSQL
            console.log(`🔍 MSSQL'den tüm Primary Key bilgileri alınıyor...`);
            const allPrimaryKeys = await getAllTablesWithPrimaryKeys(mssqlConnection);
            const groupedPKs = groupPrimaryKeysByTable(allPrimaryKeys);

            if (Object.keys(groupedPKs).length === 0) {
                console.log(`❌ MSSQL'de Primary Key'li tablo bulunamadı!`);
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
                const result = await addPrimaryKeyToMySQL(mysqlConnection, tableName, primaryKeys);
                results.push(result);
            }

            // Display bulk processing summary
            displayBulkProcessingSummary(results);

        } else {
            // Process single table
            console.log(`\n🎯 ${specificTable} tablosunun Primary Key'i ekleniyor...`);
            console.log("=".repeat(80));

            // Get Primary Keys from MSSQL
            console.log(`🔍 MSSQL'den Primary Key bilgileri alınıyor...`);
            const primaryKeys = await getPrimaryKeysFromMSSQL(mssqlConnection, specificTable);

            if (primaryKeys.length === 0) {
                console.log(`❌ ${specificTable} tablosunda Primary Key bulunamadı!`);
                await database.closeAllConnections();
                process.exit(1);
            }

            // Display Primary Key information
            displayPrimaryKeyInfo(primaryKeys);

            // Add Primary Key to MySQL
            console.log(`🔧 MySQL'e Primary Key ekleniyor...`);
            const result = await addPrimaryKeyToMySQL(mysqlConnection, specificTable, primaryKeys);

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
                    const icon = pk.IsIdentity ? "🔢" : "📋";
                    const nullable = pk.IsNullable ? " (⚠️ Nullable!)" : "";
                    console.log(`   ${index + 1}. ${icon} ${pk.ColumnName} (${pk.DataType})${nullable}`);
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
                    console.log(`   - Tabloda zaten Primary Key mevcut, kontrol edin: npm run checkpkandfk ${specificTable}`);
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
