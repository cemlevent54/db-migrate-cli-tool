// syncrls.js - Source'daki RLS policy'lerini destination'a kopyala
const database = require("./database");

// Source'dan RLS policy'lerini al
async function getSourceRLSPolicies(pool) {
    // pg_policies view'ı yerine doğrudan pg_policy tablosunu kullan
    // Bu daha güvenilir ve roles array'ini doğru şekilde döndürür
    const query = `
        SELECT 
            n.nspname as schemaname,
            c.relname as tablename,
            pol.polname as policyname,
            CASE WHEN pol.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END as permissive,
            CASE 
                WHEN pol.polroles = '{0}' THEN ARRAY['public']::text[]
                ELSE ARRAY(
                    SELECT rolname 
                    FROM pg_roles 
                    WHERE oid = ANY(pol.polroles)
                )
            END as roles,
            CASE pol.polcmd
                WHEN 'r' THEN 'SELECT'
                WHEN 'a' THEN 'INSERT'
                WHEN 'w' THEN 'UPDATE'
                WHEN 'd' THEN 'DELETE'
                WHEN '*' THEN 'ALL'
            END as cmd,
            pg_get_expr(pol.polqual, pol.polrelid) as qual,
            pg_get_expr(pol.polwithcheck, pol.polrelid) as with_check
        FROM pg_policy pol
        JOIN pg_class c ON c.oid = pol.polrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
        ORDER BY c.relname, pol.polname
    `;

    const client = await pool.connect();
    try {
        const result = await client.query(query);
        return result.rows;
    } finally {
        client.release();
    }
}

// Destination'daki RLS policy'lerini al
async function getDestRLSPolicies(pool) {
    // pg_policies view'ı yerine doğrudan pg_policy tablosunu kullan
    const query = `
        SELECT 
            n.nspname as schemaname,
            c.relname as tablename,
            pol.polname as policyname,
            CASE WHEN pol.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END as permissive,
            CASE 
                WHEN pol.polroles = '{0}' THEN ARRAY['public']::text[]
                ELSE ARRAY(
                    SELECT rolname 
                    FROM pg_roles 
                    WHERE oid = ANY(pol.polroles)
                )
            END as roles,
            CASE pol.polcmd
                WHEN 'r' THEN 'SELECT'
                WHEN 'a' THEN 'INSERT'
                WHEN 'w' THEN 'UPDATE'
                WHEN 'd' THEN 'DELETE'
                WHEN '*' THEN 'ALL'
            END as cmd,
            pg_get_expr(pol.polqual, pol.polrelid) as qual,
            pg_get_expr(pol.polwithcheck, pol.polrelid) as with_check
        FROM pg_policy pol
        JOIN pg_class c ON c.oid = pol.polrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
        ORDER BY c.relname, pol.polname
    `;

    const client = await pool.connect();
    try {
        const result = await client.query(query);
        return result.rows;
    } finally {
        client.release();
    }
}

// Tabloda RLS'nin etkin olup olmadığını kontrol et
async function checkRLSEnabled(pool, tableName) {
    try {
        const result = await pool.query(`
            SELECT relrowsecurity as rls_enabled
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' 
            AND c.relname = $1
        `, [tableName.toLowerCase()]);

        if (result.rows.length === 0) {
            return null; // Table doesn't exist
        }
        return result.rows[0].rls_enabled;
    } catch (error) {
        console.error(`❌ RLS kontrolü hatası (${tableName}):`, error.message);
        return null;
    }
}

// RLS'yi etkinleştir
async function enableRLS(pool, tableName) {
    try {
        await pool.query(`ALTER TABLE "${tableName}" ENABLE ROW LEVEL SECURITY`);
        return true;
    } catch (error) {
        console.error(`❌ RLS etkinleştirme hatası (${tableName}):`, error.message);
        return false;
    }
}

