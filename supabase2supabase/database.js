// database.js
const { Pool } = require('pg');
require("dotenv").config();

// Source Supabase PostgreSQL Configuration
const sourceConfig = {
    connectionString: process.env.SOURCE_DATABASE_URL,
    ssl: process.env.SOURCE_SSL === 'true' ? { rejectUnauthorized: false } : false
};

// Destination Supabase PostgreSQL Configuration
const destConfig = {
    connectionString: process.env.DESTINATION_DATABASE_URL,
    ssl: process.env.DEST_SSL === 'true' ? { rejectUnauthorized: false } : false
};

// Database connection variables
let sourcePool;
let destPool;

// Source PostgreSQL Connection Function
async function connectSource() {
    try {
        sourcePool = new Pool(sourceConfig);
        // Test connection
        const client = await sourcePool.connect();
        await client.query('SELECT NOW()');
        client.release();
        console.log("✅ Source Supabase veritabanına başarıyla bağlanıldı");
        return true;
    } catch (error) {
        console.error("❌ Source Supabase bağlantı hatası:", error.message);
        return false;
    }
}

// Destination PostgreSQL Connection Function
async function connectDestination() {
    try {
        destPool = new Pool(destConfig);
        // Test connection
        const client = await destPool.connect();
        await client.query('SELECT NOW()');
        client.release();
        console.log("✅ Destination Supabase veritabanına başarıyla bağlanıldı");
        return true;
    } catch (error) {
        console.error("❌ Destination Supabase bağlantı hatası:", error.message);
        return false;
    }
}

// Initialize all database connections
async function initializeDatabases() {
    console.log("🔄 Veritabanı bağlantıları kuruluyor...");

    const sourceConnected = await connectSource();
    const destConnected = await connectDestination();

    if (sourceConnected && destConnected) {
        console.log("🎉 Tüm veritabanı bağlantıları başarılı!");
        return { source: true, destination: true };
    } else {
        console.log("⚠️  Bazı veritabanı bağlantıları başarısız!");
        return { source: sourceConnected, destination: destConnected };
    }
}

// Initialize databases for transfer (Source + Destination)
async function initializeTransferDatabases() {
    console.log("🔄 Transfer veritabanı bağlantıları kuruluyor...");

    const sourceConnected = await connectSource();
    const destConnected = await connectDestination();

    if (sourceConnected && destConnected) {
        console.log("🎉 Transfer veritabanı bağlantıları başarılı!");
        return { source: true, destination: true };
    } else {
        console.log("⚠️  Bazı transfer veritabanı bağlantıları başarısız!");
        return { source: sourceConnected, destination: destConnected };
    }
}

// Initialize only Destination connection
async function initializeDestinationDatabase() {
    console.log("🔄 Destination veritabanı bağlantısı kuruluyor...");

    const destConnected = await connectDestination();

    if (destConnected) {
        console.log("🎉 Destination veritabanı bağlantısı başarılı!");
        return { destination: true };
    } else {
        console.log("⚠️  Destination veritabanı bağlantısı başarısız!");
        return { destination: false };
    }
}

// Get Source connection
function getSourceConnection() {
    return sourcePool;
}

// Get Destination connection
function getDestConnection() {
    return destPool;
}

// Check if Source is connected
function isSourceConnected() {
    return sourcePool !== null && sourcePool !== undefined;
}

// Check if Destination is connected
function isDestConnected() {
    return destPool !== null && destPool !== undefined;
}

// Get connection status
function getConnectionStatus() {
    return {
        source: isSourceConnected() ? "Bağlı" : "Bağlantı yok",
        destination: isDestConnected() ? "Bağlı" : "Bağlantı yok"
    };
}

// Get table count from Source database
async function getSourceTableCount() {
    if (!isSourceConnected()) {
        throw new Error("Source bağlantısı yok");
    }

    try {
        const result = await sourcePool.query(`
            SELECT COUNT(*) as table_count 
            FROM information_schema.tables 
            WHERE table_schema = 'public' 
            AND table_type = 'BASE TABLE'
        `);

        return parseInt(result.rows[0].table_count);
    } catch (error) {
        console.error("❌ Source tablo sayısı alınırken hata:", error.message);
        throw error;
    }
}

