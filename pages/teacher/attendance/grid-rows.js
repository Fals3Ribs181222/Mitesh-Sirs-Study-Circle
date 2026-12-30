// The attendance table: student rows, the counts above it and the send button's count.
import { grid } from './grid-state.js';

const STATUSES = [
    ['unmarked', 'Unmarked'],
    ['present', 'Present'],
    ['late', 'Late'],
    ['absent', 'Absent'],
];

// The Unmarked / Present / Late / Absent cell of one student's row
function statusCell(studentId, status) {
    return `
            <td style="text-align: right;">
                <div class="attendance-toggles">${STATUSES.map(([value, label]) => `
                    <label class="attendance-toggle" title="${label}">
                        <input type="radio" name="att_${studentId}" value="${value}" ${value === status ? 'checked' : ''} data-student="${studentId}">
                        <span class="attendance-toggle__mark">${label}</span>
                    </label>`).join('')}
                </div>
            </td>`;
}

export function studentRowHtml(student, status = 'unmarked') {
    return `
        <tr class="att-row" data-student="${student.id}">
            <td><strong>${window.esc(student.name)}</strong></td>${statusCell(student.id, status)}
        </tr>`;
}

// A guest's row has a Guest tag, today's day and a button to remove them
export function createGuestRow(student, transferId, status = 'unmarked') {
    const tagStyle = 'display:inline-block; margin-left:0.35rem; padding:0.15rem 0.5rem; border-radius:var(--radius-full); font-size:0.7rem; font-weight:600;';
    const row = document.createElement('tr');
    row.className = 'att-row';
    row.dataset.student = student.id;
    row.dataset.transferId = transferId;
    row.innerHTML = `
            <td>
                <div style="display:flex; align-items:center; gap:0.35rem; flex-wrap:wrap;">
                    <strong>${window.esc(student.name)}</strong>
                    <span style="${tagStyle} background:rgba(115,147,179,0.15); color:var(--primary);">Guest</span>
                    <span style="${tagStyle} background:rgba(0,0,0,0.06); color:var(--text-muted);">${window.DAYS[new Date().getDay()]}</span>
                    <button class="btn-remove-guest" data-id="${transferId}" style="margin-left:auto; background:none; border:none; color:var(--cadmium-red); cursor:pointer; font-size:1.1rem; padding:0 0.3rem;" title="Remove guest">✕</button>
                </div>
            </td>${statusCell(student.id, status)}`;

    row.querySelector('.btn-remove-guest').addEventListener('click', async () => {
        if (!confirm('Remove this guest from the roster?')) return;
        const res = await window.api.delete('batch_transfers', transferId);
        if (res.success) { row.remove(); updateSendCheckedBtn(); }
        else alert('Failed to remove: ' + res.error);
    });
    return row;
}

export function setRowLocked(studentId, locked) {
    document.querySelectorAll(`#attendanceTableBody tr.att-row[data-student="${studentId}"]:not(.att-row--sent) input[type="radio"]`)
        .forEach(r => { r.disabled = locked; });
}

export function markRowAsSent(studentId) {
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

export function updateAttendanceSummary() {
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

export function updateSendCheckedBtn() {
    const btn = document.getElementById('btnSendChecked');
    if (!btn || grid.sending) return; // stays disabled until the current send finishes
    const rows = document.querySelectorAll('#attendanceTableBody tr.att-row:not(.att-row--sent)');
    const count = [...rows].filter(row => {
        const checked = row.querySelector('input[type="radio"]:checked');
        return checked && checked.value !== 'unmarked';
    }).length;
    btn.innerHTML = `<i class="ri-whatsapp-line"></i> Send WhatsApp (${count})`;
    btn.disabled = count === 0;
    btn.style.opacity = count === 0 ? '0.5' : '1';
}

export function resetSendCheckedBtn() {
    const btn = document.getElementById('btnSendChecked');
    if (!btn) return;
    btn.innerHTML = '<i class="ri-whatsapp-line"></i> Send WhatsApp (0)';
    btn.disabled = true;
    btn.style.opacity = '0.5';
}