// PostgreSQL array string'ini parse et (örn: "{role1,role2}" -> ["role1", "role2"])
function parsePostgreSQLArray(arrayString) {
    if (!arrayString) return [];

    // Eğer zaten array ise, olduğu gibi döndür
    if (Array.isArray(arrayString)) {
        return arrayString;
    }

    // String ise parse et
    if (typeof arrayString === 'string') {
        // PostgreSQL array formatı: {role1,role2} veya {role1,"role2"}
        const trimmed = arrayString.trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
            const content = trimmed.slice(1, -1);
            if (!content) return [];

            // Virgülle ayrılmış değerleri parse et
            const roles = [];
            let current = '';
            let inQuotes = false;

            for (let i = 0; i < content.length; i++) {
                const char = content[i];
                if (char === '"') {
                    inQuotes = !inQuotes;
                } else if (char === ',' && !inQuotes) {
                    if (current.trim()) {
                        roles.push(current.trim().replace(/^"|"$/g, ''));
                    }
                    current = '';
                } else {
                    current += char;
                }
            }

            if (current.trim()) {
                roles.push(current.trim().replace(/^"|"$/g, ''));
            }

            return roles;
        }

        // Tek bir role ise
        return [arrayString.trim()];
    }

    return [];
}

// Source'dan fonksiyon tanımlarını al
async function getSourceFunctions(pool, functionNames) {
    if (!functionNames || functionNames.length === 0) return [];

    const query = `
        SELECT 
            p.proname as function_name,
            pg_get_functiondef(p.oid) as function_definition,
            pg_get_function_identity_arguments(p.oid) as function_args
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
        AND p.proname = ANY($1)
    `;

    const client = await pool.connect();
    try {
        const result = await client.query(query, [functionNames]);
        return result.rows;
    } finally {
        client.release();
    }
}

// Destination'da fonksiyon var mı kontrol et (isim ve parametrelerle)
async function functionExists(pool, functionName, functionArgs = null) {
    let query = `
        SELECT COUNT(*) as count
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
        AND p.proname = $1
    `;
    const params = [functionName];

    if (functionArgs) {
        query += ` AND pg_get_function_identity_arguments(p.oid) = $2`;
        params.push(functionArgs);
    }

    const client = await pool.connect();
    try {
        const result = await client.query(query, params);
        return parseInt(result.rows[0].count) > 0;
    } finally {
        client.release();
    }
}

// Fonksiyonu destination'a kopyala
async function copyFunctionToDest(destPool, functionDef) {
    try {
        await destPool.query(functionDef);
        return true;
    } catch (error) {
        console.error(`❌ Fonksiyon kopyalama hatası:`, error.message);
        return false;
    }
}

