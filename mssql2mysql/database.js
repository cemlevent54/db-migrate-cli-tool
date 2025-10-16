// database.js
const sql = require("mssql");
const mysql = require("mysql2/promise");
const { Client } = require("ssh2");
const fs = require("fs");
require("dotenv").config();

// MSSQL Database Configuration
const mssqlConfig = {
    server: process.env.MSSQL_SERVER,
    port: parseInt(process.env.MSSQL_PORT),
    database: process.env.MSSQL_DATABASE,
    user: process.env.MSSQL_USER,
    password: process.env.MSSQL_PASSWORD,
    options: {
        encrypt: process.env.MSSQL_ENCRYPT === "true",
        trustServerCertificate: process.env.MSSQL_TRUST_SERVER_CERTIFICATE === "true"
    }
};

// Source MySQL Database Configuration
const mysqlConfig = {
    host: process.env.MYSQL_HOST,
    port: parseInt(process.env.MYSQL_PORT),
    database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD
};

// Destination MySQL Database Configuration
const destMysqlConfig = {
    host: process.env.DEST_MYSQL_HOST,
    port: parseInt(process.env.DEST_MYSQL_PORT),
    database: process.env.DEST_MYSQL_DATABASE,
    user: process.env.DEST_MYSQL_USER,
    password: process.env.DEST_MYSQL_PASSWORD
};

// Database connection variables
let mssqlPool;
let mysqlConnection;
let destMysqlConnection;
let destSshClient;

// MSSQL Connection Function
async function connectMSSQL() {
    try {
        mssqlPool = await sql.connect(mssqlConfig);
        console.log("✅ MSSQL veritabanına başarıyla bağlanıldı");
        return true;
    } catch (error) {
        console.error("❌ MSSQL bağlantı hatası:", error.message);
        return false;
    }
}

// Source MySQL Connection Function
async function connectMySQL() {
    try {
        mysqlConnection = await mysql.createConnection(mysqlConfig);
        console.log("✅ Source MySQL veritabanına başarıyla bağlanıldı");
        return true;
    } catch (error) {
        console.error("❌ Source MySQL bağlantı hatası:", error.message);
        return false;
    }
}

// Destination MySQL Connection Function
async function connectDestMySQL() {
    try {
        // If SSH variables are present, create SSH tunnel and connect over stream
        const useSSH = !!process.env.SSH_HOST && (!!process.env.SSH_PASSWORD || !!process.env.SSH_PRIVATE_KEY_PATH);

        if (useSSH) {
            const sshConfig = {
                host: process.env.SSH_HOST,
                port: parseInt(process.env.SSH_PORT || '22'),
                username: process.env.SSH_USER,
                password: process.env.SSH_PASSWORD || undefined,
                privateKey: process.env.SSH_PRIVATE_KEY_PATH ? fs.readFileSync(process.env.SSH_PRIVATE_KEY_PATH) : undefined,
                passphrase: process.env.SSH_PRIVATE_KEY_PASSPHRASE || undefined,
                readyTimeout: parseInt(process.env.SSH_READY_TIMEOUT || '20000'),
                keepaliveInterval: parseInt(process.env.SSH_KEEPALIVE_INTERVAL || '10000'),
                keepaliveCountMax: parseInt(process.env.SSH_KEEPALIVE_COUNT || '3')
            };

            console.log("🔐 Destination için SSH tüneli açılıyor...");
            destSshClient = new Client();
            await new Promise((resolve, reject) => {
                destSshClient.on('ready', resolve).on('error', reject).connect(sshConfig);
            });

            const stream = await new Promise((resolve, reject) => {
                destSshClient.forwardOut('127.0.0.1', 0, destMysqlConfig.host, destMysqlConfig.port, (err, s) => err ? reject(err) : resolve(s));
            });

            destMysqlConnection = await mysql.createConnection({
                user: destMysqlConfig.user,
                password: destMysqlConfig.password,
                database: destMysqlConfig.database,
                stream
            });
            console.log("✅ Destination MySQL (SSH tüneli) bağlantısı başarılı");
            return true;
        }

        // Direct TCP connection fallback
        destMysqlConnection = await mysql.createConnection(destMysqlConfig);
        console.log("✅ Destination MySQL veritabanına başarıyla bağlanıldı");
        return true;
    } catch (error) {
        console.error("❌ Destination MySQL bağlantı hatası:", error.message);
        return false;
    }
}

