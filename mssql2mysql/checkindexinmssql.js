const database = require("./database");

// Get optional table name from command line arguments
const specificTable = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to get indexes for a specific table
async function getTableIndexes(tableName, connection) {
    try {
        const query = `
            SELECT 
                t.name AS TableName,
                c.name AS ColumnName,
                ty.name AS DataType,
                c.max_length AS MaxLength,
                c.is_nullable AS IsNullable,
                c.is_identity AS IsIdentity,
                CASE WHEN pk.column_id IS NOT NULL THEN 'YES' ELSE 'NO' END AS IsPrimaryKey,
                CASE WHEN fk.column_id IS NOT NULL THEN 'YES' ELSE 'NO' END AS IsForeignKey,
                ix.name AS IndexName,
                ix.type_desc AS IndexType,
                ix.is_unique AS IsUnique,
                tr.name AS TriggerName,
                tr.is_disabled AS TriggerDisabled
            FROM
                sys.tables t
            INNER JOIN
                sys.columns c ON t.object_id = c.object_id
            INNER JOIN
                sys.types ty ON c.user_type_id = ty.user_type_id
            -- Primary Key
            LEFT JOIN
                (SELECT ic.object_id, ic.column_id
            FROM sys.indexes i
                 INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
                 WHERE i.is_primary_key = 1) pk
                ON c.object_id = pk.object_id AND c.column_id = pk.column_id
            -- Foreign Key
            LEFT JOIN
                (SELECT fkc.parent_object_id AS object_id, fkc.parent_column_id AS column_id
                 FROM sys.foreign_key_columns fkc) fk
                ON c.object_id = fk.object_id AND c.column_id = fk.column_id
            -- Indexler
            LEFT JOIN
                sys.index_columns icx ON t.object_id = icx.object_id AND c.column_id = icx.column_id
            LEFT JOIN
                sys.indexes ix ON icx.object_id = ix.object_id AND icx.index_id = ix.index_id
            -- Triggerler
            LEFT JOIN
                sys.triggers tr ON t.object_id = tr.parent_id
            WHERE t.name = @tableName 
            ORDER BY
                t.name, c.column_id, ix.name
        `;

        const result = await connection.request()
            .input('tableName', tableName)
            .query(query);

        return result.recordset;
    } catch (error) {
        console.log(`   ⚠️ ${tableName} tablosu indexleri alınırken hata: ${error.message}`);
        return [];
    }
}

// Function to get all tables with their index counts
async function getAllTablesIndexInfo(connection) {
    try {
        const query = `
            SELECT 
                t.name AS TableName,
                c.name AS ColumnName,
                ty.name AS DataType,
                c.max_length AS MaxLength,
                c.is_nullable AS IsNullable,
                c.is_identity AS IsIdentity,
                CASE WHEN pk.column_id IS NOT NULL THEN 'YES' ELSE 'NO' END AS IsPrimaryKey,
                CASE WHEN fk.column_id IS NOT NULL THEN 'YES' ELSE 'NO' END AS IsForeignKey,
                ix.name AS IndexName,
                ix.type_desc AS IndexType,
                ix.is_unique AS IsUnique,
                tr.name AS TriggerName,
                tr.is_disabled AS TriggerDisabled
            FROM
                sys.tables t
            INNER JOIN
                sys.columns c ON t.object_id = c.object_id
            INNER JOIN
                sys.types ty ON c.user_type_id = ty.user_type_id
            -- Primary Key
            LEFT JOIN
                (SELECT ic.object_id, ic.column_id
                 FROM sys.indexes i
                 INNER JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
                 WHERE i.is_primary_key = 1) pk
                ON c.object_id = pk.object_id AND c.column_id = pk.column_id
            -- Foreign Key
            LEFT JOIN
                (SELECT fkc.parent_object_id AS object_id, fkc.parent_column_id AS column_id
                 FROM sys.foreign_key_columns fkc) fk
                ON c.object_id = fk.object_id AND c.column_id = fk.column_id
            -- Indexler
            LEFT JOIN
                sys.index_columns icx ON t.object_id = icx.object_id AND c.column_id = icx.column_id
            LEFT JOIN
                sys.indexes ix ON icx.object_id = ix.object_id AND icx.index_id = ix.index_id
            -- Triggerler
            LEFT JOIN
                sys.triggers tr ON t.object_id = tr.parent_id
            ORDER BY
                t.name, c.column_id, ix.name
        `;

        const result = await connection.request().query(query);
        return result.recordset;
    } catch (error) {
        console.error("❌ Tablo index bilgileri alınırken hata:", error.message);
        throw error;
    }
}

