import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async () => {
    const supabase = createClient(
        Deno.env.get('SUPABASE_URL')!,
        Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Today's date in IST (UTC+5:30)
    const now = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const today = now.toISOString().slice(0, 10);
    const todayDow = now.getUTCDay(); // 0=Sun … 6=Sat

    // All regular classes scheduled for today's day-of-week
    const { data: classes, error: classErr } = await supabase
        .from('classes')
        .select('id')
        .eq('type', 'regular')
        .eq('day_of_week', todayDow);

    if (classErr) {
        return new Response(JSON.stringify({ error: classErr.message }), { status: 500 });
    }

    if (!classes || classes.length === 0) {
        return new Response(JSON.stringify({ created: 0, date: today }));
    }

    const rows = classes.map(c => ({ class_id: c.id, session_date: today }));

    const { data, error: insertErr } = await supabase
        .from('class_sessions')
        .insert(rows)
        .select('id');

    if (insertErr && !insertErr.message.includes('duplicate')) {
        return new Response(JSON.stringify({ error: insertErr.message }), { status: 500 });
    }

    return new Response(JSON.stringify({ created: data?.length ?? 0, date: today }));
});