// Policy ifadesindeki fonksiyon isimlerini bul
function extractFunctionNames(qual, withCheck) {
    const functionNames = new Set();
    const functionPattern = /\b([a-z_][a-z0-9_]*)\s*\(/gi;

    [qual, withCheck].forEach(expr => {
        if (expr) {
            const matches = expr.matchAll(functionPattern);
            for (const match of matches) {
                const funcName = match[1];
                // PostgreSQL built-in fonksiyonlarını hariç tut
                if (!['coalesce', 'nullif', 'greatest', 'least', 'now', 'current_timestamp',
                    'current_date', 'current_time', 'auth', 'uuid_generate', 'gen_random_uuid',
                    'array', 'json', 'jsonb', 'to_json', 'to_jsonb'].includes(funcName.toLowerCase())) {
                    functionNames.add(funcName);
                }
            }
        }
    });

    return Array.from(functionNames);
}

// Policy oluştur
async function createPolicy(pool, policy) {
    const { tablename, policyname, permissive, roles, cmd, qual, with_check } = policy;

    try {
        // Policy'nin zaten var olup olmadığını kontrol et (case-insensitive)
        const checkQuery = `
            SELECT COUNT(*) as count 
            FROM pg_policy pol
            JOIN pg_class c ON c.oid = pol.polrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' 
            AND LOWER(c.relname) = LOWER($1)
            AND LOWER(pol.polname) = LOWER($2)
        `;
        const checkResult = await pool.query(checkQuery, [tablename, policyname]);

        if (parseInt(checkResult.rows[0].count) > 0) {
            return { success: false, reason: 'Policy zaten mevcut', skipped: true };
        }

        // RLS'nin etkin olup olmadığını kontrol et
        const rlsEnabled = await checkRLSEnabled(pool, tablename);
        if (rlsEnabled === null) {
            return { success: false, reason: 'Tablo bulunamadı' };
        }

        if (!rlsEnabled) {
            const enabled = await enableRLS(pool, tablename);
            if (!enabled) {
                return { success: false, reason: 'RLS etkinleştirilemedi' };
            }
        }

        // Policy oluşturmadan önce tekrar kontrol et (race condition için)
        const doubleCheck = await pool.query(checkQuery, [tablename, policyname]);
        if (parseInt(doubleCheck.rows[0].count) > 0) {
            return { success: false, reason: 'Policy zaten mevcut (çakışma)', skipped: true };
        }

        // Policy oluştur
        let policyQuery = `CREATE POLICY "${policyname}" ON "${tablename}"`;

        // Permissive/Restrictive
        if (permissive === 'RESTRICTIVE') {
            policyQuery += ' AS RESTRICTIVE';
        }

        // Command (ALL, SELECT, INSERT, UPDATE, DELETE)
        if (cmd && cmd !== 'ALL') {
            policyQuery += ` FOR ${cmd}`;
        }

        // Roles - parse et (pg kütüphanesi genellikle array'e çevirir, ama yine de kontrol et)
        let parsedRoles = [];
        if (Array.isArray(roles)) {
            parsedRoles = roles;
        } else if (roles) {
            parsedRoles = parsePostgreSQLArray(roles);
        }

        if (parsedRoles.length > 0) {
            const roleList = parsedRoles.map(r => {
                const roleName = typeof r === 'string' ? r : String(r);
                return `"${roleName}"`;
            }).join(', ');
            policyQuery += ` TO ${roleList}`;
        } else {
            // Eğer roles yoksa, public kullan
            policyQuery += ' TO public';
        }

        // USING clause
        if (qual) {
            policyQuery += ` USING (${qual})`;
        }

        // WITH CHECK clause
        if (with_check) {
            policyQuery += ` WITH CHECK (${with_check})`;
        }

        await pool.query(policyQuery);

        return { success: true, reason: 'Policy başarıyla oluşturuldu' };
    } catch (error) {
        // Eğer hata "already exists" ise, bunu skipped olarak işaretle
        if (error.message && error.message.toLowerCase().includes('already exists')) {
            return { success: false, reason: 'Policy zaten mevcut', skipped: true };
        }
        return { success: false, reason: error.message };
    }
}

// Ana fonksiyon
async function syncRLSPolicies(specificTable = null) {
    database.setupGracefulShutdown();

    try {
        await database.initializeDatabases();
        console.log("🚀 Veritabanı bağlantıları kuruldu!");

        const sourcePool = database.getSourceConnection();
        const destPool = database.getDestConnection();

        if (!sourcePool || !destPool) {
            throw new Error("Veritabanı bağlantıları kurulamadı");
        }

        console.log("\n🔍 Source'daki RLS policy'leri sorgulanıyor...");
        const sourcePolicies = await getSourceRLSPolicies(sourcePool);

        if (sourcePolicies.length === 0) {
            console.log("ℹ️  Source'da RLS policy bulunamadı");
            await database.closeAllConnections();
            process.exit(0);
        }

        console.log(`✅ Source'da ${sourcePolicies.length} RLS policy bulundu`);

        // Belirli bir tablo için filtrele
        let policiesToSync = sourcePolicies;
        if (specificTable) {
            policiesToSync = sourcePolicies.filter(p =>
                p.tablename.toLowerCase() === specificTable.toLowerCase()
            );
            if (policiesToSync.length === 0) {
                console.log(`❌ '${specificTable}' tablosunda policy bulunamadı`);
                await database.closeAllConnections();
                process.exit(1);
            }
            console.log(`📋 '${specificTable}' tablosu için ${policiesToSync.length} policy bulundu`);
        }

        console.log("\n🔍 Destination'daki mevcut policy'ler kontrol ediliyor...");
        const destPolicies = await getDestRLSPolicies(destPool);
        console.log(`✅ Destination'da ${destPolicies.length} mevcut policy bulundu`);

        // Policy'leri karşılaştır ve eksik olanları bul
        const destPolicyMap = new Map();
        destPolicies.forEach(p => {
            const key = `${p.tablename.toLowerCase()}.${p.policyname.toLowerCase()}`;
            destPolicyMap.set(key, p);
        });

        const policiesToAdd = [];
        policiesToSync.forEach(sourcePolicy => {
            const key = `${sourcePolicy.tablename.toLowerCase()}.${sourcePolicy.policyname.toLowerCase()}`;
            if (!destPolicyMap.has(key)) {
                policiesToAdd.push(sourcePolicy);
            }
        });

        if (policiesToAdd.length === 0) {
            console.log("\n✅ Tüm policy'ler zaten destination'da mevcut!");
            await database.closeAllConnections();
            process.exit(0);
        }

        // Policy'lerde kullanılan fonksiyonları bul
        console.log("\n🔍 Policy'lerde kullanılan fonksiyonlar tespit ediliyor...");
        const allFunctionNames = new Set();
        policiesToAdd.forEach(policy => {
            const funcNames = extractFunctionNames(policy.qual, policy.with_check);
            funcNames.forEach(fn => allFunctionNames.add(fn));
        });

        if (allFunctionNames.size > 0) {
            console.log(`✅ ${allFunctionNames.size} farklı fonksiyon bulundu: ${Array.from(allFunctionNames).join(', ')}`);

            // Source'dan fonksiyon tanımlarını al
            const sourceFunctions = await getSourceFunctions(sourcePool, Array.from(allFunctionNames));
            console.log(`📋 Source'da ${sourceFunctions.length} fonksiyon tanımı bulundu`);

            // Destination'da eksik fonksiyonları kopyala
            if (sourceFunctions.length > 0) {
                console.log("\n🔧 Eksik fonksiyonlar destination'a kopyalanıyor...");
                let functionsCopied = 0;
                let functionsSkipped = 0;
                let functionsFailed = 0;

                for (const func of sourceFunctions) {
                    const exists = await functionExists(destPool, func.function_name, func.function_args);
                    if (exists) {
                        console.log(`   ⚠️  ${func.function_name}${func.function_args ? `(${func.function_args})` : ''}: Zaten mevcut, atlanıyor`);
                        functionsSkipped++;
                    } else {
                        console.log(`   🔧 ${func.function_name}${func.function_args ? `(${func.function_args})` : ''}: Kopyalanıyor...`);
                        const copied = await copyFunctionToDest(destPool, func.function_definition);
                        if (copied) {
                            console.log(`   ✅ ${func.function_name}${func.function_args ? `(${func.function_args})` : ''}: Başarıyla kopyalandı`);
                            functionsCopied++;
                        } else {
                            console.log(`   ❌ ${func.function_name}${func.function_args ? `(${func.function_args})` : ''}: Kopyalama başarısız`);
                            functionsFailed++;
                        }
                    }
                }

                console.log(`\n📊 Fonksiyon Özeti: ${functionsCopied} kopyalandı, ${functionsSkipped} atlandı, ${functionsFailed} başarısız`);
            }
        } else {
            console.log("ℹ️  Policy'lerde özel fonksiyon kullanılmıyor");
        }

        console.log(`\n📋 ${policiesToAdd.length} policy destination'a eklenecek:`);
        policiesToAdd.forEach((p, index) => {
            console.log(`   ${index + 1}. ${p.tablename}.${p.policyname} (${p.cmd || 'ALL'})`);
        });

        console.log("\n" + "=".repeat(80));
        console.log("🚀 Policy'ler ekleniyor...");
        console.log("=".repeat(80));

        const results = [];
        let successCount = 0;
        let skipCount = 0;
        let failCount = 0;

        for (const policy of policiesToAdd) {
            console.log(`\n📋 ${policy.tablename}.${policy.policyname} ekleniyor...`);
            const result = await createPolicy(destPool, policy);

            if (result.success) {
                console.log(`✅ ${policy.tablename}.${policy.policyname}: ${result.reason}`);
                successCount++;
            } else if (result.skipped) {
                console.log(`⚠️  ${policy.tablename}.${policy.policyname}: ${result.reason}`);
                skipCount++;
            } else {
                // Hata mesajını daha detaylı göster
                const errorMsg = result.reason;
                if (errorMsg.includes('does not exist') && errorMsg.includes('function')) {
                    const funcMatch = errorMsg.match(/function\s+([a-z_][a-z0-9_]*)\s*\(/i);
                    if (funcMatch) {
                        console.log(`❌ ${policy.tablename}.${policy.policyname}: ${errorMsg}`);
                        console.log(`   💡 İpucu: '${funcMatch[1]}' fonksiyonu destination'da bulunamadı. Fonksiyon kopyalama işlemi başarısız olmuş olabilir.`);
                    } else {
                        console.log(`❌ ${policy.tablename}.${policy.policyname}: ${errorMsg}`);
                    }
                } else {
                    console.log(`❌ ${policy.tablename}.${policy.policyname}: ${errorMsg}`);
                }
                failCount++;
            }

            results.push({
                table: policy.tablename,
                policy: policy.policyname,
                ...result
            });
        }

        // Özet
        console.log("\n" + "=".repeat(80));
        console.log("📊 ÖZET");
        console.log("=".repeat(80));
        console.log(`✅ Başarılı: ${successCount}/${policiesToAdd.length}`);
        console.log(`⚠️  Atlanan: ${skipCount}/${policiesToAdd.length}`);
        console.log(`❌ Başarısız: ${failCount}/${policiesToAdd.length}`);

        if (failCount > 0) {
            console.log("\n❌ Başarısız Policy'ler:");
            results.filter(r => !r.success && !r.skipped).forEach(r => {
                console.log(`   - ${r.table}.${r.policy}: ${r.reason}`);
            });
        }

        // Tablo bazında özet
        const tableSummary = new Map();
        policiesToAdd.forEach(p => {
            if (!tableSummary.has(p.tablename)) {
                tableSummary.set(p.tablename, { total: 0, success: 0, failed: 0, skipped: 0 });
            }
            const summary = tableSummary.get(p.tablename);
            summary.total++;
            const result = results.find(r => r.table === p.tablename && r.policy === p.policyname);
            if (result) {
                if (result.success) summary.success++;
                else if (result.skipped) summary.skipped++;
                else summary.failed++;
            }
        });

        if (tableSummary.size > 0) {
            console.log("\n📊 Tablo Bazında Özet:");
            console.log("-".repeat(60));
            tableSummary.forEach((summary, table) => {
                console.log(`   ${table}: ${summary.success}/${summary.total} başarılı, ${summary.skipped} atlandı, ${summary.failed} başarısız`);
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
const specificTable = process.argv[2];

if (specificTable) {
    console.log(`📋 '${specificTable}' tablosu için RLS policy'leri senkronize edilecek`);
} else {
    console.log("📋 Tüm tablolar için RLS policy'leri senkronize edilecek");
}

syncRLSPolicies(specificTable || null);