// Function to display simplified index information
function displayIndexDetails(data) {
    if (data.length === 0) {
        console.log("   📋 Bu tabloda veri bulunamadı");
        return;
    }

    // Group data by table and indexes
    const tableInfo = {};

    data.forEach(row => {
        const tableName = row.TableName;

        if (!tableInfo[tableName]) {
            tableInfo[tableName] = {
                indexes: {}
            };
        }

        // Index information
        if (row.IndexName && !tableInfo[tableName].indexes[row.IndexName]) {
            tableInfo[tableName].indexes[row.IndexName] = {
                name: row.IndexName,
                type: row.IndexType,
                isPrimaryKey: row.IsPrimaryKey,
                isUnique: row.IsUnique,
                columns: []
            };
        }

        if (row.IndexName && row.ColumnName) {
            const columnExists = tableInfo[tableName].indexes[row.IndexName].columns.some(col => col === row.ColumnName);
            if (!columnExists) {
                tableInfo[tableName].indexes[row.IndexName].columns.push(row.ColumnName);
            }
        }
    });

    // Display simplified table information
    Object.keys(tableInfo).forEach(tableName => {
        const info = tableInfo[tableName];
        const indexes = Object.values(info.indexes);

        if (indexes.length > 0) {
            console.log(`\n📋 ${tableName}:`);

            indexes.forEach(idx => {
                const pkIcon = idx.isPrimaryKey === 'YES' ? "🔑" : "";
                const typeIcon = idx.type === 'CLUSTERED' ? "📊" : "📈";
                const uniqueIcon = idx.isUnique ? "🔒" : "";
                const columnsText = idx.columns.length > 0 ? ` (${idx.columns.join(', ')})` : '';

                console.log(`   ${pkIcon}${typeIcon}${uniqueIcon} ${idx.name}${columnsText}`);
                console.log(`      📝 Tip: ${idx.type} | Unique: ${idx.isUnique ? 'YES' : 'NO'} | Primary: ${idx.isPrimaryKey}`);
            });
        }
    });
}

// Main function
(async () => {
    console.log("🔄 MSSQL bağlantısı kuruluyor...");

    try {
        // Initialize MSSQL connection
        const init = await database.initializeDatabases();
        if (!init.mssql) {
            console.log("❌ MSSQL bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ MSSQL bağlantısı başarılı!");
        console.log("=".repeat(80));

        // Get MSSQL connection
        const mssqlConnection = database.getMSSQLConnection();

        if (specificTable) {
            // Check indexes for specific table
            console.log(`\n🎯 ${specificTable} tablosu indexleri:`);
            console.log("-".repeat(50));

            const tableData = await getTableIndexes(specificTable, mssqlConnection);

            if (tableData.length > 0) {
                displayIndexDetails(tableData);
            } else {
                console.log(`   ⚠️ ${specificTable} tablosunda index bulunamadı veya tablo mevcut değil.`);
            }

        } else {
            // Check indexes for all tables
            console.log("\n🔍 Tüm tabloların indexleri:");
            console.log("-".repeat(50));

            const allTablesData = await getAllTablesIndexInfo(mssqlConnection);

            if (allTablesData.length > 0) {
                displayIndexDetails(allTablesData);
            } else {
                console.log(`   ⚠️ Hiçbir tablo bulunamadı.`);
            }

            console.log(`\n💡 Belirli tablo için:`);
            console.log(`   npm run checkindexinmssql <tablo_adi>`);
        }

        console.log("\n" + "=".repeat(80));

    } catch (error) {
        console.error("❌ Index kontrolü sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections
    await database.closeAllConnections();
    process.exit(0);

})().catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});
