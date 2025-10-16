const database = require("./database");

// Get optional table name from command line arguments
const specificTable = process.argv[2];

// Setup graceful shutdown
database.setupGracefulShutdown();

// Query for Primary Keys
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
WHERE i.is_primary_key = 1
ORDER BY t.name, ic.key_ordinal
`;

// Comprehensive query for all table details including Foreign Keys
const COMPREHENSIVE_TABLE_QUERY = `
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
    tr.is_disabled AS TriggerDisabled,
    fk_constraint.name AS ForeignKeyName,
    fk_constraint.is_disabled AS FKIsDisabled,
    fk_constraint.is_not_trusted AS FKIsNotTrusted,
    fk_constraint.delete_referential_action AS DeleteAction,
    fk_constraint.update_referential_action AS UpdateAction,
    ref_table.name AS ReferencedTable,
    ref_column.name AS ReferencedColumn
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
-- Foreign Key Details
LEFT JOIN
    sys.foreign_key_columns fkc_detailed ON c.object_id = fkc_detailed.parent_object_id AND c.column_id = fkc_detailed.parent_column_id
LEFT JOIN
    sys.foreign_keys fk_constraint ON fkc_detailed.constraint_object_id = fk_constraint.object_id
LEFT JOIN
    sys.tables ref_table ON fkc_detailed.referenced_object_id = ref_table.object_id
LEFT JOIN
    sys.columns ref_column ON fkc_detailed.referenced_object_id = ref_column.object_id AND fkc_detailed.referenced_column_id = ref_column.column_id
ORDER BY
    t.name, c.column_id, ix.name
