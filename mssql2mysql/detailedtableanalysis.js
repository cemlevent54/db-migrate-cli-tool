const database = require("./database");

// Get optional table name from command line arguments
const specificTable = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Main analysis query
const DETAILED_TABLE_ANALYSIS_QUERY = `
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

// Function to execute detailed analysis
async function executeDetailedAnalysis(connection, tableName = null) {
    try {
        let query = DETAILED_TABLE_ANALYSIS_QUERY;

        if (tableName) {
            query = query.replace('ORDER BY', `WHERE t.name = @tableName ORDER BY`);
        }

        const request = connection.request();
        if (tableName) {
            request.input('tableName', tableName);
        }

        const result = await request.query(query);
        return result.recordset;
    } catch (error) {
        console.error("❌ Detaylı analiz sorgusu çalıştırılırken hata:", error.message);
        throw error;
    }
}

// Function to group and analyze results
function analyzeResults(results) {
    const tableAnalysis = {};

    results.forEach(row => {
        const tableName = row.TableName;

        if (!tableAnalysis[tableName]) {
            tableAnalysis[tableName] = {
                columns: new Map(),
                indexes: new Set(),
                triggers: new Set(),
                primaryKeys: new Set(),
                foreignKeys: new Set(),
                statistics: {
                    totalColumns: 0,
                    nullableColumns: 0,
                    identityColumns: 0,
                    totalIndexes: 0,
                    totalTriggers: 0,
                    totalPrimaryKeys: 0,
                    totalForeignKeys: 0
                }
            };
        }

        const table = tableAnalysis[tableName];

        // Column analysis
        if (!table.columns.has(row.ColumnName)) {
            table.columns.set(row.ColumnName, {
                name: row.ColumnName,
                dataType: row.DataType,
                maxLength: row.MaxLength,
                isNullable: row.IsNullable,
                isIdentity: row.IsIdentity,
                isPrimaryKey: row.IsPrimaryKey === 'YES',
                isForeignKey: row.IsForeignKey === 'YES'
            });

            table.statistics.totalColumns++;
            if (row.IsNullable) table.statistics.nullableColumns++;
            if (row.IsIdentity) table.statistics.identityColumns++;
            if (row.IsPrimaryKey === 'YES') table.statistics.totalPrimaryKeys++;
            if (row.IsForeignKey === 'YES') table.statistics.totalForeignKeys++;
        }

        // Index analysis
        if (row.IndexName) {
            table.indexes.add(`${row.IndexName} (${row.IndexType})`);
        }

        // Trigger analysis
        if (row.TriggerName) {
            const triggerStatus = row.TriggerDisabled ? 'DISABLED' : 'ENABLED';
            table.triggers.add(`${row.TriggerName} (${triggerStatus})`);
        }
    });

    // Update statistics
    Object.keys(tableAnalysis).forEach(tableName => {
        const table = tableAnalysis[tableName];
        table.statistics.totalIndexes = table.indexes.size;
        table.statistics.totalTriggers = table.triggers.size;
    });

    return tableAnalysis;
}

// Function to display table details
function displayTableDetails(tableName, tableData) {
    console.log(`\n📊 ${tableName} Tablo Detayları`);
    console.log("=".repeat(80));

    // Statistics
    const stats = tableData.statistics;
    console.log(`\n📈 İstatistikler:`);
    console.log(`   📋 Toplam Kolon: ${stats.totalColumns}`);
    console.log(`   🔑 Primary Key: ${stats.totalPrimaryKeys}`);
    console.log(`   🔗 Foreign Key: ${stats.totalForeignKeys}`);
    console.log(`   📈 Index: ${stats.totalIndexes}`);
    console.log(`   ⚡ Trigger: ${stats.totalTriggers}`);
    console.log(`   ✅ Nullable: ${stats.nullableColumns}`);
    console.log(`   🔢 Identity: ${stats.identityColumns}`);

    // Columns
    console.log(`\n📋 Kolonlar:`);
    console.log("-".repeat(60));
    tableData.columns.forEach((column, columnName) => {
        const pkIcon = column.isPrimaryKey ? "🔑" : "";
        const fkIcon = column.isForeignKey ? "🔗" : "";
        const nullIcon = column.isNullable ? "✅" : "❌";
        const identityIcon = column.isIdentity ? "🔢" : "";

        let dataTypeInfo = column.dataType;
        if (column.maxLength && column.maxLength > 0 && column.maxLength !== 255) {
            dataTypeInfo += `(${column.maxLength})`;
        }

        console.log(`   ${pkIcon}${fkIcon}${identityIcon} ${columnName}: ${dataTypeInfo} ${nullIcon}`);
    });

    // Indexes
    if (tableData.indexes.size > 0) {
        console.log(`\n📈 Indexler:`);
        console.log("-".repeat(60));
        Array.from(tableData.indexes).forEach(index => {
            console.log(`   📊 ${index}`);
        });
    }

    // Triggers
    if (tableData.triggers.size > 0) {
        console.log(`\n⚡ Triggerler:`);
        console.log("-".repeat(60));
        Array.from(tableData.triggers).forEach(trigger => {
            console.log(`   ⚡ ${trigger}`);
        });
    }
}

// Function to display summary
function displaySummary(analysis) {
    const tableNames = Object.keys(analysis);

    console.log("\n📊 Genel Özet");
    console.log("=".repeat(80));

    // Overall statistics
    let totalColumns = 0;
    let totalIndexes = 0;
    let totalTriggers = 0;
    let totalPrimaryKeys = 0;
    let totalForeignKeys = 0;
    let tablesWithTriggers = 0;
    let tablesWithForeignKeys = 0;

    tableNames.forEach(tableName => {
        const table = analysis[tableName];
        totalColumns += table.statistics.totalColumns;
        totalIndexes += table.statistics.totalIndexes;
        totalTriggers += table.statistics.totalTriggers;
        totalPrimaryKeys += table.statistics.totalPrimaryKeys;
        totalForeignKeys += table.statistics.totalForeignKeys;

        if (table.statistics.totalTriggers > 0) tablesWithTriggers++;
        if (table.statistics.totalForeignKeys > 0) tablesWithForeignKeys++;
    });

    console.log(`\n📈 Toplam İstatistikler:`);
    console.log(`   📋 Tablo Sayısı: ${tableNames.length}`);
    console.log(`   📊 Toplam Kolon: ${totalColumns}`);
    console.log(`   🔑 Toplam Primary Key: ${totalPrimaryKeys}`);
    console.log(`   🔗 Toplam Foreign Key: ${totalForeignKeys}`);
    console.log(`   📈 Toplam Index: ${totalIndexes}`);
    console.log(`   ⚡ Toplam Trigger: ${totalTriggers}`);
    console.log(`   🎯 Ortalama Kolon/Tablo: ${(totalColumns / tableNames.length).toFixed(2)}`);
    console.log(`   📈 Ortalama Index/Tablo: ${(totalIndexes / tableNames.length).toFixed(2)}`);

    // Tables with most indexes
    const tablesWithMostIndexes = tableNames
        .map(name => ({ name, indexes: analysis[name].statistics.totalIndexes }))
        .sort((a, b) => b.indexes - a.indexes)
        .slice(0, 10);

    if (tablesWithMostIndexes.length > 0 && tablesWithMostIndexes[0].indexes > 0) {
        console.log(`\n🏆 En Çok Index'e Sahip Tablolar:`);
        console.log("-".repeat(60));
        tablesWithMostIndexes.forEach((table, idx) => {
            if (table.indexes > 0) {
                console.log(`   ${idx + 1}. ${table.name}: ${table.indexes} index`);
            }
        });
    }

    // Tables with triggers
    if (tablesWithTriggers > 0) {
        console.log(`\n⚡ Trigger'lı Tablolar (${tablesWithTriggers}):`);
        console.log("-".repeat(60));
        tableNames.forEach(tableName => {
            const triggers = analysis[tableName].statistics.totalTriggers;
            if (triggers > 0) {
                console.log(`   ⚡ ${tableName}: ${triggers} trigger`);
            }
        });
    }

    // Tables with foreign keys
    if (tablesWithForeignKeys > 0) {
        console.log(`\n🔗 Foreign Key'li Tablolar (${tablesWithForeignKeys}):`);
        console.log("-".repeat(60));
        tableNames.forEach(tableName => {
            const foreignKeys = analysis[tableName].statistics.totalForeignKeys;
            if (foreignKeys > 0) {
                console.log(`   🔗 ${tableName}: ${foreignKeys} foreign key`);
            }
        });
    }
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
            // Analyze specific table
            console.log(`\n🎯 Belirli tablo detaylı analizi: ${specificTable}`);
            console.log("=".repeat(80));

            const results = await executeDetailedAnalysis(mssqlConnection, specificTable);
            const analysis = analyzeResults(results);

            if (analysis[specificTable]) {
                displayTableDetails(specificTable, analysis[specificTable]);
            } else {
                console.log(`\n⚠️ ${specificTable} tablosu bulunamadı.`);
            }

        } else {
            // Analyze all tables
            console.log("\n🔍 Tüm tabloların detaylı analizi yapılıyor...");
            console.log("=".repeat(80));

            const results = await executeDetailedAnalysis(mssqlConnection);
            const analysis = analyzeResults(results);

            displaySummary(analysis);

            console.log(`\n💡 Belirli tablo detayları için:`);
            console.log(`   npm run detailedtableanalysis <tablo_adi>`);
            console.log(`   Örnek: npm run detailedtableanalysis products`);
        }

        console.log("\n" + "=".repeat(80));

    } catch (error) {
        console.error("❌ Detaylı analiz sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections
    await database.closeAllConnections();
    process.exit(0);

})().catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});
