// Test leaderboard pop-up shared by the teacher's marks page and the student's marks tab.

const MEDALS = { 1: '🥇', 2: '🥈', 3: '🥉' };
const byId = (id) => document.getElementById(id);

function getModal() {
    const existing = byId('leaderboardModal');
    if (existing) return existing;

    const modal = document.createElement('div');
    modal.id = 'leaderboardModal';
    modal.className = 'modal-overlay';
    modal.style.display = 'none';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'lbModalTitle');
    modal.innerHTML = `
        <div class="class-modal" style="max-width:500px;">
            <div class="class-modal__header">
                <div>
                    <h3 id="lbModalTitle">Test Leaderboard</h3>
                    <p class="class-modal__meta" id="lbModalMeta"></p>
                </div>
                <button class="class-modal__close" id="lbModalClose" aria-label="Close">&times;</button>
            </div>
            <div class="class-modal__content">
                <div class="table-wrap">
                    <table aria-label="Test leaderboard">
                        <thead>
                            <tr>
                                <th scope="col">Rank</th>
                                <th scope="col">Name</th>
                                <th scope="col">Score</th>
                                <th scope="col">%</th>
                            </tr>
                        </thead>
                        <tbody id="lbModalBody"></tbody>
                    </table>
                </div>
            </div>
        </div>`;
    document.body.appendChild(modal);
    byId('lbModalClose').addEventListener('click', closeLeaderboard);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeLeaderboard(); });
    return modal;
}

function closeLeaderboard() {
    getModal().style.display = 'none';
    document.body.style.overflow = '';
}

// Opens the pop-up in its loading state. `test` may be missing if it isn't loaded.
export function openLeaderboard(title, test) {
    const modal = getModal();
    byId('lbModalTitle').textContent = `${title} — Leaderboard`;
    byId('lbModalMeta').textContent = test
        ? `${test.subject} · Grade ${test.grade} · Max: ${test.max_marks}`
        : '';
    showLeaderboardMessage('Loading...');
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

export function showLeaderboardMessage(message) {
    byId('lbModalBody').innerHTML = `<tr><td colspan="4" class="loading-text">${window.esc(message)}</td></tr>`;
}

function percentColor(percent) {
    if (percent === null) return '';
    return percent >= 60 ? 'var(--secondary)' : percent >= 40 ? '#b45309' : 'var(--cadmium-red)';
}

/**
 * Fills the table.
 * @param {Array} rows - { name, rank, score, percent, percentLabel, isMe }.
 *   A row without a rank is a student with no marks, shown faded.
 */
export function showLeaderboardRows(rows) {
    byId('lbModalBody').innerHTML = rows.map(r => {
        if (!r.rank) {
            return `<tr class="data-table__row" style="opacity:0.5;">
                <td class="data-table__td">—</td>
                <td class="data-table__td--main">${window.esc(r.name)}</td>
                <td class="data-table__td">—</td>
                <td class="data-table__td">—</td>
            </tr>`;
        }
        const medal = MEDALS[r.rank] ? MEDALS[r.rank] + ' ' : '';
        const you = r.isMe ? ' <span style="font-size:0.75rem;color:var(--primary);">(you)</span>' : '';
        return `<tr class="data-table__row" style="${r.isMe ? 'background:rgba(115,147,179,0.12);' : ''}">
            <td class="data-table__td" style="font-weight:700;">${medal}${r.rank}</td>
            <td class="data-table__td--main" style="${r.isMe ? 'font-weight:700;' : ''}">${window.esc(r.name)}${you}</td>
            <td class="data-table__td">${r.score}</td>
            <td class="data-table__td" style="font-weight:600;color:${percentColor(r.percent)};">${r.percentLabel}</td>
        </tr>`;
    }).join('');
}
