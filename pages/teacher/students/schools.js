let allSchools = [];

async function loadSchools() {
    const tbody = document.getElementById('schoolsTableBody');
    const btnRefresh = document.getElementById('btnRefreshSchools');
    if (!tbody) return;

    if (btnRefresh) { btnRefresh.disabled = true; btnRefresh.textContent = 'Refreshing...'; }
    window.tableLoading('schoolsTableBody', 3, 'Loading schools...');

    const response = await window.api.get('schools');

    if (btnRefresh) { btnRefresh.disabled = false; btnRefresh.textContent = 'Refresh List'; }

    if (response.success) {
        allSchools = (response.data || []).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        renderSchoolsTable();
    } else {
        window.showStatus('schoolsStatus', response.error || 'Failed to load schools.', 'error');
    }
}

function renderSchoolsTable() {
    const tbody = document.getElementById('schoolsTableBody');
    if (!tbody) return;

    if (allSchools.length === 0) {
        window.tableLoading('schoolsTableBody', 3, 'No schools found.');
        return;
    }

    tbody.innerHTML = allSchools.map(s => `
        <tr class="data-table__row">
            <td class="data-table__td--main">${window.esc(s.name)}</td>
            <td class="data-table__td">
                <span style="font-weight:600; color:${s.active ? 'var(--primary)' : 'var(--text-muted)'};">
                    ${s.active ? 'Active' : 'Inactive'}
                </span>
            </td>
            <td class="data-table__td" style="text-align:right;">
                <button class="btn btn--outline btn--sm" data-action="toggle" data-id="${s.id}" data-active="${s.active}">
                    ${s.active ? 'Deactivate' : 'Activate'}
                </button>
                <button class="btn btn--outline btn--sm" data-action="delete" data-id="${s.id}" data-name="${window.esc(s.name)}" style="color:var(--danger);border-color:var(--danger);">
                    Delete
                </button>
            </td>
        </tr>`).join('');
}

async function toggleSchool(id, currentActive) {
    const response = await window.api.patch('schools', id, { active: !currentActive });
    if (response.success) {
        const school = allSchools.find(s => s.id === id);
        if (school) school.active = !currentActive;
        renderSchoolsTable();
    } else {
        window.showStatus('schoolsStatus', response.error || 'Failed to update school.', 'error');
    }
}

async function deleteSchool(id, name) {
    if (!confirm(`Delete school "${name}"? This cannot be undone.`)) return;
    const { error } = await window.supabaseClient.from('schools').delete().eq('id', id);
    if (error) {
        window.showStatus('schoolsStatus', error.message || 'Failed to delete school.', 'error');
        return;
    }
    loadSchools();
}

export function init() {
    loadSchools();

    document.getElementById('btnRefreshSchools')?.addEventListener('click', loadSchools);

    document.getElementById('addSchoolForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const input = document.getElementById('newSchoolName');
        const btn = document.getElementById('btnAddSchool');
        const name = input.value.trim();
        if (!name) return;

        btn.disabled = true;
        btn.textContent = 'Adding...';

        const response = await window.api.post('schools', { name });

        btn.disabled = false;
        btn.textContent = 'Add School';

        if (response.success) {
            window.safeFormReset(document.getElementById('addSchoolForm'));
            loadSchools();
        } else {
            window.showStatus('schoolsStatus', response.error || 'Failed to add school.', 'error');
        }
    });

    document.getElementById('schoolsTable')?.addEventListener('click', (e) => {
        const toggleBtn = e.target.closest('[data-action="toggle"]');
        if (toggleBtn) {
            toggleSchool(toggleBtn.dataset.id, toggleBtn.dataset.active === 'true');
            return;
        }
        const deleteBtn = e.target.closest('[data-action="delete"]');
        if (deleteBtn) {
            deleteSchool(deleteBtn.dataset.id, deleteBtn.dataset.name);
        }
    });
}

export function refresh() {
    loadSchools();
}
