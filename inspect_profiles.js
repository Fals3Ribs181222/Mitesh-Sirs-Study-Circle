try { process.loadEnvFile(); } catch {}
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;

async function main() {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?limit=5`, {
        headers: {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        }
    });
    
    if (!res.ok) {
        console.error("Failed to fetch from supabase", await res.text());
        return;
    }
    const profiles = await res.json();
    console.log(JSON.stringify(profiles, null, 2));

    const resCount = await fetch(`${SUPABASE_URL}/rest/v1/profiles?select=id`, {
        headers: {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`
        }
    });
    const profilesCount = await resCount.json();
    console.log(`Total profiles: ${profilesCount.length}`);
}

main();
