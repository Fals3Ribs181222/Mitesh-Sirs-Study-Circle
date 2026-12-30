const user = window.auth.getUser();

let currentAttendanceClass = null;
let currentAttendanceSession = null;
let currentAttendanceDate = null;
let currentAttendanceBatch = null;
let currentBatchName = '';
let currentClassTime = '';
let currentClassGrade = null;
let guestListLoadedForBatch = null;
let gridLoadId = 0;

export function getCurrentSessionId() {
    return currentAttendanceSession;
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

async function fetchTodaysGuests(batchId, classId) {
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    let query = window.supabaseClient
        .from('batch_transfers')
        .select('*, profiles:student_id(id, name)')
        .eq('reason', `classId:${classId}`)
        .eq('transfer_date', dateStr);
    if (batchId) query = query.eq('to_batch_id', batchId);
    const { data, error } = await query;
    if (error) console.error('batch_transfers fetch failed:', error);
    return data || [];
}

// args: { classId, batchId, title, batchName, time, sessionDate, grade }
export async function openAttendanceGrid(args) {
    const { classId, title, batchName, time, sessionDate, grade } = args;
    const batchId = args.batchId || null;
    currentAttendanceClass = classId;
    currentAttendanceBatch = batchId;
    currentBatchName = batchName;
    currentClassGrade = grade || null;
    currentClassTime = time;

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
    currentAttendanceDate = dateStr;
    currentAttendanceSession = null;

    const [roster, guests, session] = await Promise.all([
        fetchRoster(batchId, currentClassGrade),
        fetchTodaysGuests(batchId, classId),
        fetchSession(classId, dateStr),
    ]);
    // Another class was opened, or the grid was closed, while this was loading
    if (loadId !== gridLoadId || !tbody.isConnected) return;
    currentAttendanceSession = session.id;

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

    tbody.innerHTML = students.map(s => {
        const status = statusMap[s.id] || '';
        return `
        <tr class="att-row" data-student="${s.id}">
            <td><strong>${window.esc(s.name)}</strong></td>
            <td style="text-align: right;">
                <div class="attendance-toggles">
                    <label class="attendance-toggle" title="Unmarked">
                        <input type="radio" name="att_${s.id}" value="unmarked" ${status ? '' : 'checked'} data-student="${s.id}">
                        <span class="attendance-toggle__mark">Unmarked</span>
                    </label>
                    <label class="attendance-toggle" title="Present">
                        <input type="radio" name="att_${s.id}" value="present" ${status === 'present' ? 'checked' : ''} data-student="${s.id}">
                        <span class="attendance-toggle__mark">Present</span>
                    </label>
                    <label class="attendance-toggle" title="Late">
                        <input type="radio" name="att_${s.id}" value="late" ${status === 'late' ? 'checked' : ''} data-student="${s.id}">
                        <span class="attendance-toggle__mark">Late</span>
                    </label>
                    <label class="attendance-toggle" title="Absent">
                        <input type="radio" name="att_${s.id}" value="absent" ${status === 'absent' ? 'checked' : ''} data-student="${s.id}">
                        <span class="attendance-toggle__mark">Absent</span>
                    </label>
                </div>
            </td>
        </tr>
        `;
    }).join('');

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

function renderGuests(tbody, guests, statusMap) {
    if (guests.length === 0) return;

    const todayDay = window.DAYS[new Date().getDay()];
    const tagStyle = 'display:inline-block; margin-left:0.35rem; padding:0.15rem 0.5rem; border-radius:var(--radius-full); font-size:0.7rem; font-weight:600;';

    guests.forEach(t => {
        const s = t.profiles;
        if (!s) return;
        if (tbody.querySelector(`tr[data-student="${s.id}"]`)) return;

        const status = statusMap[s.id] || '';
        const row = document.createElement('tr');
        row.className = 'att-row';
        row.dataset.student = s.id;
        row.dataset.transferId = t.id;
        row.innerHTML = `
            <td>
                <div style="display:flex; align-items:center; gap:0.35rem; flex-wrap:wrap;">
                    <strong>${window.esc(s.name)}</strong>
                    <span style="${tagStyle} background:rgba(115,147,179,0.15); color:var(--primary);">Guest</span>
                    <span style="${tagStyle} background:rgba(0,0,0,0.06); color:var(--text-muted);">${todayDay}</span>
                    <button class="btn-remove-guest" data-id="${t.id}" style="margin-left:auto; background:none; border:none; color:var(--cadmium-red); cursor:pointer; font-size:1.1rem; padding:0 0.3rem;" title="Remove guest">✕</button>
                </div>
            </td>
            <td style="text-align: right;">
                <div class="attendance-toggles">
                    <label class="attendance-toggle" title="Unmarked">
                        <input type="radio" name="att_${s.id}" value="unmarked" ${status ? '' : 'checked'} data-student="${s.id}">
                        <span class="attendance-toggle__mark">Unmarked</span>
                    </label>
                    <label class="attendance-toggle" title="Present">
                        <input type="radio" name="att_${s.id}" value="present" ${status === 'present' ? 'checked' : ''} data-student="${s.id}">
                        <span class="attendance-toggle__mark">Present</span>
                    </label>
                    <label class="attendance-toggle" title="Late">
                        <input type="radio" name="att_${s.id}" value="late" ${status === 'late' ? 'checked' : ''} data-student="${s.id}">
                        <span class="attendance-toggle__mark">Late</span>
                    </label>
                    <label class="attendance-toggle" title="Absent">
                        <input type="radio" name="att_${s.id}" value="absent" ${status === 'absent' ? 'checked' : ''} data-student="${s.id}">
                        <span class="attendance-toggle__mark">Absent</span>
                    </label>
                </div>
            </td>
        `;

        row.querySelector('.btn-remove-guest')?.addEventListener('click', async () => {
            if (!confirm('Remove this guest from the roster?')) return;
            const res = await window.api.delete('batch_transfers', t.id);
            if (res.success) { row.remove(); updateSendCheckedBtn(); }
            else alert('Failed to remove: ' + res.error);
        });

        tbody.appendChild(row);
    });
}

// Students messaged at once. Each has up to 3 recipients (student, father, mother).
const SEND_CONCURRENCY = 4;
let sendInProgress = false;
// sessionId -> student ids messaged since the page opened. Covers a message that
// goes out while the grid is reloading, after the sent list was read.
const sentThisVisit = new Map();

function setRowLocked(studentId, locked) {
    document.querySelectorAll(`#attendanceTableBody tr.att-row[data-student="${studentId}"]:not(.att-row--sent) input[type="radio"]`)
        .forEach(r => { r.disabled = locked; });
}

// marks: [{ studentId, status }]. Saves every status in one request, then
// messages a few students at a time. Class details are captured up front, so
// opening another class while this runs can't mix the two up.
async function saveAndSendMany(marks, onProgress) {
    const sessionId = currentAttendanceSession;
    const base = { batch_name: currentBatchName, class_time: currentClassTime, date: currentAttendanceDate };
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
                if (currentAttendanceSession === sessionId) markRowAsSent(mark.studentId);
            } else {
                failed++;
            }
            onProgress(sent + failed);
        }
    };
    await Promise.all(Array.from({ length: Math.min(SEND_CONCURRENCY, marks.length) }, worker));
    return { sent, failed };
}

