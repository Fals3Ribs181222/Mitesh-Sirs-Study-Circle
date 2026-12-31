// The attendance grid for one class: loads the roster and saves the marks.
// Its parts: grid-rows.js (table), grid-send.js (WhatsApp), grid-guests.js (guests).
import { grid } from './grid-state.js';
import { studentRowHtml, markRowAsSent, resetSendCheckedBtn, updateAttendanceSummary, updateSendCheckedBtn } from './grid-rows.js';
import { fetchTodaysGuests, initGuests, renderGuests } from './grid-guests.js';
import { initSend, sentThisVisit } from './grid-send.js';

let gridLoadId = 0;

export function getCurrentSessionId() {
    return grid.sessionId;
}

const byName = (a, b) => (a.name || '').localeCompare(b.name || '');

// Batch members, or every student of the grade for a batchless class (e.g. a test).
async function fetchRoster(batchId, grade) {
    if (batchId) {
        const res = await window.api.get('batch_students', { batch_id: batchId }, '*, profiles:student_id(id, name)');
        if (!res.success) return { students: [], error: res.error };
        return { students: res.data.map(m => m.profiles).filter(Boolean).sort(byName) };
    }
    if (!grade) return { students: [] };
    const res = await window.api.get('profiles', { role: 'student', grade }, 'id, name');
    return { students: (res.data || []).sort(byName) };
}

// The session row for this class on this date (created if missing), with its
// saved attendance and the students already messaged.
async function fetchSession(classId, dateStr) {
    const findSession = () => window.supabaseClient
        .from('class_sessions')
        .select('id')
        .eq('class_id', classId)
        .eq('session_date', dateStr)
        .maybeSingle();

    // A daily job creates most sessions, so look before inserting
    let { data, error } = await findSession();
    if (!data) {
        // Insert with minimal return to avoid PostgREST RLS read-back 409
        await window.supabaseClient
            .from('class_sessions')
            .insert({ class_id: classId, session_date: dateStr });
        ({ data, error } = await findSession());
    }
    if (error) console.warn('[session select]', error.message, error.code);
    if (!data) return { id: null, attendance: [], sentIds: new Set() };

    const [attRes, sentRes] = await Promise.all([
        window.supabaseClient
            .from('attendance_v2')
            .select('student_id, status')
            .eq('session_id', data.id),
        window.supabaseClient
            .from('whatsapp_log')
            .select('student_id')
            .eq('message_type', 'attendance')
            .eq('session_id', data.id),
    ]);
    if (attRes.error) console.error('attendance_v2 fetch failed:', attRes.error);
    return {
        id: data.id,
        error: attRes.error?.message,
        attendance: attRes.data || [],
        sentIds: new Set((sentRes.data || []).map(r => r.student_id)),
    };
}

// args: { classId, batchId, title, batchName, time, sessionDate, grade }
export async function openAttendanceGrid(args) {
    const { classId, title, batchName, time, sessionDate, grade } = args;
    const batchId = args.batchId || null;
    grid.classId = classId;
    grid.batchId = batchId;
    grid.batchName = batchName;
    grid.grade = grade || null;
    grid.time = time;

    document.getElementById('attendanceClassName').textContent = title;
    document.getElementById('attendanceClassMeta').textContent = `${batchName} • ${time}`;

    const tbody = document.getElementById('attendanceTableBody');
    tbody.innerHTML = '<tr><td colspan="2" class="loading-text">Loading roster...</td></tr>';
    document.getElementById('attendanceSaveStatus').style.display = 'none';
    resetSendCheckedBtn();

    // Load everything together. Only attendance and sent messages need the
    // session id first, so they follow it instead of holding up the roster.
    const loadId = ++gridLoadId;
    const dateStr = sessionDate || new Date().toISOString().split('T')[0];
    grid.date = dateStr;
    grid.sessionId = null;

    const [roster, guests, session] = await Promise.all([
        fetchRoster(batchId, grid.grade),
        fetchTodaysGuests(batchId, classId),
        fetchSession(classId, dateStr),
    ]);
    // Another class was opened, or the grid was closed, while this was loading
    if (loadId !== gridLoadId || !tbody.isConnected) return;
    grid.sessionId = session.id;

    // Without the saved attendance the roster would look unmarked, and saving would wipe it
    const loadError = roster.error || session.error;
    if (loadError) {
        tbody.innerHTML = `<tr><td colspan="2" class="loading-text status--error">Error: ${loadError}</td></tr>`;
        return;
    }
    const students = roster.students;
    if (batchId && students.length === 0) {
        tbody.innerHTML = '<tr><td colspan="2" class="loading-text">No students enrolled in this batch.</td></tr>';
        return;
    }

    const statusMap = {};
    session.attendance.forEach(a => {
        if (a.status !== 'unmarked') statusMap[a.student_id] = a.status;
    });

    tbody.innerHTML = students.map(s => studentRowHtml(s, statusMap[s.id])).join('');

    renderGuests(tbody, guests, statusMap);
    updateAttendanceSummary();
    session.sentIds.forEach(id => markRowAsSent(id));
    sentThisVisit.get(session.id)?.forEach(id => markRowAsSent(id));
    updateSendCheckedBtn();
}

