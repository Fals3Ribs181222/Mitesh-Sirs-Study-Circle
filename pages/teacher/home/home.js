// Raised on every load, so a slower, older load (e.g. the other grade) can't draw over a newer one
let homeLoadId = 0;

async function loadWidgets() {
    const loadId = ++homeLoadId;
    const isStale = () => loadId !== homeLoadId;
    const user = window.auth.getUser();

    // Today's date + greeting
    const now = new Date();
    const h = now.getHours();
    const salutation = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    const greetingEl = document.getElementById('greetingSalutation');
    const nameEl = document.getElementById('greetingName');
    if (greetingEl) greetingEl.textContent = salutation + ',';
    if (nameEl && user) nameEl.textContent = user.name || 'Teacher';

    document.getElementById('todayDate').textContent =
        now.toLocaleDateString('en-IN', { weekday: 'long', month: 'long', day: 'numeric' });

    const todayDow = now.getDay();
    const todayIso = now.toISOString().slice(0, 10);

    const activeGrade = window.getActiveGrade ? window.getActiveGrade() : null;
    const gradeFilter = activeGrade ? { grade: activeGrade } : {};

    // Each section asks for its own data and draws as soon as it arrives
    await Promise.all([
        loadTodaysClasses({ activeGrade, todayIso, todayDow, isStale }),
        loadTestsPreview({ activeGrade, todayIso, isStale }),
        loadMiniLeaderboard({ gradeFilter, isStale }),
        loadStats({ gradeFilter, isStale })
    ]);
}

async function loadTodaysClasses({ activeGrade, todayIso, todayDow, isStale }) {
    const classesRes = await window.api.get(
        'classes', {}, '*, batches(name, subject, grade)',
        { order: 'start_time', ascending: true }
    );
    if (isStale()) return;
    const todaysList = document.getElementById('todaysClassesList');
    if (classesRes.success && classesRes.data && classesRes.data.length) {
        const todays = classesRes.data.filter(c =>
            c.class_date === todayIso || (!c.class_date && c.day_of_week === todayDow)
        );
        const filteredTodays = activeGrade
            ? todays.filter(c => c.batches?.grade === activeGrade)
            : todays;

        document.getElementById('statTodayClasses').textContent = filteredTodays.length;

        if (filteredTodays.length) {
            const renderCard = c => {
                const timeStr = window.formatTime ? window.formatTime(c.start_time) : c.start_time;
                const isExtra = c.type === 'extra';
                const type = isExtra ? 'Extra' : 'Regular';
                const grade = c.batches?.grade || '';
                const gradeClass = grade === '11th' ? ' class-item--grade-11' : grade === '12th' ? ' class-item--grade-12' : '';
                return `
                <div class="class-item${gradeClass}" data-class-id="${c.id}" data-batch-id="${c.batch_id}" data-title="${(c.title || '').replace(/"/g, '&quot;')}" data-batch-name="${(c.batches?.name || '').replace(/"/g, '&quot;')}" data-time="${timeStr}">
                    <div class="class-item__top-row">
                        <span class="class-item__badge${isExtra ? ' class-item__badge--extra' : ''}">${type}</span>
                    </div>
                    <div class="class-item__body">
                        <strong>${window.esc(c.batches?.name || 'Class')}</strong>
                        <div class="class-item__meta">
                            <span class="text-muted">${window.esc(c.batches?.subject || '')}</span>
                            <span class="text-muted">${timeStr}</span>
                        </div>
                    </div>
                </div>`;
            };
            // Render cards directly as grid children (no wrapper div)
            todaysList.innerHTML = filteredTodays.map(renderCard).join('');
            todaysList.querySelectorAll('.class-item[data-class-id]').forEach(item => {
                item.addEventListener('click', async () => {
                    await window.loadPage('page-attendance');
                    if (window.openAttendanceGrid) {
                        window.openAttendanceGrid(item.dataset.classId, item.dataset.batchId, item.dataset.title, item.dataset.batchName, item.dataset.time);
                    }
                });
            });
        } else {
            todaysList.innerHTML = '<p class="loading-text">No classes today.</p>';
        }
    } else {
        document.getElementById('statTodayClasses').textContent = '0';
        todaysList.innerHTML = '<p class="loading-text">No classes scheduled.</p>';
    }
}