function markRowAsSent(studentId) {
    const row = document.querySelector(`#attendanceTableBody tr.att-row[data-student="${studentId}"]`);
    if (!row) return;
    row.classList.add('att-row--sent');
    row.style.background = 'rgba(37,211,102,0.12)';
    row.style.borderLeft = '3px solid #25D366';
    row.querySelectorAll('input[type="radio"]').forEach(r => r.disabled = true);

    const nameTd = row.querySelector('td:first-child strong');
    if (nameTd && !row.querySelector('.sent-badge')) {
        const badge = document.createElement('span');
        badge.className = 'sent-badge';
        badge.textContent = 'Sent';
        badge.style.cssText = 'display:inline-block;margin-left:0.5rem;padding:0.1rem 0.5rem;border-radius:var(--radius-full);font-size:0.7rem;font-weight:600;background:rgba(37,211,102,0.2);color:#25D366;vertical-align:middle;';
        nameTd.after(badge);
    }

    document.getElementById('attendanceTableBody').appendChild(row);
    updateSendCheckedBtn();
    updateAttendanceSummary();
}

function updateAttendanceSummary() {
    const rows = document.querySelectorAll('#attendanceTableBody tr.att-row');
    let present = 0, late = 0, absent = 0, unmarked = 0;

    rows.forEach(row => {
        const checked = row.querySelector('input[type="radio"]:checked');
        if (!row.classList.contains('att-row--sent')) {
            row.classList.remove('att-row--present', 'att-row--late', 'att-row--absent');
            if (checked && checked.value !== 'unmarked') row.classList.add(`att-row--${checked.value}`);
        }
        if (!checked || checked.value === 'unmarked') { unmarked++; return; }
        if (checked.value === 'present') present++;
        else if (checked.value === 'late') late++;
        else if (checked.value === 'absent') absent++;
    });

    const p = document.getElementById('summaryPresent');
    const l = document.getElementById('summaryLate');
    const a = document.getElementById('summaryAbsent');
    const u = document.getElementById('summaryUnmarked');
    if (p) p.textContent = present;
    if (l) l.textContent = late;
    if (a) a.textContent = absent;
    if (u) u.textContent = unmarked;
}