// Deep-link entry point: resolve a session id back into the class/batch args
// openAttendanceGrid() needs, then render the grid. Returns false if not found.
export async function openAttendanceGridBySessionId(sessionId) {
    const { data, error } = await window.supabaseClient
        .from('class_sessions')
        .select('id, session_date, classes(*, batches(*))')
        .eq('id', sessionId)
        .single();
    if (error || !data || !data.classes) return false;

    const c = data.classes;
    await openAttendanceGrid({
        classId: c.id,
        batchId: c.batch_id ?? null,
        title: c.title,
        batchName: c.batches?.name || 'Open Class',
        time: (c.start_time || '').substring(0, 5),
        sessionDate: data.session_date,
        grade: c.grade || c.batches?.grade || null,
    });
    return true;
}

export function initGridView() {
    // Auto-update send button count and summary when any radio changes
    const tbody = document.getElementById('attendanceTableBody');
    if (tbody) {
        tbody.addEventListener('change', (e) => {
            if (e.target.type === 'radio') {
                updateSendCheckedBtn();
                updateAttendanceSummary();
            }
        });
    }

    initSend();
    initGuests();

    document.getElementById('btnMarkAllPresent')?.addEventListener('click', () => {
        // Students already messaged (or being messaged) are locked: leave their mark alone
        document.querySelectorAll('#attendanceTableBody input[value="present"]:not(:disabled)').forEach(r => r.checked = true);
        updateSendCheckedBtn();
        updateAttendanceSummary();
    });

    const btnSaveAttendance = document.getElementById('btnSaveAttendance');
    if (btnSaveAttendance) {
        btnSaveAttendance.addEventListener('click', async () => {
            if (!grid.classId || !grid.sessionId) return;

            btnSaveAttendance.disabled = true;
            btnSaveAttendance.textContent = 'Saving...';

            const statusText = document.getElementById('attendanceSaveStatus');
            statusText.style.display = 'none';

            const studentRadios = document.querySelectorAll('#attendanceTableBody input[type="radio"]:checked');

            const records = Array.from(studentRadios).map(r => ({
                session_id: grid.sessionId,
                student_id: r.getAttribute('data-student'),
                status: r.value,
                updated_at: new Date().toISOString(),
            }));

            const { error } = await window.supabaseClient
                .from('attendance_v2')
                .upsert(records, { onConflict: 'session_id, student_id' })
                .select();

            btnSaveAttendance.disabled = false;
            btnSaveAttendance.textContent = 'Save Attendance';

            if (!error) {
                statusText.textContent = 'Attendance saved!';
                statusText.className = 'status status--success';
                statusText.style.display = 'block';
                setTimeout(() => statusText.style.display = 'none', 3000);
            } else {
                statusText.textContent = 'Failed to save: ' + error.message;
                statusText.className = 'status status--error';
                statusText.style.display = 'block';
            }
        });
    }
}