// Initialize all database connections
async function initializeDatabases() {
    console.log("🔄 Veritabanı bağlantıları kuruluyor...");

    const mssqlConnected = await connectMSSQL();
    const mysqlConnected = await connectMySQL();

    if (mssqlConnected && mysqlConnected) {
        console.log("🎉 Tüm veritabanı bağlantıları başarılı!");
        return { mssql: true, mysql: true };
    } else {
        console.log("⚠️  Bazı veritabanı bağlantıları başarısız!");
        return { mssql: mssqlConnected, mysql: mysqlConnected };
    }
}

// Initialize databases for transfer (Source + Destination MySQL)
async function initializeTransferDatabases() {
    console.log("🔄 Transfer veritabanı bağlantıları kuruluyor...");

    const mysqlConnected = await connectMySQL();
    const destMysqlConnected = await connectDestMySQL();

    if (mysqlConnected && destMysqlConnected) {
        console.log("🎉 Transfer veritabanı bağlantıları başarılı!");
        return { source: true, destination: true };
    } else {
        console.log("⚠️  Bazı transfer veritabanı bağlantıları başarısız!");
        return { source: mysqlConnected, destination: destMysqlConnected };
    }
}

// Initialize only Destination MySQL connection (supports SSH tunnel)
async function initializeDestinationDatabase() {
    console.log("🔄 Destination veritabanı bağlantısı kuruluyor...");

    const destMysqlConnected = await connectDestMySQL();

    if (destMysqlConnected) {
        console.log("🎉 Destination veritabanı bağlantısı başarılı!");
        return { destination: true };
    } else {
        console.log("⚠️  Destination veritabanı bağlantısı başarısız!");
        return { destination: false };
    }
}

// Get MSSQL connection
function getMSSQLConnection() {
    return mssqlPool;
}

// Get MySQL connection
function getMySQLConnection() {
    return mysqlConnection;
}

// Get Destination MySQL connection
function getDestMySQLConnection() {
    return destMysqlConnection;
}

// Check if MSSQL is connected
function isMSSQLConnected() {
    return mssqlPool !== null && mssqlPool !== undefined;
}

// Check if MySQL is connected
function isMySQLConnected() {
    return mysqlConnection !== null && mysqlConnection !== undefined;
}

// Get connection status
function getConnectionStatus() {
    return {
        mssql: isMSSQLConnected() ? "Bağlı" : "Bağlantı yok",
        mysql: isMySQLConnected() ? "Bağlı" : "Bağlantı yok"
    };
}

// Get table count from MSSQL database
async function getMSSQLTableCount() {
    if (!isMSSQLConnected()) {
        throw new Error("MSSQL bağlantısı yok");
    }

    try {
        const result = await mssqlPool.request().query(`
            SELECT COUNT(*) as table_count 
            FROM INFORMATION_SCHEMA.TABLES 
            WHERE TABLE_TYPE = 'BASE TABLE'
        `);

        return result.recordset[0].table_count;
    } catch (error) {
        console.error("❌ MSSQL tablo sayısı alınırken hata:", error.message);
        throw error;
    }
}

// Get table count from MySQL database
async function getMySQLTableCount() {
    if (!isMySQLConnected()) {
        throw new Error("MySQL bağlantısı yok");
    }

    try {
        // First, let's get the current database name
        const [dbResult] = await mysqlConnection.execute(`SELECT DATABASE() as db_name`);
        const currentDb = dbResult[0].db_name;

        const [rows] = await mysqlConnection.execute(`
            SELECT COUNT(*) as table_count 
            FROM information_schema.tables 
            WHERE table_schema = ?
        `, [currentDb]);

        return rows[0].table_count;
    } catch (error) {
        console.error("❌ MySQL tablo sayısı alınırken hata:", error.message);
        throw error;
    }
}

// Get all table names from MSSQL database
async function getMSSQLTableNames() {
    if (!isMSSQLConnected()) {
        throw new Error("MSSQL bağlantısı yok");
    }

    try {
        const result = await mssqlPool.request().query(`
            SELECT TABLE_SCHEMA, TABLE_NAME 
            FROM INFORMATION_SCHEMA.TABLES 
            WHERE TABLE_TYPE = 'BASE TABLE'
            ORDER BY TABLE_SCHEMA, TABLE_NAME
        `);

        // Return both schema and table for qualified queries later
        return result.recordset.map(row => ({ schema: row.TABLE_SCHEMA, name: row.TABLE_NAME }));
    } catch (error) {
        console.error("❌ MSSQL tablo isimleri alınırken hata:", error.message);
        throw error;
    }
}

