async function loadWidgets() {
    const user = window.auth.getUser();
    if (!user) return;

    const today = new Date().toISOString().slice(0, 10);

    // Update attendance subtitle
    document.getElementById('homeAttSubtitle').textContent =
        `Grade: ${user.grade || 'N/A'} · Subjects: ${user.subjects || 'N/A'}`;

    // Fetch all data in parallel
    const [attRes, testsRes, marksRes, lbRes] = await Promise.all([
        window.api.get('attendance_v2', { student_id: user.id }, 'status, class_sessions(session_date, classes(batches:batch_id(subject)))'),
        window.api.get('tests', { grade: user.grade }, '*', { order: 'date', ascending: true }),
        window.api.get('marks', { student_id: user.id }),
        window.api.get('student_rankings', { grade: user.grade }, '*', { order: 'rank', ascending: true })
    ]);

    // ── Attendance rings (per subject) ────────────────────────
    // Same rule as the full attendance page: a class nobody has marked yet doesn't count
    const attRecords = (attRes.data || [])
        .filter(r => r.status !== 'unmarked' && r.class_sessions?.session_date)
        .map(r => ({
            status: r.status,
            date: r.class_sessions.session_date,
            subject: r.class_sessions.classes?.batches?.subject
        }));
    const colorMap = { present: '#00A36C', late: '#C48A14', absent: '#C41230' };
    const circumference = 2 * Math.PI * 50;

    // Group records by subject. Open classes have no batch, so no subject: they get
    // their own ring, last, or 'Overall' when they are all the student has
    const noSubject = attRecords.some(r => r.subject) ? 'Other classes' : 'Overall';
    const subjectMap = {};
    attRecords.forEach(r => {
        const subj = r.subject || noSubject;
        if (!subjectMap[subj]) subjectMap[subj] = [];
        subjectMap[subj].push(r);
    });

    // If no subject breakdown available, show single overall ring
    const subjects = Object.keys(subjectMap).sort((a, b) => (a === noSubject) - (b === noSubject));
    if (subjects.length === 0) subjectMap['Overall'] = [];

    const subjectsEl = document.getElementById('homeAttSubjects');
    subjectsEl.innerHTML = '';
    // Adjust columns to number of subjects
    subjectsEl.style.gridTemplateColumns = `repeat(${Math.min(subjects.length || 1, 3)}, 1fr)`;

    (subjects.length ? subjects : ['Overall']).forEach((subj, idx) => {
        const recs   = subjectMap[subj] || [];
        const total   = recs.length;
        const present = recs.filter(r => r.status === 'present').length;
        const absent  = recs.filter(r => r.status === 'absent').length;
        const late    = recs.filter(r => r.status === 'late').length;
        const pct     = total > 0 ? Math.round(((present + late) / total) * 100) : 0;
        const ringColor = pct >= 80 ? '#00A36C' : pct >= 60 ? '#C48A14' : '#C41230';
        const ringId  = `attRingFill_${idx}`;

        const datedSubjRecs = recs.filter(r => r.date).sort((a, b) => a.date.localeCompare(b.date));
        const dotsHtml = datedSubjRecs.length
            ? datedSubjRecs.map(r => {
                const label = new Date(r.date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
                const bg = colorMap[r.status] || '#ccc';
                return `<div title="${label} · ${r.status}" style="width:12px;height:12px;border-radius:3px;background:${bg};cursor:default;flex-shrink:0;"></div>`;
            }).join('')
            : '<span style="font-size:0.75rem;color:var(--text-muted);">No records yet.</span>';

        subjectsEl.insertAdjacentHTML('beforeend', `
            <div style="display:flex;flex-direction:column;gap:0.75rem;">
                <div style="display:flex;gap:1.25rem;align-items:center;flex-wrap:wrap;">
                    <div class="att-ring-wrap">
                        <svg class="att-ring" viewBox="0 0 120 120">
                            <circle class="att-ring__bg" cx="60" cy="60" r="50"/>
                            <circle class="att-ring__fill" id="${ringId}" cx="60" cy="60" r="50"
                                style="stroke:${ringColor};stroke-dasharray:${circumference};stroke-dashoffset:${circumference};transition:stroke-dashoffset 1s ease;"/>
                        </svg>
                        <div class="att-ring__label">
                            <span class="att-ring__pct">${total > 0 ? pct + '%' : '—'}</span>
                            <span class="att-ring__sub">${window.esc(subj)}</span>
                        </div>
                    </div>
                    <div style="display:flex;gap:1rem;flex-wrap:wrap;">
                        <div><p style="font-size:2.25rem;font-weight:700;color:var(--primary);margin:0">${total || '—'}</p><p style="font-size:1rem;color:var(--text-muted);margin:0">Total</p></div>
                        <div><p style="font-size:2.25rem;font-weight:700;color:var(--grade-12);margin:0">${present || '—'}</p><p style="font-size:1rem;color:var(--text-muted);margin:0">Present</p></div>
                        <div><p style="font-size:2.25rem;font-weight:700;color:var(--grade-11);margin:0">${absent || '—'}</p><p style="font-size:1rem;color:var(--text-muted);margin:0">Absent</p></div>
                        <div><p style="font-size:2.25rem;font-weight:700;color:var(--amber);margin:0">${late || '—'}</p><p style="font-size:1rem;color:var(--text-muted);margin:0">Late</p></div>
                    </div>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:4px;">${dotsHtml}</div>
            </div>`);

        if (total > 0) {
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    const el = document.getElementById(ringId);
                    if (el) el.style.strokeDashoffset = circumference * (1 - pct / 100);
                });
            });
        }
    });


    // ── Upcoming tests ────────────────────────────────────────
    const allTests = testsRes.data || [];
    const marksMap = {};
    (marksRes.data || []).forEach(m => { marksMap[m.test_id] = m; });

    const upcoming = allTests.filter(t => t.date >= today).slice(0, 3);
    const upcomingEl = document.getElementById('homeUpcomingTests');
    if (upcoming.length) {
        upcomingEl.innerHTML = upcoming.map(t => {
            const m = marksMap[t.id];
            const status = m
                ? `<span style="color:var(--primary);font-weight:600;">${m.marks_obtained}/${t.max_marks}</span>`
                : `<span style="color:var(--gray-500);">Upcoming</span>`;
            return `<div class="test-preview-item">
                <div class="test-preview-item__body">
                    <strong>${window.esc(t.title || 'Untitled')}</strong>
                    <span class="text-muted">${window.esc(t.subject || '')} · ${t.date || ''} · ${t.max_marks || '?'} marks · ${status}</span>
                </div>
            </div>`;
        }).join('');
    } else {
        const recent = allTests.filter(t => t.date < today).slice(-3).reverse();
        if (recent.length) {
            upcomingEl.innerHTML = recent.map(t => {
                const m = marksMap[t.id];
                const score = m ? `${m.marks_obtained}/${t.max_marks}` : 'Not graded';
                return `<div class="test-preview-item test-preview-item--past">
                    <span class="test-preview-item__badge">Past</span>
                    <div class="test-preview-item__body">
                        <strong>${window.esc(t.title || 'Untitled')}</strong>
                        <span class="text-muted">${window.esc(t.subject || '')} · ${t.date || ''} · ${score}</span>
                    </div>
                </div>`;
            }).join('');
        } else {
            upcomingEl.innerHTML = '<p class="loading-text">No tests yet.</p>';
        }
    }

    // ── Mini leaderboard (top 3 in grade) ────────────────────
    const miniLb = document.getElementById('homeMiniLeaderboard');
    const lbRows = (lbRes.data || [])
        .sort((a, b) => {
            if (a.final_score === null) return 1;
            if (b.final_score === null) return -1;
            return Number(a.rank) - Number(b.rank);
        })
        .filter(s => s.final_score !== null)
        .slice(0, 3);

    if (lbRows.length) {
        const medals = ['🥇', '🥈', '🥉'];
        const myId = user.id;
        miniLb.innerHTML = lbRows.map((s, i) => {
            const isMe = s.student_id === myId;
            return `<div class="mini-lb-row${isMe ? ' mini-lb-row--me' : ''}">
                <span class="mini-lb-row__medal">${medals[i] || (i + 1)}</span>
                <div class="mini-lb-row__avatar">${s.name?.[0]?.toUpperCase() || '?'}</div>
                <div class="mini-lb-row__info">
                    <strong>${window.esc(s.name || '—')}${isMe ? ' (You)' : ''}</strong>
                    <span>${window.esc(s.subject || '')}</span>
                </div>
                <span class="mini-lb-row__score">${Math.round(s.final_score ?? 0)}</span>
            </div>`;
        }).join('');
        document.getElementById('homeLBBadge').textContent = (user.grade || 'Grade').toUpperCase();
    } else {
        miniLb.innerHTML = '<p class="loading-text">No rankings yet.</p>';
    }
}

function wireAskAi() {
    document.getElementById('btnHomeAsk')?.addEventListener('click', () => {
        const subject  = document.getElementById('homeAiSubject')?.value || 'Accounts';
        const question = document.getElementById('homeAiQuestion')?.value.trim() || '';
        if (!question) {
            document.getElementById('homeAiQuestion')?.focus();
            return;
        }
        sessionStorage.setItem('aiQuickAsk', JSON.stringify({ subject, question }));
        window.loadPage('page-student-ask-ai');
    });

    // Also allow Enter key in the question input
    document.getElementById('homeAiQuestion')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') document.getElementById('btnHomeAsk')?.click();
    });
}

export async function init() {
    wireAskAi();
    await loadWidgets();
}

export async function refresh() {
    await loadWidgets();
}