// Get table count from Destination database
async function getDestTableCount() {
    if (!isDestConnected()) {
        throw new Error("Destination bağlantısı yok");
    }

    try {
        const result = await destPool.query(`
            SELECT COUNT(*) as table_count 
            FROM information_schema.tables 
            WHERE table_schema = 'public' 
            AND table_type = 'BASE TABLE'
        `);

        return parseInt(result.rows[0].table_count);
    } catch (error) {
        console.error("❌ Destination tablo sayısı alınırken hata:", error.message);
        throw error;
    }
}

// Get all table names from Source database
async function getSourceTableNames() {
    if (!isSourceConnected()) {
        throw new Error("Source bağlantısı yok");
    }

    try {
        const result = await sourcePool.query(`
            SELECT table_name 
            FROM information_schema.tables 
            WHERE table_schema = 'public' 
            AND table_type = 'BASE TABLE'
            ORDER BY table_name
        `);

        return result.rows.map(row => row.table_name);
    } catch (error) {
        console.error("❌ Source tablo isimleri alınırken hata:", error.message);
        throw error;
    }
}

// Get all table names from Destination database
async function getDestTableNames() {
    if (!isDestConnected()) {
        throw new Error("Destination bağlantısı yok");
    }

    try {
        const result = await destPool.query(`
            SELECT table_name 
            FROM information_schema.tables 
            WHERE table_schema = 'public' 
            AND table_type = 'BASE TABLE'
            ORDER BY table_name
        `);

        return result.rows.map(row => row.table_name);
    } catch (error) {
        console.error("❌ Destination tablo isimleri alınırken hata:", error.message);
        throw error;
    }
}

// Get comprehensive database information
async function getDatabaseInfo() {
    const info = {
        source: {
            connected: isSourceConnected(),
            tableCount: 0,
            tables: []
        },
        destination: {
            connected: isDestConnected(),
            tableCount: 0,
            tables: []
        }
    };

    // Get Source info
    if (isSourceConnected()) {
        try {
            info.source.tableCount = await getSourceTableCount();
            info.source.tables = await getSourceTableNames();
        } catch (error) {
            info.source.error = error.message;
        }
    }

    // Get Destination info
    if (isDestConnected()) {
        try {
            info.destination.tableCount = await getDestTableCount();
            info.destination.tables = await getDestTableNames();
        } catch (error) {
            info.destination.error = error.message;
        }
    }

    return info;
}

// Compare table names between Source and Destination databases
async function compareTableNames() {
    const comparison = {
        sourceOnly: [],
        destOnly: [],
        common: [],
        differences: {
            caseSensitive: [],
            totalSource: 0,
            totalDest: 0,
            commonCount: 0
        }
    };

    try {
        // Get table names from both databases
        const sourceTables = await getSourceTableNames();
        const destTables = await getDestTableNames();

        comparison.differences.totalSource = sourceTables.length;
        comparison.differences.totalDest = destTables.length;

        // Find tables only in Source
        sourceTables.forEach(table => {
            if (!destTables.includes(table)) {
                comparison.sourceOnly.push(table);
            }
        });

        // Find tables only in Destination
        destTables.forEach(table => {
            if (!sourceTables.includes(table)) {
                comparison.destOnly.push(table);
            }
        });

        // Find common tables
        sourceTables.forEach(sourceTable => {
            if (destTables.includes(sourceTable)) {
                comparison.common.push(sourceTable);
            }
        });

        comparison.differences.commonCount = comparison.common.length;

        return comparison;

    } catch (error) {
        console.error("❌ Tablo karşılaştırması yapılırken hata:", error.message);
        throw error;
    }
}