// Get all table names from MySQL database
async function getMySQLTableNames() {
    if (!isMySQLConnected()) {
        throw new Error("MySQL bağlantısı yok");
    }

    try {
        // First, let's get the current database name
        const [dbResult] = await mysqlConnection.execute(`SELECT DATABASE() as db_name`);
        const currentDb = dbResult[0].db_name;

        const [rows] = await mysqlConnection.execute(`
            SELECT table_name 
            FROM information_schema.tables 
            WHERE table_schema = ?
            ORDER BY table_name
        `, [currentDb]);

        return rows.map(row => row.TABLE_NAME || row.table_name);
    } catch (error) {
        console.error("❌ MySQL tablo isimleri alınırken hata:", error.message);
        console.error("❌ Hata detayı:", error);
        throw error;
    }
}

// Get comprehensive database information
async function getDatabaseInfo() {
    const info = {
        mssql: {
            connected: isMSSQLConnected(),
            tableCount: 0,
            tables: []
        },
        mysql: {
            connected: isMySQLConnected(),
            tableCount: 0,
            tables: []
        }
    };

    // Get MSSQL info
    if (isMSSQLConnected()) {
        try {
            info.mssql.tableCount = await getMSSQLTableCount();
            info.mssql.tables = await getMSSQLTableNames();
        } catch (error) {
            info.mssql.error = error.message;
        }
    }

    // Get MySQL info
    if (isMySQLConnected()) {
        try {
            info.mysql.tableCount = await getMySQLTableCount();
            info.mysql.tables = await getMySQLTableNames();
        } catch (error) {
            info.mysql.error = error.message;
        }
    }

    return info;
}

// Compare table names between MSSQL and MySQL databases
async function compareTableNames() {
    const comparison = {
        mssqlOnly: [],
        mysqlOnly: [],
        common: [],
        differences: {
            caseSensitive: [],
            totalMssql: 0,
            totalMysql: 0,
            commonCount: 0
        }
    };

    try {
        // Get table names from both databases
        const mssqlTables = await getMSSQLTableNames(); // [{schema,name}]
        const mysqlTables = await getMySQLTableNames(); // [name]

        // Convert to lowercase for case-insensitive comparison
        const mssqlLower = mssqlTables.map(name => name.toLowerCase());
        const mysqlLower = mysqlTables.map(name => name.toLowerCase());

        comparison.differences.totalMssql = mssqlTables.length;
        comparison.differences.totalMysql = mysqlTables.length;

        // Find tables only in MSSQL
        mssqlTables.forEach(table => {
            if (!mysqlLower.includes(table.toLowerCase())) {
                comparison.mssqlOnly.push(table);
            }
        });

        // Find tables only in MySQL
        mysqlTables.forEach(table => {
            if (!mssqlLower.includes(table.toLowerCase())) {
                comparison.mysqlOnly.push(table);
            }
        });

        // Find common tables (case-sensitive differences)
        mssqlTables.forEach(mssqlTable => {
            const mysqlTable = mysqlTables.find(mysqlTable =>
                mysqlTable.toLowerCase() === mssqlTable.toLowerCase()
            );

            if (mysqlTable && mssqlTable !== mysqlTable) {
                comparison.differences.caseSensitive.push({
                    mssql: mssqlTable,
                    mysql: mysqlTable
                });
            } else if (mysqlTable) {
                comparison.common.push(mssqlTable);
            }
        });

        comparison.differences.commonCount = comparison.common.length;

        return comparison;

    } catch (error) {
        console.error("❌ Tablo karşılaştırması yapılırken hata:", error.message);
        throw error;
    }
}

