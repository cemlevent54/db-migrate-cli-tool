// migrateordered.js - Foreign key bağımlılıklarına göre sıralı migrate
const database = require("./database");

// Foreign key bağımlılıklarını tespit et
async function getForeignKeyDependencies(pool) {
    const query = `
        SELECT
            tc.table_name AS child_table,
            kcu.column_name AS child_column,
            ccu.table_name AS parent_table,
            ccu.column_name AS parent_column,
            tc.constraint_name
        FROM information_schema.table_constraints AS tc
        JOIN information_schema.key_column_usage AS kcu
            ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage AS ccu
            ON ccu.constraint_name = tc.constraint_name
            AND ccu.table_schema = tc.table_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
            AND tc.table_schema = 'public'
        ORDER BY tc.table_name, kcu.column_name
    `;

    const client = await pool.connect();
    try {
        const result = await client.query(query);
        return result.rows;
    } finally {
        client.release();
    }
}

// Topological sort - bağımlılık sırasına göre tabloları sırala
function topologicalSort(tables, dependencies) {
    const graph = new Map();
    const inDegree = new Map();

    // Tüm tabloları başlat
    tables.forEach(table => {
        graph.set(table, []);
        inDegree.set(table, 0);
    });

    // Bağımlılıkları ekle
    dependencies.forEach(dep => {
        const child = dep.child_table;
        const parent = dep.parent_table;

        if (tables.includes(child) && tables.includes(parent)) {
            graph.get(parent).push(child);
            inDegree.set(child, (inDegree.get(child) || 0) + 1);
        }
    });

    // Topological sort
    const queue = [];
    const result = [];

    // İlk olarak bağımlılığı olmayan tabloları ekle
    inDegree.forEach((degree, table) => {
        if (degree === 0) {
            queue.push(table);
        }
    });

    while (queue.length > 0) {
        const current = queue.shift();
        result.push(current);

        // Bu tabloya bağımlı olan tabloları kontrol et
        graph.get(current).forEach(child => {
            inDegree.set(child, inDegree.get(child) - 1);
            if (inDegree.get(child) === 0) {
                queue.push(child);
            }
        });
    }

    // Eğer tüm tablolar sıralanmadıysa, döngü var demektir
    if (result.length !== tables.length) {
        console.log("⚠️  Uyarı: Bazı tablolar sıralanamadı (olası döngü veya eksik tablo)");
        // Sıralanamayan tabloları sona ekle
        tables.forEach(table => {
            if (!result.includes(table)) {
                result.push(table);
            }
        });
    }

    return result;
}

