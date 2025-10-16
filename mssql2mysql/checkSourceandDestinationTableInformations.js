const mysql = require("mysql2/promise");
const { Client } = require("ssh2");
const fs = require("fs");
require("dotenv").config();

// CLI args: source and destination table names
const sourceTableName = process.argv[2];
const destinationTableName = process.argv[3];

if (!sourceTableName || !destinationTableName) {
    console.log("❌ Gerekli argümanlar eksik!");
    console.log("📋 Kullanım: npm run checksourceanddes <source_table> <destination_table>");
    console.log("📋 Örnek: npm run checksourceanddes users users_new");
    process.exit(1);
}

let sshClient = null;
let sourceConn = null;
let destConn = null;

async function getCurrentDbName(conn) {
    const [rows] = await conn.execute("SELECT DATABASE() AS db_name");
    return rows[0]?.db_name;
}

async function getRowCount(conn, table) {
    const [rows] = await conn.execute(`SELECT COUNT(*) AS cnt FROM ${table}`);
    return rows[0]?.cnt ?? 0;
}

function buildColumnMaps(structure) {
    const byName = new Map();
    structure.forEach(col => {
        byName.set(col.COLUMN_NAME, col);
    });
    return byName;
}

function compareStructures(sourceStruct, destStruct) {
    const srcMap = buildColumnMaps(sourceStruct);
    const dstMap = buildColumnMaps(destStruct);

    const onlyInSource = [];
    const onlyInDestination = [];
    const diffs = [];

    // Check source → dest
    for (const [name, src] of srcMap.entries()) {
        if (!dstMap.has(name)) {
            onlyInSource.push(name);
        } else {
            const dst = dstMap.get(name);
            const srcType = `${src.DATA_TYPE}${src.CHARACTER_MAXIMUM_LENGTH ? `(${src.CHARACTER_MAXIMUM_LENGTH})` : ''}`;
            const dstType = `${dst.DATA_TYPE}${dst.CHARACTER_MAXIMUM_LENGTH ? `(${dst.CHARACTER_MAXIMUM_LENGTH})` : ''}`;
            const srcNullable = src.IS_NULLABLE;
            const dstNullable = dst.IS_NULLABLE;

            if (srcType.toLowerCase() !== dstType.toLowerCase() || srcNullable !== dstNullable) {
                diffs.push({
                    column: name,
                    source: { type: srcType, nullable: srcNullable },
                    destination: { type: dstType, nullable: dstNullable }
                });
            }
        }
    }

    // Check dest → source
    for (const [name] of dstMap.entries()) {
        if (!srcMap.has(name)) {
            onlyInDestination.push(name);
        }
    }

    return { onlyInSource, onlyInDestination, diffs };
}

async function connectSourceMySQL() {
    const cfg = {
        host: process.env.MYSQL_HOST,
        port: parseInt(process.env.MYSQL_PORT),
        database: process.env.MYSQL_DATABASE,
        user: process.env.MYSQL_USER,
        password: process.env.MYSQL_PASSWORD
    };
    return mysql.createConnection(cfg);
}

async function connectDestMySQLWithOptionalSSH() {
    const destCfg = {
        host: process.env.DEST_MYSQL_HOST,
        port: parseInt(process.env.DEST_MYSQL_PORT),
        database: process.env.DEST_MYSQL_DATABASE,
        user: process.env.DEST_MYSQL_USER,
        password: process.env.DEST_MYSQL_PASSWORD
    };

    // If SSH vars exist, use SSH tunnel
    if (process.env.SSH_HOST && (process.env.SSH_PASSWORD || process.env.SSH_PRIVATE_KEY_PATH)) {
        const sshCfg = {
            host: process.env.SSH_HOST,
            port: parseInt(process.env.SSH_PORT || '22'),
            username: process.env.SSH_USER,
            password: process.env.SSH_PASSWORD || undefined,
            privateKey: process.env.SSH_PRIVATE_KEY_PATH ? fs.readFileSync(process.env.SSH_PRIVATE_KEY_PATH) : undefined,
            passphrase: process.env.SSH_PRIVATE_KEY_PASSPHRASE || undefined
        };

        sshClient = new Client();
        await new Promise((resolve, reject) => {
            sshClient.on('ready', resolve).on('error', reject).connect(sshCfg);
        });

        const stream = await new Promise((resolve, reject) => {
            sshClient.forwardOut('127.0.0.1', 0, destCfg.host, destCfg.port, (err, s) => err ? reject(err) : resolve(s));
        });

        return mysql.createConnection({
            user: destCfg.user,
            password: destCfg.password,
            database: destCfg.database,
            stream
        });
    }

    // Direct TCP connection
    return mysql.createConnection(destCfg);
}

async function fetchTableNames(conn) {
    const [dbRow] = await conn.execute('SELECT DATABASE() AS db_name');
    const db = dbRow[0].db_name;
    const [rows] = await conn.execute(
        'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = "BASE TABLE" ORDER BY TABLE_NAME',
        [db]
    );
    return rows.map(r => r.TABLE_NAME || r.table_name);
}

async function fetchTableStructure(conn, table) {
    const [rows] = await conn.execute(
        'SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE, COLUMN_DEFAULT FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [table]
    );
    return rows;
}

