// Guests: students from outside the batch who join one class.
import { grid } from './grid-state.js';
import { createGuestRow, updateSendCheckedBtn } from './grid-rows.js';

const user = window.auth.getUser();

let guestListLoadedForBatch = null;

export async function fetchTodaysGuests(batchId, classId) {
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

export function renderGuests(tbody, guests, statusMap) {
    guests.forEach(t => {
        const s = t.profiles;
        if (!s) return;
        if (tbody.querySelector(`tr[data-student="${s.id}"]`)) return;
        tbody.appendChild(createGuestRow(s, t.id, statusMap[s.id]));
    });
}

export function initGuests() {
    const btnAddGuest = document.getElementById('btnAddGuest');
    if (btnAddGuest) {
        btnAddGuest.addEventListener('click', async () => {
            const form = document.getElementById('addGuestForm');
            const isOpen = form.style.display !== 'none';
            form.style.display = isOpen ? 'none' : 'block';
            if (isOpen) return;
            setTimeout(() => form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);

            const cacheKey = grid.batchId ?? `class:${grid.classId}`;
            if (guestListLoadedForBatch === cacheKey) return;

            const listEl = document.getElementById('guestStudentList');
            const searchInput = document.getElementById('guestStudentSearch');
            const countEl = document.getElementById('guestSelectedCount');

            listEl.innerHTML = '<p class="loading-text" style="padding:0.5rem;">Loading...</p>';
            searchInput.disabled = true;
            searchInput.value = '';
            if (countEl) countEl.textContent = '0 selected';

            let grade = grid.grade;
            let enrolledIds = new Set();

            if (grid.batchId) {
                const batchRes = await window.api.get('batches', { id: grid.batchId }, 'subject, grade');
                if (!batchRes.success || !batchRes.data?.length) {
                    listEl.innerHTML = '<p class="loading-text" style="padding:0.5rem;">Failed to load batch info.</p>';
                    return;
                }
                grade = batchRes.data[0].grade;
                const enrolledRes = await window.api.get('batch_students', { batch_id: grid.batchId }, 'student_id');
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
            const tbody = document.getElementById('attendanceTableBody');

            let failed = 0;
            for (const cb of checked) {
                const studentId = cb.value;
                const studentName = cb.dataset.name;

                const res = await window.api.post('batch_transfers', {
                    student_id: studentId,
                    to_batch_id: grid.batchId,
                    transfer_date: dateStr,
                    reason: `classId:${grid.classId}`,
                    created_by: user.id
                });

                if (!res.success) { failed++; continue; }

                tbody.appendChild(createGuestRow({ id: studentId, name: studentName }, res.data.id));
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
}