// Get table structure from Source
async function getSourceTableStructure(tableName) {
    if (!isSourceConnected()) {
        throw new Error("Source bağlantısı yok");
    }

    try {
        const result = await sourcePool.query(`
            SELECT 
                column_name,
                data_type,
                character_maximum_length,
                is_nullable,
                column_default,
                numeric_precision,
                numeric_scale
            FROM information_schema.columns 
            WHERE table_schema = 'public' 
            AND table_name = $1
            ORDER BY ordinal_position
        `, [tableName]);

        return result.rows.map(row => ({
            COLUMN_NAME: row.column_name,
            DATA_TYPE: row.data_type,
            CHARACTER_MAXIMUM_LENGTH: row.character_maximum_length,
            IS_NULLABLE: row.is_nullable,
            COLUMN_DEFAULT: row.column_default,
            NUMERIC_PRECISION: row.numeric_precision,
            NUMERIC_SCALE: row.numeric_scale
        }));
    } catch (error) {
        console.error(`❌ Source tablo yapısı alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Get table structure from Destination
async function getDestTableStructure(tableName) {
    if (!isDestConnected()) {
        throw new Error("Destination bağlantısı yok");
    }

    try {
        const result = await destPool.query(`
            SELECT 
                column_name,
                data_type,
                character_maximum_length,
                is_nullable,
                column_default,
                numeric_precision,
                numeric_scale
            FROM information_schema.columns 
            WHERE table_schema = 'public' 
            AND table_name = $1
            ORDER BY ordinal_position
        `, [tableName]);

        return result.rows.map(row => ({
            COLUMN_NAME: row.column_name,
            DATA_TYPE: row.data_type,
            CHARACTER_MAXIMUM_LENGTH: row.character_maximum_length,
            IS_NULLABLE: row.is_nullable,
            COLUMN_DEFAULT: row.column_default,
            NUMERIC_PRECISION: row.numeric_precision,
            NUMERIC_SCALE: row.numeric_scale
        }));
    } catch (error) {
        console.error(`❌ Destination tablo yapısı alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Get data from Source table
async function getSourceTableData(tableName) {
    if (!isSourceConnected()) {
        throw new Error("Source bağlantısı yok");
    }

    try {
        const result = await sourcePool.query(`SELECT * FROM "${tableName}"`);
        return result.rows;
    } catch (error) {
        console.error(`❌ Source veri alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Get data from Destination table
async function getDestTableData(tableName) {
    if (!isDestConnected()) {
        throw new Error("Destination bağlantısı yok");
    }

    try {
        const result = await destPool.query(`SELECT * FROM "${tableName}"`);
        return result.rows;
    } catch (error) {
        console.error(`❌ Destination veri alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Insert data into Destination table
async function insertDestTableData(tableName, data, structure, disableForeignKeys = false) {
    if (!isDestConnected()) {
        throw new Error("Destination bağlantısı yok");
    }

    if (!data || data.length === 0) {
        return { inserted: 0, totalBytes: 0, errors: 0 };
    }

    const client = await destPool.connect();
    try {
        // Disable foreign key checks if requested
        if (disableForeignKeys) {
            await client.query('SET session_replication_role = replica');
        }

        // Get column names from first row
        const columns = Object.keys(data[0]);
        const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');
        const columnNames = columns.map(col => `"${col}"`).join(', ');
        const query = `INSERT INTO "${tableName}" (${columnNames}) VALUES (${placeholders})`;

        let inserted = 0;
        let errors = 0;
        const batchSize = 1000;
        let totalBytes = 0;
        let lastLogTime = Date.now();

        for (let i = 0; i < data.length; i += batchSize) {
            const batch = data.slice(i, i + batchSize);
            let batchBytes = 0;

            for (const row of batch) {
                // Truncate string values if they exceed column limits
                const processedRow = {};
                const values = [];

                columns.forEach((col, idx) => {
                    const columnInfo = structure?.find(s => s.COLUMN_NAME === col);
                    let value = row[col];

                    if (columnInfo && columnInfo.CHARACTER_MAXIMUM_LENGTH &&
                        typeof value === 'string' && value.length > columnInfo.CHARACTER_MAXIMUM_LENGTH) {
                        value = value.substring(0, columnInfo.CHARACTER_MAXIMUM_LENGTH);
                    }

                    processedRow[col] = value;
                    values.push(value);

                    // Approximate size in bytes
                    if (value === null || value === undefined) return;
                    if (Buffer.isBuffer(value)) { batchBytes += value.length; return; }
                    const t = typeof value;
                    if (t === 'string') { batchBytes += Buffer.byteLength(value, 'utf8'); }
                    else if (t === 'number') { batchBytes += 8; }
                    else if (t === 'boolean') { batchBytes += 1; }
                    else if (value instanceof Date) { batchBytes += Buffer.byteLength(value.toISOString(), 'utf8'); }
                    else { try { batchBytes += Buffer.byteLength(JSON.stringify(value), 'utf8'); } catch (_) { /* ignore */ } }
                });

                try {
                    await client.query(query, values);
                    inserted++;
                } catch (insertError) {
                    errors++;
                    // Only log first few errors to avoid spam
                    if (errors <= 5) {
                        console.error(`❌ Veri eklenirken hata (${tableName}):`, insertError.message);
                    }
                }
            }

            totalBytes += batchBytes;

            // Progress log (every batch or at the end)
            const now = Date.now();
            const deltaMs = now - lastLogTime;
            lastLogTime = now;
            const isLastBatch = i + batchSize >= data.length;
            if (isLastBatch || (i + batchSize) % 1000 === 0) {
                const errorMsg = errors > 0 ? ` (${errors} hata)` : '';
                console.log(`   📊 ${inserted}/${data.length} veri işlendi${errorMsg} (${deltaMs} ms)`);
            }
        }

        // Re-enable foreign key checks
        if (disableForeignKeys) {
            await client.query('SET session_replication_role = DEFAULT');
        }

        return { inserted, totalBytes, errors };
    } catch (error) {
        // Re-enable foreign key checks even on error
        try {
            if (disableForeignKeys) {
                await client.query('SET session_replication_role = DEFAULT');
            }
        } catch (e) {
            // Ignore error when re-enabling
        }
        console.error(`❌ Destination veri ekleme hatası (${tableName}):`, error.message);
        throw error;
    } finally {
        client.release();
    }
}

// Clear Destination table data
async function clearDestTableData(tableName) {
    if (!isDestConnected()) {
        throw new Error("Destination bağlantısı yok");
    }

    try {
        await destPool.query(`DELETE FROM "${tableName}"`);
        console.log(`✅ Destination tablo temizlendi: ${tableName}`);
    } catch (error) {
        console.error(`❌ Destination tablo temizleme hatası (${tableName}):`, error.message);
        throw error;
    }
}

// Create Destination table from structure
async function createDestTableFromStructure(tableName, structure) {
    if (!isDestConnected()) {
        throw new Error("Destination bağlantısı yok");
    }

    try {
        // Build CREATE TABLE statement
        let columns = [];

        structure.forEach(column => {
            const dataType = (column.DATA_TYPE || '').toLowerCase();
            let columnDef = `"${column.COLUMN_NAME}" ${dataType}`;

            // Add length/precision for supported types
            const lengthAllowed = ["character", "character varying", "varchar", "char"].includes(dataType);
            const precisionScaleAllowed = ["numeric", "decimal"].includes(dataType);

            if (lengthAllowed && column.CHARACTER_MAXIMUM_LENGTH && column.CHARACTER_MAXIMUM_LENGTH > 0) {
                columnDef += `(${column.CHARACTER_MAXIMUM_LENGTH})`;
            } else if (precisionScaleAllowed && column.NUMERIC_PRECISION) {
                if (column.NUMERIC_SCALE !== null && column.NUMERIC_SCALE !== undefined) {
                    columnDef += `(${column.NUMERIC_PRECISION},${column.NUMERIC_SCALE})`;
                } else {
                    columnDef += `(${column.NUMERIC_PRECISION})`;
                }
            }

            // Add NULL/NOT NULL
            if (column.IS_NULLABLE === 'NO') {
                columnDef += ' NOT NULL';
            }

            // Add default value if exists
            if (column.COLUMN_DEFAULT !== null && column.COLUMN_DEFAULT !== undefined) {
                columnDef += ` DEFAULT ${column.COLUMN_DEFAULT}`;
            }

            columns.push(columnDef);
        });

        // Find primary key columns
        const primaryKeys = structure
            .filter(col => col.COLUMN_KEY === 'PRI')
            .map(col => `"${col.COLUMN_NAME}"`);

        let createTableSQL = `CREATE TABLE "${tableName}" (\n  ${columns.join(',\n  ')}`;

        if (primaryKeys.length > 0) {
            createTableSQL += `,\n  PRIMARY KEY (${primaryKeys.join(', ')})`;
        }

        createTableSQL += '\n)';

        console.log(`🏗️  Destination tablo oluşturuluyor: ${tableName}`);
        await destPool.query(createTableSQL);

        console.log(`✅ Destination tablo başarıyla oluşturuldu: ${tableName}`);

    } catch (error) {
        console.error(`❌ Destination tablo oluşturma hatası (${tableName}):`, error.message);
        throw error;
    }
}

// Transfer data from Source to Destination (with auto table creation)
async function transferSourceToDest(sourceTableName, destinationTableName = null, clearExisting = true) {
    if (!isSourceConnected()) {
        return { success: false, error: "Source bağlantısı yok" };
    }

    if (!isDestConnected()) {
        return { success: false, error: "Destination bağlantısı yok" };
    }

    const destTable = destinationTableName || sourceTableName;
    let tableCreated = false;

    try {
        console.log(`🔄 Source → Destination transfer başlıyor: ${sourceTableName} → ${destTable}`);

        // Check if destination table exists
        const destTables = await getDestTableNames();
        const destTableExists = destTables.find(t => t.toLowerCase() === destTable.toLowerCase());

        if (!destTableExists) {
            console.log(`🏗️  Hedef tablo '${destTable}' bulunamadı, otomatik oluşturuluyor...`);

            // Get source table structure
            const sourceStructure = await getSourceTableStructure(sourceTableName);

            // Create destination table with same structure
            await createDestTableFromStructure(destTable, sourceStructure);
            tableCreated = true;
            console.log(`✅ Tablo '${destTable}' oluşturuldu`);
        }

        // Get source data
        console.log(`📊 Kaynak veriler alınıyor: ${sourceTableName}`);
        const sourceData = await getSourceTableData(sourceTableName);
        const total = sourceData.length;

        if (total === 0) {
            console.log(`⚠️  Kaynak tablo boş: ${sourceTableName}`);
            return {
                success: true,
                sourceTable: sourceTableName,
                destinationTable: destTable,
                total: 0,
                inserted: 0,
                tableCreated
            };
        }

        // Clear destination table if requested
        if (clearExisting) {
            console.log(`🗑️  Hedef tablo temizleniyor: ${destTable}`);
            await clearDestTableData(destTable);
        }

        // Get destination table structure for data validation
        const destStructure = await getDestTableStructure(destTable);

        // Check if table has foreign keys to auth schema (which we can't migrate)
        // We'll disable foreign key checks for all tables to handle this
        const disableFK = true; // Always disable FK checks to handle auth.users references

        // Insert data into destination
        console.log(`📥 Veriler hedef tabloya ekleniyor: ${destTable}`);
        const { inserted, totalBytes, errors } = await insertDestTableData(destTable, sourceData, destStructure, disableFK);

        if (errors > 0) {
            console.log(`⚠️  Transfer tamamlandı: ${inserted}/${total} veri eklendi (${errors} hata)`);
        } else {
            console.log(`✅ Transfer tamamlandı: ${inserted}/${total} veri eklendi`);
        }

        // Consider successful if at least some data was inserted
        const success = inserted > 0 || total === 0;

        return {
            success: success,
            sourceTable: sourceTableName,
            destinationTable: destTable,
            total,
            inserted,
            totalBytes,
            errors: errors || 0,
            tableCreated
        };

    } catch (error) {
        console.error(`❌ Source → Destination transfer hatası:`, error.message);
        return {
            success: false,
            error: error.message,
            sourceTable: sourceTableName,
            destinationTable: destTable,
            tableCreated
        };
    }
}

// Close all database connections
async function closeAllConnections() {
    console.log("🔄 Bağlantılar kapatılıyor...");

    const results = {
        source: false,
        destination: false
    };

    if (sourcePool) {
        try {
            await sourcePool.end();
            console.log("✅ Source bağlantısı kapatıldı");
            results.source = true;
        } catch (error) {
            console.error("❌ Source bağlantısı kapatılırken hata:", error.message);
        }
    }

    if (destPool) {
        try {
            await destPool.end();
            console.log("✅ Destination bağlantısı kapatıldı");
            results.destination = true;
        } catch (error) {
            console.error("❌ Destination bağlantısı kapatılırken hata:", error.message);
        }
    }

    return results;
}

// Graceful shutdown handler
function setupGracefulShutdown() {
    process.on('SIGINT', async () => {
        await closeAllConnections();
        process.exit(0);
    });

    process.on('SIGTERM', async () => {
        await closeAllConnections();
        process.exit(0);
    });
}

module.exports = {
    initializeDatabases,
    initializeTransferDatabases,
    initializeDestinationDatabase,
    getSourceConnection,
    getDestConnection,
    isSourceConnected,
    isDestConnected,
    getConnectionStatus,
    getSourceTableCount,
    getDestTableCount,
    getSourceTableNames,
    getDestTableNames,
    getDatabaseInfo,
    compareTableNames,
    getSourceTableStructure,
    getDestTableStructure,
    getSourceTableData,
    getDestTableData,
    insertDestTableData,
    clearDestTableData,
    createDestTableFromStructure,
    transferSourceToDest,
    closeAllConnections,
    setupGracefulShutdown
};