async function main() {
    console.log("🔎 Kaynak ve hedef tablo bilgileri kontrol ediliyor...");
    console.log(`📋 Source Tablo: ${sourceTableName}`);
    console.log(`📋 Destination Tablo: ${destinationTableName}`);

    try {
        // 1) Bağlantıları kur
        sourceConn = await connectSourceMySQL();
        console.log("✅ Source MySQL veritabanına başarıyla bağlanıldı");
        destConn = await connectDestMySQLWithOptionalSSH();
        console.log(`✅ Destination MySQL veritabanına başarıyla bağlanıldı${sshClient ? " (SSH tüneli ile)" : ""}`);

        const [sourceDb, destDb] = await Promise.all([
            getCurrentDbName(sourceConn),
            getCurrentDbName(destConn)
        ]);

        // Existence checks
        const [sourceTables, destTables] = await Promise.all([
            fetchTableNames(sourceConn),
            fetchTableNames(destConn)
        ]);

        const sourceExists = sourceTables.some(t => t.toLowerCase() === sourceTableName.toLowerCase());
        const destExists = destTables.some(t => t.toLowerCase() === destinationTableName.toLowerCase());

        console.log("\n📚 Veritabanları:");
        console.log(`   🐬 Source MySQL DB: ${sourceDb}`);
        console.log(`   🐬 Destination MySQL DB: ${destDb}`);

        console.log("\n✅ Varlık Kontrolü:");
        console.log(`   Source '${sourceTableName}': ${sourceExists ? 'VAR' : 'YOK'}`);
        console.log(`   Destination '${destinationTableName}': ${destExists ? 'VAR' : 'YOK'}`);

        if (!sourceExists) {
            console.log("\n❌ Kaynak tablo bulunamadı. Mevcut source tabloları (tümü):");
            console.log(`   Toplam: ${sourceTables.length}`);
            sourceTables.forEach((t, i) => console.log(`   ${i + 1}. ${t}`));
        }
        if (!destExists) {
            console.log("\n❌ Hedef tablo bulunamadı. Mevcut destination tabloları (tümü):");
            console.log(`   Toplam: ${destTables.length}`);
            destTables.forEach((t, i) => console.log(`   ${i + 1}. ${t}`));
        }

        if (!sourceExists || !destExists) {
            if (sourceConn) { await sourceConn.end().catch(() => { }); }
            if (destConn) { await destConn.end().catch(() => { }); }
            if (sshClient) { try { sshClient.end(); } catch (_) { } }
            process.exit(1);
        }

        // Row counts (safe simple counts)
        const [srcCount, dstCount] = await Promise.all([
            getRowCount(sourceConn, sourceTableName),
            getRowCount(destConn, destinationTableName)
        ]);

        console.log("\n📊 Satır Sayısı Karşılaştırması:");
        console.log(`   Source ${sourceTableName}: ${srcCount}`);
        console.log(`   Destination ${destinationTableName}: ${dstCount}`);

        // Structures
        console.log("\n🔬 Sütun Yapısı Karşılaştırması:");
        const [srcStruct, dstStruct] = await Promise.all([
            fetchTableStructure(sourceConn, sourceTableName),
            fetchTableStructure(destConn, destinationTableName)
        ]);

        console.log(`   Source sütun sayısı: ${srcStruct.length}`);
        console.log(`   Destination sütun sayısı: ${dstStruct.length}`);

        const structDiff = compareStructures(srcStruct, dstStruct);
        if (structDiff.onlyInSource.length > 0) {
            console.log(`\n🔸 Sadece source'ta olan sütunlar (${structDiff.onlyInSource.length}):`);
            console.log("   " + structDiff.onlyInSource.slice(0, 20).join(", "));
            if (structDiff.onlyInSource.length > 20) {
                console.log(`   ... ve ${structDiff.onlyInSource.length - 20} sütun daha`);
            }
        }
        if (structDiff.onlyInDestination.length > 0) {
            console.log(`\n🔹 Sadece destination'da olan sütunlar (${structDiff.onlyInDestination.length}):`);
            console.log("   " + structDiff.onlyInDestination.slice(0, 20).join(", "));
            if (structDiff.onlyInDestination.length > 20) {
                console.log(`   ... ve ${structDiff.onlyInDestination.length - 20} sütun daha`);
            }
        }
        if (structDiff.diffs.length > 0) {
            console.log(`\n⚖️  Tip/nullable farkları (${structDiff.diffs.length}):`);
            structDiff.diffs.slice(0, 10).forEach(d => {
                console.log(`   - ${d.column}: src=${d.source.type} ${d.source.nullable} | dst=${d.destination.type} ${d.destination.nullable}`);
            });
            if (structDiff.diffs.length > 10) {
                console.log(`   ... ve ${structDiff.diffs.length - 10} fark daha`);
            }
        }
        if (structDiff.onlyInSource.length === 0 && structDiff.onlyInDestination.length === 0 && structDiff.diffs.length === 0) {
            console.log("   ✅ Yapılar uyumlu görünüyor");
        }

        console.log("\n✅ Kontrol tamamlandı");

        if (sourceConn) { await sourceConn.end().catch(() => { }); }
        if (destConn) { await destConn.end().catch(() => { }); }
        if (sshClient) { try { sshClient.end(); } catch (_) { } }
        process.exit(0);
    } catch (error) {
        console.error("❌ Kontrol sırasında hata:", error.message);
        if (sourceConn) { await sourceConn.end().catch(() => { }); }
        if (destConn) { await destConn.end().catch(() => { }); }
        if (sshClient) { try { sshClient.end(); } catch (_) { } }
        process.exit(1);
    }
}

main();