function updateSendCheckedBtn() {
    const btn = document.getElementById('btnSendChecked');
    if (!btn || sendInProgress) return; // stays disabled until the current send finishes
    const rows = document.querySelectorAll('#attendanceTableBody tr.att-row:not(.att-row--sent)');
    const count = [...rows].filter(row => {
        const checked = row.querySelector('input[type="radio"]:checked');
        return checked && checked.value !== 'unmarked';
    }).length;
    btn.innerHTML = `<i class="ri-whatsapp-line"></i> Send WhatsApp (${count})`;
    btn.disabled = count === 0;
    btn.style.opacity = count === 0 ? '0.5' : '1';
}

function resetSendCheckedBtn() {
    const btn = document.getElementById('btnSendChecked');
    if (!btn) return;
    btn.innerHTML = '<i class="ri-whatsapp-line"></i> Send WhatsApp (0)';
    btn.disabled = true;
    btn.style.opacity = '0.5';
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

    // Send WhatsApp to all marked, un-sent students
    const btnSendChecked = document.getElementById('btnSendChecked');
    if (btnSendChecked) {
        btnSendChecked.addEventListener('click', async () => {
            if (sendInProgress) return;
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

            sendInProgress = true;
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
                sendInProgress = false;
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

    // Add Guest
    const btnAddGuest = document.getElementById('btnAddGuest');
    if (btnAddGuest) {
        btnAddGuest.addEventListener('click', async () => {
            const form = document.getElementById('addGuestForm');
            const isOpen = form.style.display !== 'none';
            form.style.display = isOpen ? 'none' : 'block';
            if (isOpen) return;
            setTimeout(() => form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);

            const cacheKey = currentAttendanceBatch ?? `class:${currentAttendanceClass}`;
            if (guestListLoadedForBatch === cacheKey) return;

            const listEl = document.getElementById('guestStudentList');
            const searchInput = document.getElementById('guestStudentSearch');
            const countEl = document.getElementById('guestSelectedCount');

            listEl.innerHTML = '<p class="loading-text" style="padding:0.5rem;">Loading...</p>';
            searchInput.disabled = true;
            searchInput.value = '';
            if (countEl) countEl.textContent = '0 selected';

            let grade = currentClassGrade;
            let enrolledIds = new Set();

            if (currentAttendanceBatch) {
                const batchRes = await window.api.get('batches', { id: currentAttendanceBatch }, 'subject, grade');
                if (!batchRes.success || !batchRes.data?.length) {
                    listEl.innerHTML = '<p class="loading-text" style="padding:0.5rem;">Failed to load batch info.</p>';
                    return;
                }
                grade = batchRes.data[0].grade;
                const enrolledRes = await window.api.get('batch_students', { batch_id: currentAttendanceBatch }, 'student_id');
                enrolledIds = new Set((enrolledRes.data || []).map(r => r.student_id));
            }

            const profileFilter = grade ? { role: 'student', grade } : { role: 'student' };
            const studentsRes = await window.api.get('profiles', profileFilter, 'id, name');
            if (!studentsRes.success) {
                listEl.innerHTML = '<p class="loading-text" style="padding:0.5rem;">Failed to load students.</p>';
                return;
            }

            const eligible = (studentsRes.data || [])
                .filter(s => !enrolledIds.has(s.id))
                .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

            if (eligible.length === 0) {
                listEl.innerHTML = '<p class="loading-text" style="padding:0.5rem;">No students available to add.</p>';
                return;
            }

            listEl.innerHTML = eligible.map(s => `
                <label class="student-picker__item" data-name="${window.esc(s.name).toLowerCase()}" style="padding:0.4rem 0.5rem;">
                    <input type="checkbox" class="form__checkbox" value="${s.id}" data-name="${window.esc(s.name)}">
                    <span class="student-picker__name">${window.esc(s.name)}</span>
                </label>
            `).join('');

            searchInput.disabled = false;
            searchInput.oninput = () => {
                const q = searchInput.value.toLowerCase();
                listEl.querySelectorAll('.student-picker__item').forEach(item => {
                    item.style.display = item.dataset.name.includes(q) ? 'flex' : 'none';
                });
            };

            listEl.addEventListener('change', () => {
                const n = listEl.querySelectorAll('input:checked').length;
                if (countEl) countEl.textContent = `${n} selected`;
            });

            guestListLoadedForBatch = cacheKey;
        });
    }

    document.getElementById('btnCancelGuest')?.addEventListener('click', () => {
        document.getElementById('addGuestForm').style.display = 'none';
    });

    const btnConfirmGuest = document.getElementById('btnConfirmGuest');
    if (btnConfirmGuest) {
        btnConfirmGuest.addEventListener('click', async () => {
            const listEl = document.getElementById('guestStudentList');
            const statusEl = document.getElementById('guestStatus');
            const checked = listEl ? Array.from(listEl.querySelectorAll('input:checked')) : [];

            if (checked.length === 0) {
                statusEl.textContent = 'Please select at least one student.';
                statusEl.className = 'status status--error';
                statusEl.style.display = 'block';
                return;
            }

            btnConfirmGuest.disabled = true;
            btnConfirmGuest.textContent = 'Adding...';
            statusEl.style.display = 'none';

            const dateStr = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;
            const todayDay = window.DAYS[new Date().getDay()];
            const tbody = document.getElementById('attendanceTableBody');
            const tagStyle = 'display:inline-block; margin-left:0.35rem; padding:0.15rem 0.5rem; border-radius:var(--radius-full); font-size:0.7rem; font-weight:600;';

            let failed = 0;
            for (const cb of checked) {
                const studentId = cb.value;
                const studentName = cb.dataset.name;

                const res = await window.api.post('batch_transfers', {
                    student_id: studentId,
                    to_batch_id: currentAttendanceBatch,
                    transfer_date: dateStr,
                    reason: `classId:${currentAttendanceClass}`,
                    created_by: user.id
                });

                if (!res.success) { failed++; continue; }

                const transferId = res.data.id;
                const row = document.createElement('tr');
                row.className = 'att-row';
                row.dataset.student = studentId;
                row.dataset.transferId = transferId;
                row.innerHTML = `
                    <td>
                        <div style="display:flex; align-items:center; gap:0.35rem; flex-wrap:wrap;">
                            <strong>${window.esc(studentName)}</strong>
                            <span style="${tagStyle} background:rgba(115,147,179,0.15); color:var(--primary);">Guest</span>
                            <span style="${tagStyle} background:rgba(0,0,0,0.06); color:var(--text-muted);">${todayDay}</span>
                            <button class="btn-remove-guest" data-id="${transferId}" style="margin-left:auto; background:none; border:none; color:var(--cadmium-red); cursor:pointer; font-size:1.1rem; padding:0 0.3rem;" title="Remove guest">✕</button>
                        </div>
                    </td>
                    <td style="text-align: right;">
                        <div class="attendance-toggles">
                            <label class="attendance-toggle" title="Unmarked">
                                <input type="radio" name="att_${studentId}" value="unmarked" checked data-student="${studentId}">
                                <span class="attendance-toggle__mark">Unmarked</span>
                            </label>
                            <label class="attendance-toggle" title="Present">
                                <input type="radio" name="att_${studentId}" value="present" data-student="${studentId}">
                                <span class="attendance-toggle__mark">Present</span>
                            </label>
                            <label class="attendance-toggle" title="Late">
                                <input type="radio" name="att_${studentId}" value="late" data-student="${studentId}">
                                <span class="attendance-toggle__mark">Late</span>
                            </label>
                            <label class="attendance-toggle" title="Absent">
                                <input type="radio" name="att_${studentId}" value="absent" data-student="${studentId}">
                                <span class="attendance-toggle__mark">Absent</span>
                            </label>
                        </div>
                    </td>
                `;

                row.querySelector('.btn-remove-guest')?.addEventListener('click', async () => {
                    if (!confirm('Remove this guest from the roster?')) return;
                    const delRes = await window.api.delete('batch_transfers', transferId);
                    if (delRes.success) { row.remove(); updateSendCheckedBtn(); }
                    else alert('Failed to remove: ' + delRes.error);
                });

                tbody.appendChild(row);
            }

            btnConfirmGuest.disabled = false;
            btnConfirmGuest.textContent = 'Add to Roster';

            const added = checked.length - failed;
            document.getElementById('addGuestForm').style.display = 'none';
            document.getElementById('guestStudentSearch').disabled = true;
            document.getElementById('guestStudentSearch').value = '';
            document.getElementById('guestSelectedCount').textContent = '0 selected';

            updateSendCheckedBtn();
            const saveStatus = document.getElementById('attendanceSaveStatus');
            saveStatus.textContent = failed > 0
                ? `${added} student(s) added, ${failed} failed.`
                : `${added} student(s) added as guests!`;
            saveStatus.className = failed > 0 ? 'status status--error' : 'status status--success';
            saveStatus.style.display = 'block';
            setTimeout(() => saveStatus.style.display = 'none', 3000);
        });
    }

    document.getElementById('btnMarkAllPresent')?.addEventListener('click', () => {
        document.querySelectorAll('#attendanceTableBody input[value="present"]').forEach(r => r.checked = true);
        updateSendCheckedBtn();
    });

    const btnSaveAttendance = document.getElementById('btnSaveAttendance');
    if (btnSaveAttendance) {
        btnSaveAttendance.addEventListener('click', async () => {
            if (!currentAttendanceClass || !currentAttendanceSession) return;

            btnSaveAttendance.disabled = true;
            btnSaveAttendance.textContent = 'Saving...';

            const statusText = document.getElementById('attendanceSaveStatus');
            statusText.style.display = 'none';

            const studentRadios = document.querySelectorAll('#attendanceTableBody input[type="radio"]:checked');

            const records = Array.from(studentRadios).map(r => ({
                session_id: currentAttendanceSession,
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
