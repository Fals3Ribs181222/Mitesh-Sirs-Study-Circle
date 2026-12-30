// Send WhatsApp: saves the marks, then messages students and parents.
import { grid } from './grid-state.js';
import { markRowAsSent, setRowLocked, updateSendCheckedBtn } from './grid-rows.js';

const user = window.auth.getUser();

// Students messaged at once. Each has up to 3 recipients (student, father, mother).
const SEND_CONCURRENCY = 4;
// sessionId -> student ids messaged since the page opened. Covers a message that
// goes out while the grid is reloading, after the sent list was read.
export const sentThisVisit = new Map();

// marks: [{ studentId, status }]. Saves every status in one request, then
// messages a few students at a time. Class details are captured up front, so
// opening another class while this runs can't mix the two up.
async function saveAndSendMany(marks, onProgress) {
    const sessionId = grid.sessionId;
    const base = { batch_name: grid.batchName, class_time: grid.time, date: grid.date };
    const studentIds = marks.map(m => m.studentId);
    const updatedAt = new Date().toISOString();

    const { error: saveErr } = await window.supabaseClient
        .from('attendance_v2')
        .upsert(marks.map(m => ({
            session_id: sessionId,
            student_id: m.studentId,
            status: m.status,
            updated_at: updatedAt,
        })), { onConflict: 'session_id, student_id' });
    if (saveErr) throw new Error('Failed to save attendance: ' + saveErr.message);

    const { data: profiles, error: profileErr } = await window.supabaseClient
        .from('profiles')
        .select('id, name, phone, father_name, father_phone, mother_name, mother_phone')
        .in('id', studentIds);
    if (profileErr) throw new Error('Failed to load phone numbers: ' + profileErr.message);
    const profileById = new Map((profiles || []).map(p => [p.id, p]));

    let sent = 0, failed = 0;
    const sendOne = async ({ studentId, status }) => {
        const profile = profileById.get(studentId);
        const recipients = profile ? window.whatsapp.resolveRecipients(profile, 'both') : [];
        if (!recipients.length) return false;
        try {
            const result = await window.whatsapp.send({
                type: 'attendance',
                recipients,
                payload: { ...base, status, student_name: profile.name },
                sentBy: user.id,
                sessionId,
            });
            return result.sent > 0; // nobody reached: leave the row unsent so it can be retried
        } catch (err) {
            console.error('Attendance message failed:', err);
            return false;
        }
    };

    const queue = [...marks];
    const worker = async () => {
        while (queue.length) {
            const mark = queue.shift();
            if (await sendOne(mark)) {
                sent++;
                if (!sentThisVisit.has(sessionId)) sentThisVisit.set(sessionId, new Set());
                sentThisVisit.get(sessionId).add(mark.studentId);
                if (grid.sessionId === sessionId) markRowAsSent(mark.studentId);
            } else {
                failed++;
            }
            onProgress(sent + failed);
        }
    };
    await Promise.all(Array.from({ length: Math.min(SEND_CONCURRENCY, marks.length) }, worker));
    return { sent, failed };
}

// Sends to every marked student who has not been messaged yet
export function initSend() {
    const btnSendChecked = document.getElementById('btnSendChecked');
    if (btnSendChecked) {
        btnSendChecked.addEventListener('click', async () => {
            if (grid.sending) return;
            const marks = [...document.querySelectorAll('#attendanceTableBody tr.att-row:not(.att-row--sent)')]
                .map(row => ({
                    studentId: row.dataset.student,
                    status: row.querySelector('input[type="radio"]:checked')?.value,
                }))
                .filter(m => m.status && m.status !== 'unmarked');
            if (!marks.length) return;

            const statusEl = document.getElementById('sendCheckedStatus');
            const total = marks.length;
            const showProgress = done => {
                btnSendChecked.innerHTML = `<i class="ri-loader-4-line"></i> Sending ${done}/${total}...`;
            };

            grid.sending = true;
            btnSendChecked.disabled = true;
            if (statusEl) statusEl.style.display = 'none';
            marks.forEach(m => setRowLocked(m.studentId, true));
            showProgress(0);

            let message, isError;
            try {
                const { sent, failed } = await saveAndSendMany(marks, showProgress);
                message = `WhatsApp: ${sent} sent${failed > 0 ? `, ${failed} failed` : ''}`;
                isError = failed > 0;
            } catch (err) {
                message = err.message;
                isError = true;
            } finally {
                grid.sending = false;
                marks.forEach(m => setRowLocked(m.studentId, false));
                updateSendCheckedBtn();
            }

            if (statusEl) {
                statusEl.textContent = message;
                statusEl.className = isError ? 'status status--error' : 'status status--success';
                statusEl.style.display = 'block';
                setTimeout(() => statusEl.style.display = 'none', 4000);
            }
        });
    }
}