// 1 past + 2 upcoming
async function loadTestsPreview({ activeGrade, todayIso, isStale }) {
    const testsRes = await window.api.get('tests', {}, '*', { order: 'date', ascending: true });
    if (isStale()) return;
    const testsList = document.getElementById('testsPreviewList');
    if (testsRes.success && testsRes.data && testsRes.data.length) {
        const allTests = activeGrade
            ? testsRes.data.filter(t => t.grade === activeGrade)
            : testsRes.data;
        const upcomingTests = allTests.filter(t => t.date >= todayIso);
        document.getElementById('statUpcomingTests').textContent = upcomingTests.length;
        const past = allTests.filter(t => t.date < todayIso).slice(-1);
        const show = [...past, ...upcomingTests.slice(0, 2)];
        if (show.length) {
            testsList.innerHTML = show.map(t => {
                const isPast = t.date < todayIso;
                return `
                <div class="test-preview-item ${isPast ? 'test-preview-item--past' : ''}" style="cursor:pointer;" onclick="window._pendingIdentifier='${t.id}';window.loadPage('page-test','marks')">
                    <span class="test-preview-item__badge">${isPast ? 'Past' : 'Upcoming'}</span>
                    <div class="test-preview-item__body">
                        <strong>${window.esc(t.title || t.subject || '—')}</strong>
                        <span class="text-muted">${window.esc(t.subject || '')} · ${t.date || ''} · ${t.max_marks || '?'} marks</span>
                    </div>
                </div>`;
            }).join('');
        } else {
            testsList.innerHTML = '<p class="loading-text">No tests found.</p>';
        }
    } else {
        document.getElementById('statUpcomingTests').textContent = '0';
        testsList.innerHTML = '<p class="loading-text">No tests found.</p>';
    }
}

// Top 3
async function loadMiniLeaderboard({ gradeFilter, isStale }) {
    const lbRes = await window.api.get(
        'student_rankings', gradeFilter, '*',
        { order: 'rank', ascending: true }
    );
    if (isStale()) return;
    const miniLb = document.getElementById('miniLeaderboard');
    if (lbRes.success && lbRes.data && lbRes.data.length) {
        miniLb.innerHTML = lbRes.data.slice(0, 3).map((s, i) => {
            const rankClass = i < 3 ? ` mini-lb-row__rank--${i + 1}` : '';
            return `
            <div class="mini-lb-row">
                <span class="mini-lb-row__rank${rankClass}" aria-label="Rank ${i + 1}">${i + 1}</span>
                <div class="mini-lb-row__avatar">${s.name?.[0]?.toUpperCase() || '?'}</div>
                <div class="mini-lb-row__info">
                    <strong>${window.esc(s.name || '—')}</strong>
                    <span>${window.esc(s.grade || '')}</span>
                </div>
                <span class="mini-lb-row__score">${Math.round(s.final_score ?? s.avg_percentage ?? 0)}</span>
            </div>`;
        }).join('');
    } else {
        miniLb.innerHTML = '<p class="loading-text">No rankings yet.</p>';
    }
}

async function loadStats({ gradeFilter, isStale }) {
    const [studentsRes, batchesRes] = await Promise.all([
        window.api.get('profiles', { role: 'student', ...gradeFilter }, 'id', {}),
        window.api.get('batches', gradeFilter, 'id', {})
    ]);
    if (isStale()) return;
    if (studentsRes.success) {
        document.getElementById('statStudents').textContent = studentsRes.data?.length ?? '—';
    }
    if (batchesRes.success) {
        document.getElementById('statBatches').textContent = batchesRes.data?.length ?? '—';
    }
}

function wireQuickAnnouncement() {
    window.populateGradeSelect('qaGrade', true);
    document.getElementById('quickAnnounceForm').onsubmit = async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btnQASubmit');
        btn.disabled = true;
        btn.textContent = 'Posting...';
        const res = await window.api.post('announcements', {
            title: document.getElementById('qaTitle').value,
            message: document.getElementById('qaMessage').value,
            grade: document.getElementById('qaGrade').value,
            posted_by: window.auth.getUser().id
        });
        btn.disabled = false;
        btn.textContent = 'Post';
        if (res.success) {
            window.showStatus('qaStatus', 'Announcement posted!', 'success');
            document.getElementById('quickAnnounceForm').reset();
            window.populateGradeSelect('qaGrade', true);
        } else {
            window.showStatus('qaStatus', res.error || 'Failed to post.', 'error');
        }
    };
}

export async function init() {
    wireQuickAnnouncement();
    await loadWidgets();
}

export async function refresh() {
    await loadWidgets();
}
