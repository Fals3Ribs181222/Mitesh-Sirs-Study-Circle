// js/dashboard/student-detail-whatsapp-log.js
// Renders the WhatsApp message history for a student.

export async function loadWhatsappLog(studentId) {
    const container = document.getElementById('sdWhatsappLog');
    if (!container) return;

    try {
        const { data, error } = await window.supabaseClient
            .from('whatsapp_log')
            .select('*')
            .eq('student_id', studentId)
            .order('sent_at', { ascending: false })
            .limit(15);

        if (error) throw error;

        if (!data || data.length === 0) {
            container.innerHTML = '<p style="color:var(--text-muted);font-size:0.9rem;">No messages sent to this student yet.</p>';
            return;
        }

        const typeMeta = {
            report: { icon: 'ri-bar-chart-2-line', label: 'Progress Report', color: 'var(--primary)' },
            attendance: { icon: 'ri-checkbox-circle-line', label: 'Attendance', color: 'var(--secondary)' },
        };

        container.innerHTML = `<div style="max-height:280px;overflow-y:auto;">${data.map(log => {
            const date = new Date(log.sent_at).toLocaleString('en-IN', {
                day: 'numeric', month: 'short', year: 'numeric',
                hour: '2-digit', minute: '2-digit',
            });
            const meta = typeMeta[log.message_type] || { icon: 'ri-message-2-line', label: 'Message', color: 'var(--text-muted)' };
            return `
                <div style="display:flex;align-items:flex-start;gap:0.65rem;padding:0.6rem 0;border-bottom:1px solid var(--border-light);">
                    <i class="${meta.icon}" style="flex-shrink:0;font-size:1rem;color:${meta.color};margin-top:2px;"></i>
                    <div style="flex:1;min-width:0;">
                        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:0.5rem;">
                            <span style="font-size:0.85rem;font-weight:600;color:var(--text-main);">${meta.label}</span>
                            <span style="font-size:0.75rem;color:var(--text-muted);white-space:nowrap;">${date}</span>
                        </div>
                        ${log.preview
                    ? `<div style="font-size:0.8rem;color:var(--text-muted);margin-top:2px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;">${DOMPurify.sanitize(log.preview)}…</div>`
                    : ''}
                    </div>
                </div>
            `;
        }).join('')}</div>`;

    } catch (err) {
        container.innerHTML = '<p style="color:var(--text-muted);font-size:0.9rem;">Could not load history.</p>';
        console.error('WA log fetch error:', err);
    }
}