`;

// Function to get Primary Keys
async function getPrimaryKeys(connection, tableName = null) {
    try {
        let query = PRIMARY_KEY_QUERY;

        if (tableName) {
            query = query.replace('ORDER BY', `AND t.name = @tableName ORDER BY`);
        }

        const request = connection.request();
        if (tableName) {
            request.input('tableName', tableName);
        }

        const result = await request.query(query);
        return result.recordset;
    } catch (error) {
        console.error("❌ Primary Key sorgusu çalıştırılırken hata:", error.message);
        throw error;
    }
}

// Function to get comprehensive table data
async function getComprehensiveTableData(connection, tableName = null) {
    try {
        let query = COMPREHENSIVE_TABLE_QUERY;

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
        console.error("❌ Kapsamlı tablo sorgusu çalıştırılırken hata:", error.message);
        throw error;
    }
}

// Function to analyze Primary Keys
function analyzePrimaryKeys(pkResults) {
    const analysis = {
        tables: new Map(),
        statistics: {
            totalTables: 0,
            totalColumns: 0,
            identityColumns: 0,
            nullableColumns: 0,
            clusteredIndexes: 0,
            nonClusteredIndexes: 0
        }
    };

    pkResults.forEach(row => {
        const tableName = row.TableName;

        if (!analysis.tables.has(tableName)) {
            analysis.tables.set(tableName, {
                columns: [],
                hasIdentity: false,
                hasNullable: false,
                indexType: row.IndexType
            });
            analysis.statistics.totalTables++;
        }

        const table = analysis.tables.get(tableName);

        const columnInfo = {
            name: row.ColumnName,
            dataType: row.DataType,
            maxLength: row.MaxLength,
            isNullable: row.IsNullable,
            isIdentity: row.IsIdentity,
            indexName: row.IndexName,
            indexType: row.IndexType
        };

        table.columns.push(columnInfo);
        analysis.statistics.totalColumns++;

        if (row.IsIdentity) {
            table.hasIdentity = true;
            analysis.statistics.identityColumns++;
        }

        if (row.IsNullable) {
            table.hasNullable = true;
            analysis.statistics.nullableColumns++;
        }

        if (row.IndexType === 'CLUSTERED') {
            analysis.statistics.clusteredIndexes++;
        } else if (row.IndexType === 'NONCLUSTERED') {
            analysis.statistics.nonClusteredIndexes++;
        }
    });

    return analysis;
}

// Function to analyze Foreign Keys from comprehensive data
function analyzeForeignKeysFromComprehensiveData(comprehensiveResults) {
    const analysis = {
        relationships: new Map(), // Use Map to avoid duplicates
        tables: new Map(),
        statistics: {
            totalRelationships: 0,
            disabledKeys: 0,
            untrustedKeys: 0,
            cascadeDelete: 0,
            cascadeUpdate: 0
        }
    };

    comprehensiveResults.forEach(row => {
        // Only process rows with foreign key information
        if (row.IsForeignKey === 'YES' && row.ForeignKeyName) {
            const relationshipKey = `${row.ForeignKeyName}_${row.TableName}_${row.ColumnName}`;

            if (!analysis.relationships.has(relationshipKey)) {
                const relationship = {
                    name: row.ForeignKeyName,
                    parentTable: row.TableName,
                    parentColumn: row.ColumnName,
                    referencedTable: row.ReferencedTable,
                    referencedColumn: row.ReferencedColumn,
                    isDisabled: row.FKIsDisabled,
                    isNotTrusted: row.FKIsNotTrusted,
                    deleteAction: row.DeleteAction,
                    updateAction: row.UpdateAction
                };

                analysis.relationships.set(relationshipKey, relationship);
                analysis.statistics.totalRelationships++;

                if (row.FKIsDisabled) analysis.statistics.disabledKeys++;
                if (row.FKIsNotTrusted) analysis.statistics.untrustedKeys++;
                if (row.DeleteAction !== 0) analysis.statistics.cascadeDelete++;
                if (row.UpdateAction !== 0) analysis.statistics.cascadeUpdate++;

                // Track tables involved in foreign key relationships
                if (!analysis.tables.has(row.TableName)) {
                    analysis.tables.set(row.TableName, { outgoing: 0, incoming: 0 });
                }
                if (row.ReferencedTable && !analysis.tables.has(row.ReferencedTable)) {
                    analysis.tables.set(row.ReferencedTable, { outgoing: 0, incoming: 0 });
                }

                analysis.tables.get(row.TableName).outgoing++;
                if (row.ReferencedTable) {
                    analysis.tables.get(row.ReferencedTable).incoming++;
                }
            }
        }
    });

    // Convert Map to Array for easier processing
    analysis.relationships = Array.from(analysis.relationships.values());

    return analysis;
}

// Function to display Primary Key analysis
function displayPrimaryKeyAnalysis(pkAnalysis) {
    console.log("\n🔑 Primary Key Analizi");
    console.log("=".repeat(80));

    // Statistics
    const stats = pkAnalysis.statistics;
    console.log(`\n📊 İstatistikler:`);
    console.log(`   📋 Toplam Tablo: ${stats.totalTables}`);
    console.log(`   🔑 Toplam PK Kolon: ${stats.totalColumns}`);
    console.log(`   🔢 Identity Kolon: ${stats.identityColumns}`);
    console.log(`   ✅ Nullable PK: ${stats.nullableColumns}`);
    console.log(`   📊 Clustered Index: ${stats.clusteredIndexes}`);
    console.log(`   📈 Non-Clustered Index: ${stats.nonClusteredIndexes}`);

    // Tables without identity PK
    const tablesWithoutIdentity = Array.from(pkAnalysis.tables.entries())
        .filter(([name, table]) => !table.hasIdentity)
        .map(([name]) => name);

    if (tablesWithoutIdentity.length > 0) {
        console.log(`\n⚠️ Identity Olmayan Primary Key'ler (${tablesWithoutIdentity.length}):`);
        console.log("-".repeat(60));
        tablesWithoutIdentity.forEach(tableName => {
            const table = pkAnalysis.tables.get(tableName);
            table.columns.forEach(col => {
                console.log(`   📋 ${tableName}.${col.name} (${col.dataType})`);
            });
        });
    }

    // Tables with nullable PK
    const tablesWithNullablePK = Array.from(pkAnalysis.tables.entries())
        .filter(([name, table]) => table.hasNullable)
        .map(([name]) => name);

    if (tablesWithNullablePK.length > 0) {
        console.log(`\n❌ Nullable Primary Key'ler (${tablesWithNullablePK.length}):`);
        console.log("-".repeat(60));
        tablesWithNullablePK.forEach(tableName => {
            const table = pkAnalysis.tables.get(tableName);
            table.columns.forEach(col => {
                if (col.isNullable) {
                    console.log(`   ❌ ${tableName}.${col.name} (${col.dataType})`);
                }
            });
        });
    }

    // Detailed table information
    console.log(`\n📋 Tablo Detayları:`);
    console.log("-".repeat(60));
    Array.from(pkAnalysis.tables.entries()).forEach(([tableName, table]) => {
        const identityIcon = table.hasIdentity ? "🔢" : "📋";
        const nullableIcon = table.hasNullable ? "❌" : "✅";
        const indexIcon = table.indexType === 'CLUSTERED' ? "📊" : "📈";

        console.log(`   ${identityIcon}${nullableIcon}${indexIcon} ${tableName}:`);
        table.columns.forEach(col => {
            const colIdentityIcon = col.isIdentity ? "🔢" : "";
            const colNullableIcon = col.isNullable ? "❌" : "✅";
            console.log(`      ${colIdentityIcon}${colNullableIcon} ${col.name} (${col.dataType})`);
        });
        console.log("");
    });
}