// Ana fonksiyon
async function migrateInOrder(tableNames = null) {
    database.setupGracefulShutdown();

    try {
        await database.initializeDatabases();
        console.log("🚀 Veritabanı bağlantıları kuruldu!");

        if (!database.isSourceConnected()) {
            throw new Error("Source bağlantısı yok");
        }

        // Tüm tabloları al
        let allTables;
        if (tableNames && tableNames.length > 0) {
            allTables = tableNames;
            console.log(`\n📋 Belirtilen ${allTables.length} tablo migrate edilecek`);
        } else {
            allTables = await database.getSourceTableNames();
            console.log(`\n📋 Tüm tablolar migrate edilecek (${allTables.length} tablo)`);
        }

        if (allTables.length === 0) {
            console.log("❌ Migrate edilecek tablo bulunamadı");
            await database.closeAllConnections();
            process.exit(1);
        }

        // Foreign key bağımlılıklarını al
        console.log("\n🔍 Foreign key bağımlılıkları tespit ediliyor...");
        const sourceConnection = database.getSourceConnection();
        const dependencies = await getForeignKeyDependencies(sourceConnection);

        if (dependencies.length > 0) {
            console.log(`✅ ${dependencies.length} foreign key bağımlılığı bulundu`);
            console.log("\n📊 Bağımlılık Haritası:");
            dependencies.forEach(dep => {
                console.log(`   ${dep.child_table}.${dep.child_column} → ${dep.parent_table}.${dep.parent_column}`);
            });
        } else {
            console.log("ℹ️  Foreign key bağımlılığı bulunamadı, alfabetik sırayla migrate edilecek");
        }

        // Tabloları sırala
        console.log("\n🔄 Tablolar bağımlılık sırasına göre sıralanıyor...");
        const orderedTables = topologicalSort(allTables, dependencies);

        console.log("\n📋 Migrate Sırası:");
        orderedTables.forEach((table, index) => {
            const deps = dependencies.filter(d => d.child_table === table);
            if (deps.length > 0) {
                const depList = deps.map(d => d.parent_table).join(", ");
                console.log(`   ${index + 1}. ${table} (bağımlı: ${depList})`);
            } else {
                console.log(`   ${index + 1}. ${table} (bağımlılık yok)`);
            }
        });

        // Her tabloyu sırayla migrate et
        console.log("\n" + "=".repeat(80));
        console.log("🚀 Migrasyon başlıyor...");
        console.log("=".repeat(80));

        const results = [];
        let totalInserted = 0;
        let totalRecords = 0;
        let successCount = 0;
        let failCount = 0;

        for (let i = 0; i < orderedTables.length; i++) {
            const tableName = orderedTables[i];
            console.log(`\n[${i + 1}/${orderedTables.length}] 📋 ${tableName} migrate ediliyor...`);

            try {
                const result = await database.transferSourceToDest(tableName, tableName, true);

                if (result.success) {
                    const errorMsg = result.errors > 0 ? ` (${result.errors} hata)` : '';
                    console.log(`✅ ${tableName}: ${result.inserted}/${result.total} kayıt eklendi${errorMsg}`);
                    totalInserted += result.inserted;
                    totalRecords += result.total;
                    successCount++;
                    results.push({
                        table: tableName,
                        success: true,
                        inserted: result.inserted,
                        total: result.total,
                        errors: result.errors || 0
                    });
                } else {
                    console.log(`❌ ${tableName}: ${result.error || 'Bilinmeyen hata'}`);
                    failCount++;
                    results.push({
                        table: tableName,
                        success: false,
                        error: result.error || 'Bilinmeyen hata',
                        inserted: result.inserted || 0,
                        total: result.total || 0
                    });
                }
            } catch (error) {
                console.log(`❌ ${tableName}: ${error.message}`);
                failCount++;
                results.push({
                    table: tableName,
                    success: false,
                    error: error.message
                });
            }
        }

        // Özet
        console.log("\n" + "=".repeat(80));
        console.log("📊 MİGRASYON ÖZETİ");
        console.log("=".repeat(80));
        console.log(`✅ Başarılı: ${successCount}/${orderedTables.length}`);
        console.log(`❌ Başarısız: ${failCount}/${orderedTables.length}`);
        console.log(`📊 Toplam Kayıt: ${totalRecords}`);
        console.log(`✅ Eklenen Kayıt: ${totalInserted}`);
        console.log(`📈 Başarı Oranı: ${totalRecords > 0 ? ((totalInserted / totalRecords) * 100).toFixed(2) : 0}%`);

        if (failCount > 0) {
            console.log("\n❌ Başarısız Tablolar:");
            results.filter(r => !r.success).forEach(r => {
                console.log(`   - ${r.table}: ${r.error}`);
            });
        }

        console.log("=".repeat(80));

        await database.closeAllConnections();
        process.exit(failCount > 0 ? 1 : 0);

    } catch (error) {
        console.error("❌ Hata:", error.message);
        await database.closeAllConnections();
        process.exit(1);
    }
}

// Komut satırı argümanları
const tableNames = process.argv.slice(2);

if (tableNames.length > 0) {
    console.log("📋 Belirtilen tablolar migrate edilecek:", tableNames.join(", "));
} else {
    console.log("📋 Tüm tablolar migrate edilecek");
}

migrateInOrder(tableNames.length > 0 ? tableNames : null);

