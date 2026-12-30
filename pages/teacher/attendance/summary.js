let currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

function fmt(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function daysInMonth(monthDate) {
    const count = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
    return Array.from({ length: count }, (_, i) => new Date(monthDate.getFullYear(), monthDate.getMonth(), i + 1));
}

function monthRange(monthDate) {
    const days = daysInMonth(monthDate);
    return { start: fmt(days[0]), end: fmt(days[days.length - 1]) };
}

function updateMonthLabel() {
    document.getElementById('asMonthLabel').textContent =
        `${window.MONTH_NAMES[currentMonth.getMonth()]} ${currentMonth.getFullYear()}`;
}

let registerLoadId = 0;

async function loadRegister() {
    const loadId = ++registerLoadId;
    const body = document.getElementById('asRegisterBody');
    const table = document.getElementById('asRegisterTable');
    const theadRow = table.querySelector('thead tr');
    const grade = window.getActiveGrade ? window.getActiveGrade() : null;

    if (!grade) {
        theadRow.innerHTML = '<th class="att-reg-name-head">Student</th>';
        body.innerHTML = '<tr><td class="loading-text" style="padding:1.5rem;">Pick a grade to view its register.</td></tr>';
        return;
    }

    body.innerHTML = '<tr><td class="loading-text" style="padding:1.5rem;">Loading register...</td></tr>';

    try {
        const { start, end } = monthRange(currentMonth);
        const days = daysInMonth(currentMonth);

        // Load it all together, then narrow to this grade below. These tables
        // are small, and it saves waiting for each lookup in turn.
        const [
            { data: studentsData }, { data: batches }, { data: allClasses },
            { data: allBatchStudents }, { data: allTransfers }, { data: allSessions, error: sessErr },
        ] = await Promise.all([
            window.supabaseClient.from('profiles').select('id, name').eq('role', 'student').eq('grade', grade).order('name'),
            window.supabaseClient.from('batches').select('id, name').eq('grade', grade).order('name'),
            window.supabaseClient.from('classes').select('id, batch_id, type, day_of_week, class_date, grade'),
            window.supabaseClient.from('batch_students').select('batch_id, student_id'),
            window.supabaseClient.from('batch_transfers').select('student_id, to_batch_id, transfer_date, reason')
                .like('reason', 'classId:%')
                .gte('transfer_date', start).lte('transfer_date', end),
            window.supabaseClient.from('class_sessions').select('id, class_id, session_date')
                .gte('session_date', start).lte('session_date', end),
        ]);
        if (loadId !== registerLoadId) return; // the month or grade changed while loading
        if (sessErr) console.error('class_sessions fetch failed:', sessErr);

        const students = studentsData || [];
        const batchIds = new Set((batches || []).map(b => b.id));
        const batchNameMap = {};
        (batches || []).forEach(b => { batchNameMap[b.id] = b.name; });

        if (students.length === 0) {
            theadRow.innerHTML = '<th class="att-reg-name-head">Student</th>';
            body.innerHTML = '<tr><td class="loading-text" style="padding:1.5rem;">No students in this grade.</td></tr>';
            return;
        }

        theadRow.innerHTML = '<th class="att-reg-name-head">Student</th>' + days.map(d => `
            <th title="${d.toLocaleDateString('en-IN')}">
                <span class="att-reg-weekday">${window.DAYS[d.getDay()]}</span>
                <span class="att-reg-daynum">${d.getDate()}</span>
            </th>`).join('');

        // Batchless "open" classes are scheduled for the whole grade, not tied to any one batch.
        const openClasses = (allClasses || []).filter(c => !c.batch_id && c.grade === grade);
        const classes = [...(allClasses || []).filter(c => batchIds.has(c.batch_id)), ...openClasses];
        const batchStudents = (allBatchStudents || []).filter(bs => batchIds.has(bs.batch_id));
        const guestTransfers = (allTransfers || []).filter(t => batchIds.has(t.to_batch_id));
        const openClassIds = new Set(openClasses.map(c => c.id));

        const classBatchMap = {};
        classes.forEach(c => { classBatchMap[c.id] = c.batch_id; });
        const classIds = new Set(classes.map(c => c.id));

        // date_batchId -> true — every calendar day a class is actually scheduled to occur
        // (regular = weekly by day_of_week, extra = one-off by class_date), regardless of
        // whether a class_sessions row has been created for it yet.
        const scheduledDateBatch = new Set();
        // date -> true, for batchless open classes (apply to every student in the grade).
        const scheduledDateOpen = new Set();
        classes.forEach(c => {
            const dates = [];
            if (c.type === 'extra') {
                if (c.class_date && c.class_date >= start && c.class_date <= end) dates.push(c.class_date);
            } else {
                days.forEach(d => { if (d.getDay() === c.day_of_week) dates.push(fmt(d)); });
            }
            dates.forEach(dateStr => {
                if (c.batch_id) scheduledDateBatch.add(`${dateStr}_${c.batch_id}`);
                else scheduledDateOpen.add(dateStr);
            });
        });

        const sessions = (allSessions || []).filter(s => classIds.has(s.class_id));

        // studentId -> batchId set (regular roster membership)
        const studentBatches = {};
        batchStudents.forEach(bs => {
            (studentBatches[bs.student_id] ||= new Set()).add(bs.batch_id);
        });

        // studentId -> date set (one-off guest attendance)
        const guestDates = {};
        guestTransfers.forEach(t => {
            (guestDates[t.student_id] ||= new Set()).add(t.transfer_date);
        });

        // date_batchId -> sessionId (only present once a session row has actually been created)
        const sessionByDateBatch = {};
        // date -> sessionId, for batchless open class sessions
        const sessionByDateOpen = {};
        sessions.forEach(s => {
            if (openClassIds.has(s.class_id)) {
                sessionByDateOpen[s.session_date] = s.id;
            } else {
                const batchId = classBatchMap[s.class_id];
                sessionByDateBatch[`${s.session_date}_${batchId}`] = s.id;
            }
        });

        const sessionIds = sessions.map(s => s.id);
        let attData = [];
        if (sessionIds.length > 0) {
            const { data, error: attErr } = await window.supabaseClient
                .from('attendance_v2')
                .select('session_id, student_id, status')
                .in('session_id', sessionIds);
            if (attErr) console.error('attendance_v2 fetch failed:', attErr);
            attData = data || [];
            if (loadId !== registerLoadId) return;
        }
        const statusMap = {};
        attData.forEach(a => { statusMap[`${a.session_id}_${a.student_id}`] = a.status; });

        // Group students by their first (alphabetically-lowest-named) batch; unbatched go last.
        const groups = {};
        students.forEach(st => {
            const myBatches = [...(studentBatches[st.id] || [])];
            const batchNames = myBatches.map(id => batchNameMap[id]).filter(Boolean).sort();
            const groupName = batchNames[0] || null;
            (groups[groupName] ||= []).push(st);
        });
        const groupNames = Object.keys(groups).filter(g => g !== 'null').sort();
        if (groups['null']) groupNames.push('null');

        const renderRow = (st) => {
            const myBatches = studentBatches[st.id] || new Set();
            const myGuestDates = guestDates[st.id] || new Set();

            const cells = days.map(d => {
                const dateStr = fmt(d);
                let sessionId = null;
                let isClassDay = false;
                for (const batchId of myBatches) {
                    if (scheduledDateBatch.has(`${dateStr}_${batchId}`)) isClassDay = true;
                    const sid = sessionByDateBatch[`${dateStr}_${batchId}`];
                    if (sid) { sessionId = sid; break; }
                }
                if (scheduledDateOpen.has(dateStr)) {
                    isClassDay = true;
                    if (!sessionId) sessionId = sessionByDateOpen[dateStr] || null;
                }
                if (myGuestDates.has(dateStr)) {
                    isClassDay = true;
                    if (!sessionId) sessionId = sessions.find(s => s.session_date === dateStr)?.id || null;
                }

                if (!isClassDay) {
                    return `<td class="att-reg-cell"><span class="att-reg-box att-reg-box--noclass"></span></td>`;
                }

                const raw = sessionId ? (statusMap[`${sessionId}_${st.id}`] || 'unmarked') : 'unmarked';
                const letter = { present: 'P', late: 'L', absent: 'A', unmarked: '-' }[raw] || '-';
                return `<td class="att-reg-cell"><span class="att-reg-box att-reg-box--${raw}" title="${window.esc(st.name)} · ${d.toLocaleDateString('en-IN')} · ${raw}">${letter}</span></td>`;
            }).join('');

            return `<tr><td class="att-reg-name">${window.esc(st.name)}</td>${cells}</tr>`;
        };

        body.innerHTML = groupNames.map(groupName => {
            const label = groupName === 'null' ? 'No Batch' : groupName;
            const headerRow = `<tr class="att-reg-group-row"><td class="att-reg-group-label" colspan="${days.length + 1}">${window.esc(label)}</td></tr>`;
            return headerRow + groups[groupName].map(renderRow).join('');
        }).join('');
    } catch (err) {
        console.error('Register load error:', err);
        body.innerHTML = '<tr><td class="status status--error" style="padding:1.5rem;">Failed to load register.</td></tr>';
    }
}

export async function init() {
    updateMonthLabel();

    document.getElementById('asPrevMonth').addEventListener('click', () => {
        currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1);
        updateMonthLabel();
        loadRegister();
    });

    document.getElementById('asNextMonth').addEventListener('click', () => {
        currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
        updateMonthLabel();
        loadRegister();
    });

    loadRegister();
}

export async function refresh() {
    loadRegister();
}
