try { process.loadEnvFile(); } catch {}

const url = `${process.env.SUPABASE_URL}/functions/v1/generate-report`;

const headers = {
    'Authorization': `Bearer ${process.env.SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json'
};

const body = JSON.stringify({
    student: { name: "Test", grade: "12th", subjects: "Math" },
    attendance: { total: 10, present: 10, absent: 0, late: 0, rate: 100 },
    batches: [],
    marks: []
});

async function run() {
    try {
        const res = await fetch(url, { method: 'POST', headers, body });
        const text = await res.text();
        console.log(`Status: ${res.status}`);
        console.log(`Response: ${text}`);
    } catch (e) {
        console.error(e);
    }
}
run();
