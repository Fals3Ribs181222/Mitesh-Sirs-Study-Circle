let fullAttendanceLog = [];
let attendanceFilter = 'all';
let currentStudent = null;

const BUCKET_LABELS = { regular: 'Regular', open: 'Open Class', transfer: 'Batch Transfer' };
const STATUS_LABELS = { present: 'Present', absent: 'Absent', late: 'Late', not_marked: 'Unmarked' };
const STATUS_FILTERS = [
    { key: 'all', label: 'All' },
    { key: 'present', label: 'Present' },
    { key: 'absent', label: 'Absent' },
    { key: 'late', label: 'Late' },
    { key: 'not_marked', label: 'Unmarked' },
];

// class in one of my batches → regular; class without batch → open; class of another batch → transfer (makeup)
function classify(classBatchId, myBatches) {
    if (!classBatchId) return 'open';
    return myBatches.has(classBatchId) ? 'regular' : 'transfer';
}

function render() {
    const statsEl = document.getElementById('ahStats');
    const filtersEl = document.getElementById('ahFilters');
    const body = document.getElementById('ahBody');

    const present = fullAttendanceLog.filter(r => r.status === 'present').length;
    const absent = fullAttendanceLog.filter(r => r.status === 'absent').length;
    const late = fullAttendanceLog.filter(r => r.status === 'late').length;
    const marked = present + absent + late;
    const rate = marked > 0 ? Math.round(((present + late) / marked) * 100) : 0;

    statsEl.innerHTML = `
        <div class="att-history-stat"><div class="att-history-stat__value">${fullAttendanceLog.length}</div><div class="att-history-stat__label">Classes</div></div>
        <div class="att-history-stat"><div class="att-history-stat__value" style="color:var(--secondary);">${present}</div><div class="att-history-stat__label">Present</div></div>
        <div class="att-history-stat"><div class="att-history-stat__value" style="color:var(--cadmium-red);">${absent}</div><div class="att-history-stat__label">Absent</div></div>
        <div class="att-history-stat"><div class="att-history-stat__value" style="color:var(--amber);">${late}</div><div class="att-history-stat__label">Late</div></div>
        <div class="att-history-stat"><div class="att-history-stat__value">${rate}%</div><div class="att-history-stat__label">Rate</div></div>`;

    filtersEl.innerHTML = STATUS_FILTERS.map(f =>
        `<button type="button" class="att-filter-chip${attendanceFilter === f.key ? ' att-filter-chip--active' : ''}" data-filter="${f.key}">${f.label}</button>`
    ).join('');

    const rows = attendanceFilter === 'all' ? fullAttendanceLog : fullAttendanceLog.filter(r => r.status === attendanceFilter);

    if (rows.length === 0) {
        body.innerHTML = `<tr><td colspan="3" class="student-detail__empty">No ${attendanceFilter === 'all' ? 'attendance records' : STATUS_LABELS[attendanceFilter].toLowerCase() + ' records'} yet.</td></tr>`;
        return;
    }

    let lastMonth = '';
    const html = [];
    rows.forEach(row => {
        const d = new Date(row.date);
        const monthKey = `${window.MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
        if (monthKey !== lastMonth) {
            html.push(`<tr class="att-month-divider"><td colspan="3">${monthKey}</td></tr>`);
            lastMonth = monthKey;
        }
        const dateStr = `${window.DAYS[d.getDay()]} ${d.getDate()}`;
        const classLabel = row.classTitle || row.batchName || '-';
        html.push(`<tr class="data-table__row">
            <td class="data-table__td">${window.esc(dateStr)}</td>
            <td class="data-table__td--main">${window.esc(classLabel)}<span class="att-class-type">${window.esc(BUCKET_LABELS[row.bucket] || '')}</span></td>
            <td class="data-table__td"><span class="att-status-pill att-status-pill--${row.status}"><span class="att-status-pill__dot"></span>${STATUS_LABELS[row.status] || row.status}</span></td>
        </tr>`);
    });
    body.innerHTML = html.join('');
}

export async function init() {
    let student = window._pendingStudent;

    if (!student && window._pendingIdentifier) {
        const { data } = await window.supabaseClient
            .from('profiles')
            .select('*')
            .eq('username', window._pendingIdentifier)
            .eq('role', 'student')
            .single();
        if (data) student = data;
        window._pendingIdentifier = null;
    }

    if (!student) {
        window.loadPage('page-students', '');
        return;
    }

    currentStudent = student;
    fullAttendanceLog = [];
    attendanceFilter = 'all';

    if (student.username) {
        history.replaceState(null, '', `${location.search}#students#attendance_history@${student.username}`);
    }

    document.getElementById('ahStudentMeta').textContent = `${student.name || 'Unknown'} · @${student.username || '-'}`;

    document.getElementById('btnBackToProfile').addEventListener('click', () => {
        window._pendingStudent = currentStudent;
        window.loadPage('page-students', 'profile');
    });

    document.getElementById('ahFilters').addEventListener('click', (e) => {
        const chip = e.target.closest('[data-filter]');
        if (!chip) return;
        attendanceFilter = chip.dataset.filter;
        render();
    });

    if (!window.supabaseClient) return;

    try {
        const [{ data: batchLinks }, { data: v2Data, error: v2Err }] = await Promise.all([
            window.supabaseClient.from('batch_students').select('batch_id').eq('student_id', student.id),
            window.supabaseClient.from('attendance_v2').select('status, class_sessions(session_date, classes(title, type, batch_id, batches(name)))').eq('student_id', student.id),
        ]);
        if (v2Err) console.error('attendance_v2 fetch failed:', v2Err);

        const myBatches = new Set((batchLinks || []).map(b => b.batch_id));

        (v2Data || []).forEach(r => {
            const date = r.class_sessions?.session_date;
            if (!date) return;
            fullAttendanceLog.push({
                date,
                status: r.status === 'unmarked' ? 'not_marked' : r.status,
                bucket: classify(r.class_sessions?.classes?.batch_id, myBatches),
                classTitle: r.class_sessions?.classes?.title || '',
                batchName: r.class_sessions?.classes?.batches?.name || '',
            });
        });
        fullAttendanceLog.sort((a, b) => b.date.localeCompare(a.date));
    } catch (err) {
        console.error('Attendance fetch error:', err);
    }

    render();
}
