const database = require("./database");

// Get table name from command line arguments
const tableName = process.argv[2];
const policyName = process.argv[3] || `enable_all_${process.argv[2]}`;
const policyType = process.argv[4] || 'ALL'; // ALL, SELECT, INSERT, UPDATE, DELETE

if (!tableName) {
    console.log("❌ Tablo adı belirtilmedi!");
    console.log("📋 Kullanım: npm run addrls <tablo_adi> [policy_name] [policy_type]");
    console.log("📋 Örnek: npm run addrls products");
    console.log("📋 Örnek: npm run addrls users user_policy SELECT");
    console.log("📋 Policy Types: ALL, SELECT, INSERT, UPDATE, DELETE");
    console.log("\n📊 Mevcut tabloları görmek için: npm run tables");
    process.exit(1);
}

// Setup graceful shutdown
database.setupGracefulShutdown();

// Function to check if RLS is enabled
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
        console.error("❌ RLS kontrolü hatası:", error.message);
        return null;
    }
}

// Function to check if policy already exists
async function checkPolicyExists(pool, tableName, policyName) {
    try {
        const result = await pool.query(`
            SELECT COUNT(*) as count 
            FROM pg_policies 
            WHERE schemaname = 'public' 
            AND tablename = $1 
            AND policyname = $2
        `, [tableName.toLowerCase(), policyName.toLowerCase()]);
        return parseInt(result.rows[0].count) > 0;
    } catch (error) {
        console.error("❌ Policy varlık kontrolü hatası:", error.message);
        return false;
    }
}

// Function to enable RLS and add policy
async function addRLSToDest(pool, tableName, policyName, policyType) {
    try {
        console.log(`\n🔍 ${tableName} tablosu kontrol ediliyor...`);

        // Check if table exists
        const tableExists = await pool.query(`
            SELECT COUNT(*) as count 
            FROM information_schema.tables 
            WHERE table_schema = 'public' 
            AND table_name = $1
        `, [tableName.toLowerCase()]);

        if (parseInt(tableExists.rows[0].count) === 0) {
            console.log(`❌ ${tableName}: Tablo Destination'de bulunamadı`);
            return { success: false, reason: 'Tablo bulunamadı' };
        }

        // Check if RLS is enabled
        const rlsEnabled = await checkRLSEnabled(pool, tableName);
        if (rlsEnabled === null) {
            return { success: false, reason: 'Tablo kontrolü başarısız' };
        }

        if (!rlsEnabled) {
            console.log(`🔧 ${tableName}: RLS etkinleştiriliyor...`);
            await pool.query(`ALTER TABLE "${tableName.toLowerCase()}" ENABLE ROW LEVEL SECURITY`);
            console.log(`✅ ${tableName}: RLS etkinleştirildi`);
        } else {
            console.log(`✅ ${tableName}: RLS zaten etkin`);
        }

        // Check if policy already exists
        const policyExists = await checkPolicyExists(pool, tableName, policyName);
        if (policyExists) {
            console.log(`⚠️ ${tableName}: Policy '${policyName}' zaten mevcut`);
            return { success: true, reason: 'Policy zaten mevcut', policyName };
        }

        // Build CREATE POLICY statement
        // Default: Allow all operations for authenticated users
        const policyQuery = `
            CREATE POLICY "${policyName}" ON "${tableName.toLowerCase()}"
            FOR ${policyType}
            TO authenticated
            USING (true)
            WITH CHECK (true)
        `;

        console.log(`🔧 ${tableName} için CREATE POLICY komutu hazırlandı:`);
        console.log(`   ${policyQuery.trim()}`);

        console.log(`⚡ ${tableName} tablosuna Policy ekleniyor...`);
        await pool.query(policyQuery);

        console.log(`✅ ${tableName}: Policy '${policyName}' başarıyla eklendi!`);
        console.log(`   📋 Policy Type: ${policyType}`);
        console.log(`   👤 Role: authenticated`);

        return { success: true, reason: 'Policy başarıyla eklendi', policyName, policyType };

    } catch (error) {
        console.log(`❌ ${tableName}: ${error.message}`);
        return { success: false, reason: error.message };
    }
}

// Main function
(async () => {
    console.log("🔄 Destination veritabanı bağlantısı kuruluyor...");

    try {
        // Initialize Destination connection
        const destInit = await database.initializeDestinationDatabase();
        if (!destInit.destination) {
            console.log("❌ Destination bağlantısı kurulamadı.");
            await database.closeAllConnections();
            process.exit(1);
        }

        console.log("✅ Destination bağlantısı başarılı!");
        console.log("=".repeat(80));

        // Get Destination connection
        const destPool = database.getDestConnection();

        console.log(`\n🎯 ${tableName} tablosuna RLS Policy ekleniyor...`);
        console.log("=".repeat(80));

        const result = await addRLSToDest(destPool, tableName, policyName, policyType);

        // Summary
        console.log("\n📊 ÖZET");
        console.log("=".repeat(80));
        console.log(`📋 Tablo: ${tableName}`);
        console.log(`🔑 Policy Adı: ${policyName}`);
        console.log(`📋 Policy Type: ${policyType}`);
        console.log(`🎯 Durum: ${result.success ? '✅ BAŞARILI' : '❌ BAŞARISIZ'}`);
        console.log(`💬 Açıklama: ${result.reason}`);

        if (result.success) {
            console.log(`\n🎉 ${tableName} tablosuna RLS Policy başarıyla eklendi!`);
            console.log(`\n💡 Not: Policy varsayılan olarak 'authenticated' role için tüm işlemlere izin verir.`);
            console.log(`   Daha detaylı politika için Supabase Dashboard'u kullanabilirsiniz.`);
        } else {
            console.log(`\n❌ ${tableName} tablosuna RLS Policy eklenemedi!`);
        }

    } catch (error) {
        console.error("❌ RLS Policy ekleme sırasında hata:", error.message);
        process.exit(1);
    }

    // Close connections
    await database.closeAllConnections();
    process.exit(0);

})().catch(error => {
    console.error("❌ Veritabanı başlatma hatası:", error);
    process.exit(1);
});