// Function to display Foreign Key analysis
function displayForeignKeyAnalysis(fkAnalysis) {
    console.log("\n🔗 Foreign Key Analizi");
    console.log("=".repeat(80));

    // Statistics
    const stats = fkAnalysis.statistics;
    console.log(`\n📊 İstatistikler:`);
    console.log(`   🔗 Toplam İlişki: ${stats.totalRelationships}`);
    console.log(`   ❌ Devre Dışı: ${stats.disabledKeys}`);
    console.log(`   ⚠️ Güvenilmeyen: ${stats.untrustedKeys}`);
    console.log(`   🗑️ Cascade Delete: ${stats.cascadeDelete}`);
    console.log(`   🔄 Cascade Update: ${stats.cascadeUpdate}`);

    // Disabled foreign keys
    const disabledKeys = fkAnalysis.relationships.filter(rel => rel.isDisabled);
    if (disabledKeys.length > 0) {
        console.log(`\n❌ Devre Dışı Foreign Key'ler (${disabledKeys.length}):`);
        console.log("-".repeat(60));
        disabledKeys.forEach(rel => {
            console.log(`   ❌ ${rel.name}: ${rel.parentTable}.${rel.parentColumn} → ${rel.referencedTable}.${rel.referencedColumn}`);
        });
    }

    // Untrusted foreign keys
    const untrustedKeys = fkAnalysis.relationships.filter(rel => rel.isNotTrusted);
    if (untrustedKeys.length > 0) {
        console.log(`\n⚠️ Güvenilmeyen Foreign Key'ler (${untrustedKeys.length}):`);
        console.log("-".repeat(60));
        untrustedKeys.forEach(rel => {
            console.log(`   ⚠️ ${rel.name}: ${rel.parentTable}.${rel.parentColumn} → ${rel.referencedTable}.${rel.referencedColumn}`);
        });
    }

    // Tables with most foreign key relationships
    const tableStats = Array.from(fkAnalysis.tables.entries())
        .map(([name, stats]) => ({ name, ...stats, total: stats.outgoing + stats.incoming }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 10);

    if (tableStats.length > 0) {
        console.log(`\n🏆 En Çok FK İlişkisi Olan Tablolar:`);
        console.log("-".repeat(60));
        tableStats.forEach((table, idx) => {
            if (table.total > 0) {
                console.log(`   ${idx + 1}. ${table.name}: ${table.outgoing} outgoing, ${table.incoming} incoming (${table.total} total)`);
            }
        });
    }

    // Detailed relationships
    console.log(`\n🔗 İlişki Detayları:`);
    console.log("-".repeat(60));
    fkAnalysis.relationships.forEach(rel => {
        const disabledIcon = rel.isDisabled ? "❌" : "";
        const untrustedIcon = rel.isNotTrusted ? "⚠️" : "";
        const deleteIcon = rel.deleteAction !== 0 ? "🗑️" : "";
        const updateIcon = rel.updateAction !== 0 ? "🔄" : "";

        console.log(`   🔗 ${disabledIcon}${untrustedIcon}${deleteIcon}${updateIcon} ${rel.name}`);
        console.log(`      ${rel.parentTable}.${rel.parentColumn} → ${rel.referencedTable}.${rel.referencedColumn}`);

        if (rel.deleteAction !== 0 || rel.updateAction !== 0) {
            const actions = [];
            if (rel.deleteAction === 1) actions.push("CASCADE DELETE");
            if (rel.updateAction === 1) actions.push("CASCADE UPDATE");
            console.log(`      🎯 Actions: ${actions.join(", ")}`);
        }
        console.log("");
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
            // Analyze specific table
            console.log(`\n🎯 Belirli tablo PK/FK analizi: ${specificTable}`);
            console.log("=".repeat(80));

            const pkResults = await getPrimaryKeys(mssqlConnection, specificTable);
            const comprehensiveResults = await getComprehensiveTableData(mssqlConnection, specificTable);

            if (pkResults.length > 0 || comprehensiveResults.length > 0) {
                const pkAnalysis = analyzePrimaryKeys(pkResults);
                const fkAnalysis = analyzeForeignKeysFromComprehensiveData(comprehensiveResults);

                displayPrimaryKeyAnalysis(pkAnalysis);
                displayForeignKeyAnalysis(fkAnalysis);

                // Özet istatistikleri
                console.log("\n📊 ÖZET İSTATİSTİKLER");
                console.log("=".repeat(80));
                console.log(`🔑 Primary Key: ${pkAnalysis.statistics.totalTables} tablo`);
                console.log(`🔗 Foreign Key: ${fkAnalysis.statistics.totalRelationships} ilişki`);

                if (fkAnalysis.statistics.totalRelationships > 0) {
                    console.log(`   └─ ❌ Devre Dışı FK: ${fkAnalysis.statistics.disabledKeys}`);
                    console.log(`   └─ ⚠️ Güvenilmeyen FK: ${fkAnalysis.statistics.untrustedKeys}`);
                    console.log(`   └─ 🗑️ Cascade Delete: ${fkAnalysis.statistics.cascadeDelete}`);
                    console.log(`   └─ 🔄 Cascade Update: ${fkAnalysis.statistics.cascadeUpdate}`);
                }
            } else {
                console.log(`\n⚠️ ${specificTable} tablosunda PK/FK bulunamadı veya tablo mevcut değil.`);
            }

        } else {
            // Analyze all tables
            console.log("\n🔍 Tüm tabloların PK/FK analizi yapılıyor...");
            console.log("=".repeat(80));

            const pkResults = await getPrimaryKeys(mssqlConnection);
            const comprehensiveResults = await getComprehensiveTableData(mssqlConnection);

            const pkAnalysis = analyzePrimaryKeys(pkResults);
            const fkAnalysis = analyzeForeignKeysFromComprehensiveData(comprehensiveResults);

            displayPrimaryKeyAnalysis(pkAnalysis);
            displayForeignKeyAnalysis(fkAnalysis);

            // Özet istatistikleri
            console.log("\n📊 ÖZET İSTATİSTİKLER");
            console.log("=".repeat(80));
            console.log(`🔑 Toplam Primary Key: ${pkAnalysis.statistics.totalTables} tablo`);
            console.log(`🔗 Toplam Foreign Key: ${fkAnalysis.statistics.totalRelationships} ilişki`);
            console.log(`📋 Toplam Tablo: ${pkAnalysis.statistics.totalTables}`);

            if (fkAnalysis.statistics.totalRelationships > 0) {
                console.log(`   └─ ❌ Devre Dışı FK: ${fkAnalysis.statistics.disabledKeys}`);
                console.log(`   └─ ⚠️ Güvenilmeyen FK: ${fkAnalysis.statistics.untrustedKeys}`);
                console.log(`   └─ 🗑️ Cascade Delete: ${fkAnalysis.statistics.cascadeDelete}`);
                console.log(`   └─ 🔄 Cascade Update: ${fkAnalysis.statistics.cascadeUpdate}`);
            }

            console.log(`\n💡 Belirli tablo analizi için:`);
            console.log(`   npm run checkpkandfk <tablo_adi>`);
            console.log(`   Örnek: npm run checkpkandfk products`);
        }

        console.log("\n" + "=".repeat(80));

    } catch (error) {
        console.error("❌ PK/FK analizi sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections
    await database.closeAllConnections();
    process.exit(0);

})().catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});
