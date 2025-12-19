const { Pool } = require('pg');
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

let sourceConn = null;
let destConn = null;

async function getCurrentDbName(conn) {
    const result = await conn.query("SELECT current_database() AS db_name");
    return result.rows[0]?.db_name;
}

async function getRowCount(conn, table) {
    const result = await conn.query(`SELECT COUNT(*) AS cnt FROM "${table}"`);
    return parseInt(result.rows[0]?.cnt ?? 0);
}

function buildColumnMaps(structure) {
    const byName = new Map();
    structure.forEach(col => {
        byName.set(col.column_name, col);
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
            const srcType = `${src.data_type}${src.character_maximum_length ? `(${src.character_maximum_length})` : ''}`;
            const dstType = `${dst.data_type}${dst.character_maximum_length ? `(${dst.character_maximum_length})` : ''}`;
            const srcNullable = src.is_nullable;
            const dstNullable = dst.is_nullable;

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

async function connectSource() {
    const pool = new Pool({
        connectionString: process.env.SOURCE_DATABASE_URL,
        ssl: process.env.SOURCE_SSL === 'true' ? { rejectUnauthorized: false } : false
    });
    return pool;
}

async function connectDestination() {
    const pool = new Pool({
        connectionString: process.env.DESTINATION_DATABASE_URL,
        ssl: process.env.DEST_SSL === 'true' ? { rejectUnauthorized: false } : false
    });
    return pool;
}

async function fetchTableNames(conn) {
    const result = await conn.query(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`
    );
    return result.rows.map(r => r.table_name);
}

async function fetchTableStructure(conn, table) {
    const result = await conn.query(
        `SELECT column_name, data_type, character_maximum_length, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
        [table]
    );
    return result.rows;
}

async function main() {
    console.log("🔎 Kaynak ve hedef tablo bilgileri kontrol ediliyor...");
    console.log(`📋 Source Tablo: ${sourceTableName}`);
    console.log(`📋 Destination Tablo: ${destinationTableName}`);

    try {
        // 1) Bağlantıları kur
        sourceConn = await connectSource();
        console.log("✅ Source Supabase veritabanına başarıyla bağlanıldı");
        destConn = await connectDestination();
        console.log("✅ Destination Supabase veritabanına başarıyla bağlanıldı");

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
        console.log(`   🐘 Source Supabase DB: ${sourceDb}`);
        console.log(`   🐘 Destination Supabase DB: ${destDb}`);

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
            process.exit(1);
        }

        // Row counts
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
        process.exit(0);
    } catch (error) {
        console.error("❌ Kontrol sırasında hata:", error.message);
        if (sourceConn) { await sourceConn.end().catch(() => { }); }
        if (destConn) { await destConn.end().catch(() => { }); }
        process.exit(1);
    }
}

main();