// Get table structure from MSSQL
async function getMSSQLTableStructure(tableName) {
    if (!isMSSQLConnected()) {
        throw new Error("MSSQL bağlantısı yok");
    }

    try {
        const request = mssqlPool.request();
        request.input('tableName', tableName);

        const result = await request.query(`
            SELECT 
                COLUMN_NAME,
                DATA_TYPE,
                CHARACTER_MAXIMUM_LENGTH,
                IS_NULLABLE,
                COLUMN_DEFAULT
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_NAME = @tableName
            ORDER BY ORDINAL_POSITION
        `);

        return result.recordset;
    } catch (error) {
        console.error(`❌ MSSQL tablo yapısı alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Get table structure from MySQL
async function getMySQLTableStructure(tableName) {
    if (!isMySQLConnected()) {
        throw new Error("MySQL bağlantısı yok");
    }

    try {
        const [rows] = await mysqlConnection.execute(`
            SELECT 
                COLUMN_NAME,
                DATA_TYPE,
                CHARACTER_MAXIMUM_LENGTH,
                IS_NULLABLE,
                COLUMN_DEFAULT
            FROM information_schema.columns 
            WHERE table_name = ? AND table_schema = DATABASE()
            ORDER BY ordinal_position
        `, [tableName]);

        return rows;
    } catch (error) {
        console.error(`❌ MySQL tablo yapısı alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Get data from MySQL table
async function getMySQLTableData(tableName) {
    if (!isMySQLConnected()) {
        throw new Error("MySQL bağlantısı yok");
    }

    try {
        const mysqlConnection = await getMySQLConnection();
        const query = `SELECT * FROM ${tableName}`;
        const [rows] = await mysqlConnection.execute(query);

        return rows;
    } catch (error) {
        console.error(`❌ MySQL veri alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Get data from MSSQL table
async function getMSSQLTableData(tableName) {
    if (!isMSSQLConnected()) {
        throw new Error("MSSQL bağlantısı yok");
    }

    try {
        // tableName may already be schema-qualified like dbo.[Acentalar]
        let query = `SELECT * FROM ${tableName}`;

        try {
            const result = await mssqlPool.request().query(query);
            return result.recordset;
        } catch (firstError) {
            // If first attempt fails, try with bracketed-only name
            console.log(`🔄 İlk deneme başarısız, köşeli parantezli ad ile deneniyor...`);
            query = `SELECT * FROM [${tableName}]`;

            try {
                const result = await mssqlPool.request().query(query);
                return result.recordset;
            } catch (secondError) {
                // If still fails, try dbo schema as last resort
                console.log(`🔄 Köşeli parantez ile de başarısız, dbo şeması ile deneniyor...`);
                query = `SELECT * FROM dbo.[${tableName}]`;

                const result = await mssqlPool.request().query(query);
                return result.recordset;
            }
        }

    } catch (error) {
        console.error(`❌ MSSQL veri alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Insert data into MySQL table
async function insertMySQLTableData(tableName, data, structure) {
    if (!isMySQLConnected()) {
        throw new Error("MySQL bağlantısı yok");
    }

    if (!data || data.length === 0) {
        console.log(`⚠️  ${tableName} tablosu için aktarılacak veri yok`);
        return 0;
    }

    try {
        // Get column names from structure or first data row
        const columns = structure ? structure.map(col => col.COLUMN_NAME) : Object.keys(data[0]);
        const columnNames = columns.join(', ');
        const placeholders = columns.map(() => '?').join(', ');

        let insertedCount = 0;

        // Insert data in batches
        const batchSize = 100;
        for (let i = 0; i < data.length; i += batchSize) {
            const batch = data.slice(i, i + batchSize);

            for (const row of batch) {
                // Truncate string values to fit MySQL column limits (varchar/text lengths)
                const values = columns.map(col => {
                    let val = row[col] !== undefined ? row[col] : null;
                    if (val && typeof val === 'string') {
                        // Find column definition to check max length
                        const colDef = structure?.find(s => s.COLUMN_NAME === col);
                        if (colDef) {
                            console.log(`🔍 Sütun: ${col}, Tip: ${colDef.DATA_TYPE}, Max Uzunluk: ${colDef.CHARACTER_MAXIMUM_LENGTH}, Veri Uzunluğu: ${val.length}`);

                            if (colDef.CHARACTER_MAXIMUM_LENGTH && val.length > colDef.CHARACTER_MAXIMUM_LENGTH) {
                                console.log(`✂️  ${col} sütunu için veri kesiliyor: ${val.length} → ${colDef.CHARACTER_MAXIMUM_LENGTH}`);
                                val = val.substring(0, colDef.CHARACTER_MAXIMUM_LENGTH);
                            }
                        }
                    }
                    return val;
                });

                try {
                    await mysqlConnection.execute(`
                        INSERT INTO ${tableName} (${columnNames}) VALUES (${placeholders})
                    `, values);
                    insertedCount++;
                } catch (insertError) {
                    console.error(`❌ Veri eklenirken hata (${tableName}):`, insertError.message);
                    console.error(`   Satır:`, row);
                }
            }
        }

        return insertedCount;
    } catch (error) {
        console.error(`❌ MySQL veri eklenirken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Clear MySQL table data
async function clearMySQLTableData(tableName) {
    if (!isMySQLConnected()) {
        throw new Error("MySQL bağlantısı yok");
    }

    try {
        await mysqlConnection.execute(`DELETE FROM ${tableName}`);
        console.log(`🗑️  ${tableName} tablosu temizlendi`);
    } catch (error) {
        console.error(`❌ MySQL tablo temizlenirken hata (${tableName}):`, error.message);
        throw error;
    }
}

// Migrate data from MSSQL to MySQL for a specific table
async function migrateTable(sourceTableName, destinationTableName = null, clearExisting = true) {
    console.log(`\n🔄 ${sourceTableName} tablosu migrasyonu başlıyor...`);

    try {
        // Check if table exists in both databases
        const mssqlTables = await getMSSQLTableNames(); // [{schema,name}]
        const mysqlTables = await getMySQLTableNames(); // [name]

        const mssqlTableExists = mssqlTables.some(t => t.name.toLowerCase() === sourceTableName.toLowerCase());
        const mysqlTargetName = (destinationTableName || sourceTableName).toLowerCase();
        const mysqlTableExists = mysqlTables.some(t => t.toLowerCase() === mysqlTargetName);

        if (!mssqlTableExists) {
            throw new Error(`❌ ${sourceTableName} tablosu MSSQL'de bulunamadı`);
        }

        if (!mysqlTableExists) {
            throw new Error(`❌ ${destinationTableName || sourceTableName} tablosu MySQL'de bulunamadı`);
        }

        // Get actual table names (case-sensitive)
        const actualMssql = mssqlTables.find(t => t.name.toLowerCase() === sourceTableName.toLowerCase());
        const actualMysqlTable = mysqlTables.find(t => t.toLowerCase() === mysqlTargetName);
        const actualMssqlTable = `${actualMssql.schema}.[${actualMssql.name}]`;

        console.log(`📋 MSSQL Tablo: ${actualMssqlTable}`);
        console.log(`📋 MySQL Tablo: ${actualMysqlTable}`);

        // Get table structures
        console.log(`🔍 Tablo yapıları karşılaştırılıyor...`);
        const mssqlStructure = await getMSSQLTableStructure(actualMssql.name);
        const mysqlStructure = await getMySQLTableStructure(actualMysqlTable);

        console.log(`   MSSQL Sütun Sayısı: ${mssqlStructure.length}`);
        console.log(`   MySQL Sütun Sayısı: ${mysqlStructure.length}`);

        // Debug MySQL column structure
        console.log(`\n🔍 MySQL Sütun Detayları:`);
        mysqlStructure.forEach(col => {
            console.log(`   - ${col.COLUMN_NAME}: ${col.DATA_TYPE} (Max: ${col.CHARACTER_MAXIMUM_LENGTH})`);
        });

        // Get data count from MSSQL
        const dataCount = await getMSSQLTableData(actualMssqlTable, 1);
        console.log(`📊 MSSQL'de toplam veri sayısı: ${dataCount.length > 0 ? 'Hesaplanıyor...' : '0'}`);

        // Get full data from MSSQL
        console.log(`⬇️  MSSQL'den veri alınıyor...`);
        const mssqlData = await getMSSQLTableData(actualMssqlTable);
        console.log(`   Alınan veri sayısı: ${mssqlData.length}`);

        if (mssqlData.length === 0) {
            console.log(`⚠️  ${sourceTableName} tablosunda aktarılacak veri yok`);
            return { success: true, inserted: 0, total: 0 };
        }

        // Clear existing data in MySQL if requested
        if (clearExisting) {
            await clearMySQLTableData(actualMysqlTable);
        }

        // Insert data into MySQL
        console.log(`⬆️  MySQL'e veri ekleniyor...`);
        const insertedCount = await insertMySQLTableData(actualMysqlTable, mssqlData, mysqlStructure);

        console.log(`✅ Migrasyon tamamlandı!`);
        console.log(`   Toplam veri: ${mssqlData.length}`);
        console.log(`   Eklenen veri: ${insertedCount}`);

        return {
            success: true,
            inserted: insertedCount,
            total: mssqlData.length,
            mssqlTable: actualMssqlTable,
            mysqlTable: actualMysqlTable
        };

    } catch (error) {
        console.error(`❌ ${sourceTableName} migrasyon hatası:`, error.message);
        return {
            success: false,
            error: error.message,
            table: sourceTableName
        };
    }
}

// Close all database connections
async function closeAllConnections() {
    console.log("🔄 Bağlantılar kapatılıyor...");

    const results = {
        mssql: false,
        mysql: false,
        destMysql: false
    };

    if (mssqlPool) {
        try {
            await mssqlPool.close();
            console.log("✅ MSSQL bağlantısı kapatıldı");
            results.mssql = true;
        } catch (error) {
            console.error("❌ MSSQL bağlantısı kapatılırken hata:", error.message);
        }
    }

    if (mysqlConnection) {
        try {
            await mysqlConnection.end();
            console.log("✅ Source MySQL bağlantısı kapatıldı");
            results.mysql = true;
        } catch (error) {
            console.error("❌ Source MySQL bağlantısı kapatılırken hata:", error.message);
        }
    }

    if (destMysqlConnection) {
        try {
            await destMysqlConnection.end();
            console.log("✅ Destination MySQL bağlantısı kapatıldı");
            results.destMysql = true;
        } catch (error) {
            console.error("❌ Destination MySQL bağlantısı kapatılırken hata:", error.message);
        }
    }

    if (destSshClient) {
        try {
            destSshClient.end();
            console.log("✅ Destination SSH tüneli kapatıldı");
        } catch (error) {
            console.error("❌ Destination SSH tüneli kapatılırken hata:", error.message);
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

// Export functions
// Transfer data from Source MySQL to Destination MySQL (with auto table creation)
async function transferMySQLToMySQL(sourceTableName, destinationTableName = null, clearExisting = true) {
    if (!isMySQLConnected()) {
        return { success: false, error: "Source MySQL bağlantısı yok" };
    }

    if (!destMysqlConnection) {
        return { success: false, error: "Destination MySQL bağlantısı yok" };
    }

    const destTable = destinationTableName || sourceTableName;
    let tableCreated = false;

    try {
        console.log(`🔄 MySQL → MySQL transfer başlıyor: ${sourceTableName} → ${destTable}`);

        // Check if destination table exists
        const destTables = await getDestMySQLTableNames();
        const destTableExists = destTables.find(t => t.toLowerCase() === destTable.toLowerCase());

        if (!destTableExists) {
            console.log(`🏗️  Hedef tablo '${destTable}' bulunamadı, otomatik oluşturuluyor...`);

            // Get source table structure
            const sourceStructure = await getMySQLTableStructure(sourceTableName);

            // Create destination table with same structure
            await createDestMySQLTableFromStructure(destTable, sourceStructure);
            tableCreated = true;
            console.log(`✅ Tablo '${destTable}' oluşturuldu`);
        }

        // Get source data
        console.log(`📊 Kaynak veriler alınıyor: ${sourceTableName}`);
        const sourceData = await getMySQLTableData(sourceTableName);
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
            await clearDestMySQLTableData(destTable);
        }

        // Get destination table structure for data validation
        const destStructure = await getDestMySQLTableStructure(destTable);

        // Insert data into destination
        console.log(`📥 Veriler hedef tabloya ekleniyor: ${destTable}`);
        const inserted = await insertDestMySQLTableData(destTable, sourceData, destStructure);

        console.log(`✅ Transfer tamamlandı: ${inserted}/${total} veri eklendi`);

        return {
            success: true,
            sourceTable: sourceTableName,
            destinationTable: destTable,
            total,
            inserted,
            tableCreated
        };

    } catch (error) {
        console.error(`❌ MySQL → MySQL transfer hatası:`, error.message);
        return {
            success: false,
            error: error.message,
            sourceTable: sourceTableName,
            destinationTable: destTable,
            tableCreated
        };
    }
}

// Create MySQL table from structure
async function createMySQLTableFromStructure(tableName, structure) {
    if (!isMySQLConnected()) {
        throw new Error("MySQL bağlantısı yok");
    }

    try {
        const mysqlConnection = await getMySQLConnection();

        // Build CREATE TABLE statement
        let columns = [];

        structure.forEach(column => {
            const dataType = (column.DATA_TYPE || '').toLowerCase();
            let columnDef = `\`${column.COLUMN_NAME}\` ${dataType}`;

            // Add length/precision ONLY for supported types
            const lengthAllowed = ["char", "varchar", "binary", "varbinary"].includes(dataType);
            const precisionScaleAllowed = ["decimal", "numeric"].includes(dataType);

            if (lengthAllowed && column.CHARACTER_MAXIMUM_LENGTH && column.CHARACTER_MAXIMUM_LENGTH > 0) {
                columnDef += `(${column.CHARACTER_MAXIMUM_LENGTH})`;
            } else if (precisionScaleAllowed && column.NUMERIC_PRECISION) {
                if (column.NUMERIC_SCALE || column.NUMERIC_SCALE === 0) {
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
                columnDef += ` DEFAULT '${column.COLUMN_DEFAULT}'`;
            }

            // Add auto increment if applicable
            if (column.EXTRA && column.EXTRA.toLowerCase().includes('auto_increment')) {
                columnDef += ' AUTO_INCREMENT';
            }

            columns.push(columnDef);
        });

        // Find primary key columns
        const primaryKeys = structure
            .filter(col => col.COLUMN_KEY === 'PRI')
            .map(col => `\`${col.COLUMN_NAME}\``);

        let createTableSQL = `CREATE TABLE \`${tableName}\` (\n  ${columns.join(',\n  ')}`;

        if (primaryKeys.length > 0) {
            createTableSQL += `,\n  PRIMARY KEY (${primaryKeys.join(', ')})`;
        }

        createTableSQL += '\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

        console.log(`🏗️  Tablo oluşturuluyor: ${tableName}`);
        await mysqlConnection.execute(createTableSQL);

        console.log(`✅ Tablo başarıyla oluşturuldu: ${tableName}`);

    } catch (error) {
        console.error(`❌ Tablo oluşturma hatası (${tableName}):`, error.message);
        throw error;
    }
}

// Destination MySQL Functions
async function getDestMySQLTableNames() {
    if (!destMysqlConnection) {
        throw new Error("Destination MySQL bağlantısı yok");
    }

    try {
        const [rows] = await destMysqlConnection.execute(
            "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'",
            [destMysqlConfig.database]
        );

        return rows.map(row => row.TABLE_NAME || row.table_name);
    } catch (error) {
        console.error("❌ Destination MySQL tablo isimleri alınırken hata:", error.message);
        throw error;
    }
}

async function getDestMySQLTableStructure(tableName) {
    if (!destMysqlConnection) {
        throw new Error("Destination MySQL bağlantısı yok");
    }

    try {
        const [rows] = await destMysqlConnection.execute(
            "SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, NUMERIC_PRECISION, NUMERIC_SCALE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA, COLUMN_KEY FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION",
            [destMysqlConfig.database, tableName]
        );

        return rows;
    } catch (error) {
        console.error(`❌ Destination MySQL tablo yapısı alınırken hata (${tableName}):`, error.message);
        throw error;
    }
}

async function insertDestMySQLTableData(tableName, data, structure) {
    if (!destMysqlConnection) {
        throw new Error("Destination MySQL bağlantısı yok");
    }

    if (!data || data.length === 0) {
        return 0;
    }

    try {
        // Get column names from first row
        const columns = Object.keys(data[0]);
        const placeholders = columns.map(() => '?').join(', ');
        const query = `INSERT INTO ${tableName} (${columns.map(col => `\`${col}\``).join(', ')}) VALUES (${placeholders})`;

        let inserted = 0;
        const batchSize = 1000;
        let totalBytes = 0;
        let lastLogTime = Date.now();

        for (let i = 0; i < data.length; i += batchSize) {
            const batch = data.slice(i, i + batchSize);
            let batchBytes = 0;
            const batchPromises = batch.map(row => {
                // Truncate string values if they exceed column limits
                const processedRow = {};
                columns.forEach(col => {
                    const columnInfo = structure.find(s => s.COLUMN_NAME === col);
                    let value = row[col];

                    if (columnInfo && columnInfo.CHARACTER_MAXIMUM_LENGTH &&
                        typeof value === 'string' && value.length > columnInfo.CHARACTER_MAXIMUM_LENGTH) {
                        value = value.substring(0, columnInfo.CHARACTER_MAXIMUM_LENGTH);
                    }

                    processedRow[col] = value;
                });

                // Approximate size in bytes for this row
                const values = Object.values(processedRow);
                for (const v of values) {
                    if (v === null || v === undefined) continue;
                    if (Buffer.isBuffer(v)) { batchBytes += v.length; continue; }
                    const t = typeof v;
                    if (t === 'string') { batchBytes += Buffer.byteLength(v, 'utf8'); }
                    else if (t === 'number') { batchBytes += 8; }
                    else if (t === 'boolean') { batchBytes += 1; }
                    else if (v instanceof Date) { batchBytes += Buffer.byteLength(v.toISOString(), 'utf8'); }
                    else { try { batchBytes += Buffer.byteLength(JSON.stringify(v), 'utf8'); } catch (_) { /* ignore */ } }
                }

                return destMysqlConnection.execute(query, values);
            });

            await Promise.all(batchPromises);
            inserted += batch.length;
            totalBytes += batchBytes;

            // Progress log every batch (1000 records) with elapsed ms since last log
            const now = Date.now();
            const deltaMs = now - lastLogTime;
            lastLogTime = now;
            console.log(`   📊 ${inserted}/${data.length} veri işlendi (${deltaMs} ms)`);

            // (previous less frequent logging removed)
        }

        return { inserted, totalBytes };
    } catch (error) {
        console.error(`❌ Destination MySQL veri ekleme hatası (${tableName}):`, error.message);
        throw error;
    }
}

async function clearDestMySQLTableData(tableName) {
    if (!destMysqlConnection) {
        throw new Error("Destination MySQL bağlantısı yok");
    }

    try {
        await destMysqlConnection.execute(`DELETE FROM ${tableName}`);
        console.log(`✅ Destination MySQL tablo temizlendi: ${tableName}`);
    } catch (error) {
        console.error(`❌ Destination MySQL tablo temizleme hatası (${tableName}):`, error.message);
        throw error;
    }
}

async function createDestMySQLTableFromStructure(tableName, structure) {
    if (!destMysqlConnection) {
        throw new Error("Destination MySQL bağlantısı yok");
    }

    try {
        // Build CREATE TABLE statement
        let columns = [];

        structure.forEach(column => {
            const dataType = (column.DATA_TYPE || '').toLowerCase();
            let columnDef = `\`${column.COLUMN_NAME}\` ${dataType}`;

            // Add length/precision ONLY for supported types
            const lengthAllowed = ["char", "varchar", "binary", "varbinary"].includes(dataType);
            const precisionScaleAllowed = ["decimal", "numeric"].includes(dataType);

            if (lengthAllowed && column.CHARACTER_MAXIMUM_LENGTH && column.CHARACTER_MAXIMUM_LENGTH > 0) {
                columnDef += `(${column.CHARACTER_MAXIMUM_LENGTH})`;
            } else if (precisionScaleAllowed && column.NUMERIC_PRECISION) {
                if (column.NUMERIC_SCALE || column.NUMERIC_SCALE === 0) {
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
                columnDef += ` DEFAULT '${column.COLUMN_DEFAULT}'`;
            }

            // Add auto increment if applicable
            if (column.EXTRA && column.EXTRA.toLowerCase().includes('auto_increment')) {
                columnDef += ' AUTO_INCREMENT';
            }

            columns.push(columnDef);
        });

        // Find primary key columns
        const primaryKeys = structure
            .filter(col => col.COLUMN_KEY === 'PRI')
            .map(col => `\`${col.COLUMN_NAME}\``);

        let createTableSQL = `CREATE TABLE \`${tableName}\` (\n  ${columns.join(',\n  ')}`;

        if (primaryKeys.length > 0) {
            createTableSQL += `,\n  PRIMARY KEY (${primaryKeys.join(', ')})`;
        }

        createTableSQL += '\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

        console.log(`🏗️  Destination tablo oluşturuluyor: ${tableName}`);
        await destMysqlConnection.execute(createTableSQL);

        console.log(`✅ Destination tablo başarıyla oluşturuldu: ${tableName}`);

    } catch (error) {
        console.error(`❌ Destination tablo oluşturma hatası (${tableName}):`, error.message);
        throw error;
    }
}

module.exports = {
    initializeDatabases,
    initializeTransferDatabases,
    initializeDestinationDatabase,
    getMSSQLConnection,
    getMySQLConnection,
    getDestMySQLConnection,
    isMSSQLConnected,
    isMySQLConnected,
    getConnectionStatus,
    getMSSQLTableCount,
    getMySQLTableCount,
    getMSSQLTableNames,
    getMySQLTableNames,
    getDatabaseInfo,
    compareTableNames,
    getMSSQLTableStructure,
    getMySQLTableStructure,
    getMSSQLTableData,
    getMySQLTableData,
    insertMySQLTableData,
    clearMySQLTableData,
    migrateTable,
    transferMySQLToMySQL,
    createMySQLTableFromStructure,
    getDestMySQLTableNames,
    getDestMySQLTableStructure,
    insertDestMySQLTableData,
    clearDestMySQLTableData,
    createDestMySQLTableFromStructure,
    closeAllConnections,
    setupGracefulShutdown
};
