import { initGridView, openAttendanceGrid, openAttendanceGridBySessionId, getCurrentSessionId } from './grid.js';

const SELECT_MARKUP = `
    <div class="att-select-toolbar">
        <span id="todaysClassesCount" class="text-muted"></span>
        <button class="btn btn--outline btn--sm" id="btnRefreshTodaysClasses">
            <i class="ri-refresh-line"></i> Refresh
        </button>
    </div>
    <div id="todaysClassesGrid" class="classes-grid">
        <div class="loading-text">Loading today's classes...</div>
    </div>
`;

let currentView = null; // 'select' | 'grid'
let lastGridArgs = null;

// Fetched once, ahead of the first class being opened
let gridMarkup = null;
function fetchGridMarkup() {
    gridMarkup ||= fetch('pages/teacher/attendance/grid.html')
        .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.text();
        })
        .catch(err => { gridMarkup = null; throw err; });
    return gridMarkup;
}

// onSelect receives { classId, batchId, title, batchName, time, sessionDate, grade }
async function loadTodaysClasses(onSelect) {
    const grid = document.getElementById('todaysClassesGrid');
    const countEl = document.getElementById('todaysClassesCount');
    if (!grid) return;
    grid.innerHTML = `<div class="loading-text">Loading today's classes...</div>`;
    if (countEl) countEl.textContent = '';

    const today = new Date();
    const dayOfWeek = today.getDay();
    const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    const res = await window.api.get('classes', {}, '*, batches(*)');

    if (!res.success) {
        grid.innerHTML = `<div class="status status--error">Failed to load classes: ${res.error}</div>`;
        return;
    }

    const activeGrade = window.getActiveGrade?.();

    const todaysClasses = res.data.filter(c => {
        if (activeGrade && (c.grade || c.batches?.grade) !== activeGrade) return false;
        if (c.type === 'regular' && c.day_of_week === dayOfWeek) return true;
        if (c.type === 'extra' && c.class_date === dateStr) return true;
        return false;
    });

    if (countEl) countEl.textContent = `${todaysClasses.length} class${todaysClasses.length !== 1 ? 'es' : ''} today`;

    if (todaysClasses.length === 0) {
        grid.innerHTML = `
            <div class="att-select-empty">
                <i class="ri-calendar-close-line"></i>
                <p>No classes scheduled for today${activeGrade ? ` (${activeGrade})` : ''}.</p>
                <button class="btn btn--primary btn--sm" onclick="window.loadPage('page-schedule')">
                    <i class="ri-calendar-line"></i> View Schedule
                </button>
            </div>`;
        return;
    }

    todaysClasses.sort((a, b) => a.start_time.localeCompare(b.start_time));

    grid.innerHTML = todaysClasses.map(c => {
        const grade = c.grade || c.batches?.grade || '';
        const gradeClass = grade === '11th' ? ' class-item--grade-11' : grade === '12th' ? ' class-item--grade-12' : '';
        const isExtra = c.type === 'extra';
        return `
        <button class="class-item${gradeClass}" data-class-id="${c.id}" data-batch-id="${c.batch_id ?? ''}" data-title="${window.esc(c.title)}" data-batch-name="${window.esc(c.batches?.name || 'Open Class')}" data-grade="${window.esc(grade)}" data-time="${c.start_time.substring(0, 5)}">
            <div class="class-item__top-row">
                <span class="class-item__badge${isExtra ? ' class-item__badge--extra' : ''}">${isExtra ? 'Extra' : 'Regular'}</span>
            </div>
            <div class="class-item__body">
                <strong>${window.esc(c.title)}</strong>
                <div class="class-item__meta">
                    <span class="text-muted">${window.esc(c.batches?.name || 'Open Class')}</span>
                    <span class="text-muted">${c.start_time.substring(0, 5)}</span>
                </div>
            </div>
        </button>`;
    }).join('');

    grid.querySelectorAll('.class-item').forEach(pill => {
        pill.addEventListener('click', () => {
            const t = pill.dataset;
            onSelect({
                classId: t.classId,
                batchId: t.batchId || null,
                title: t.title,
                batchName: t.batchName,
                time: t.time,
                sessionDate: dateStr,
                grade: t.grade,
            });
        });
    });
}

async function renderSelect() {
    currentView = 'select';
    lastGridArgs = null;
    document.getElementById('attendanceContent').innerHTML = SELECT_MARKUP;
    document.getElementById('attendanceHeaderActions').style.display = 'none';
    document.getElementById('btnRefreshTodaysClasses')?.addEventListener('click', () => loadTodaysClasses(handleSelect));
    loadTodaysClasses(handleSelect);
    history.replaceState(null, '', `${location.search}#mark_attendance`);
}

async function renderGrid() {
    currentView = 'grid';
    document.getElementById('attendanceContent').innerHTML = await fetchGridMarkup();
    document.getElementById('attendanceHeaderActions').style.display = 'inline-flex';
    initGridView();
}

async function handleSelect(args) {
    lastGridArgs = args;
    await renderGrid();
    await openAttendanceGrid(args);
    const sessionId = getCurrentSessionId();
    if (sessionId) {
        history.replaceState(null, '', `${location.search}#attendance#${sessionId}`);
    }
}

// Positional-args global kept for pages/teacher/schedule/calendar.js, which
// navigates here then opens a specific class's grid directly.
window.openAttendanceGrid = (classId, batchId, title, batchName, time, sessionDate, grade) =>
    handleSelect({ classId, batchId, title, batchName, time, sessionDate, grade });

export async function init(tabSlug) {
    fetchGridMarkup().catch(() => {}); // retried when a class is opened
    document.getElementById('btnSwitchClassAttendance')?.addEventListener('click', renderSelect);
    document.getElementById('btnTabMark')?.addEventListener('click', renderSelect);

    // Unregistered tab slugs (i.e. anything but 'mark') fall back to this
    // bare registry entry — see PAGE_REGISTRY lookup in router.js — so a
    // deep-linked #attendance#<session_id> lands here with the session id
    // as tabSlug. Resolve it straight to the grid.
    if (tabSlug && tabSlug !== 'mark') {
        await renderGrid();
        const ok = await openAttendanceGridBySessionId(tabSlug);
        if (ok) {
            history.replaceState(null, '', `${location.search}#attendance#${tabSlug}`);
            return;
        }
    }

    await renderSelect();
}

export async function refresh() {
    if (currentView === 'select') {
        loadTodaysClasses(handleSelect);
    } else if (currentView === 'grid' && lastGridArgs) {
        await openAttendanceGrid(lastGridArgs);
    }
}
