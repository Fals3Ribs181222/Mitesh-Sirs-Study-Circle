// Run with: node --test "supabase/functions/**/*.test.ts"
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFilename } from './filename.ts';

const cases: [string, string, string | null, string | null, string | null][] = [
    // file name, title, subject, grade, date
    ['Accounts Gr11 2025-05-13.mp4', 'Accounts Grade 11 — 2025-05-13', 'Accounts', '11th', '2025-05-13'],
    ['12th_Accounts_Journal_Q1.mp4', 'Accounts Grade 12 — Journal Q1', 'Accounts', '12th', null],
    ['Accounts_Grade_12_May_2025.mov', 'Accounts Grade 12 — May 2025', 'Accounts', '12th', null],
    ['Accounts 11 Journal Q25.mp4', 'Accounts Grade 11 — Journal Q25', 'Accounts', '11th', null],
    ['commerce 12th Marketing 13-11-2026.mp4', 'Commerce Grade 12 — Marketing — 2026-11-13', 'Commerce', '12th', '2026-11-13'],
    ['Commerce_11th_2026_12_05.mp4', 'Commerce Grade 11 — 2026-12-05', 'Commerce', '11th', '2026-12-05'],
    ['Accounts 2026-11-12.mp4', 'Accounts — 2026-11-12', 'Accounts', null, '2026-11-12'],
    ['Revision class.mp4', 'Revision class', null, null, null],
    ['Accounts 12th Q.4 <draft>', 'Accounts Grade 12 — Q.4 draft', 'Accounts', '12th', null],
    ['Accounts 11th 2026-13-45.mp4', 'Accounts Grade 11 — 2026 13 45', 'Accounts', '11th', null],
    ['.mp4', 'Class recording', null, null, null],
];

for (const [file, title, subject, grade, recordedAt] of cases) {
    test(file, () => assert.deepEqual(parseFilename(file), { title, subject, grade, recordedAt }));
}

test('keeps the title within 100 characters and keeps the date', () => {
    const { title } = parseFilename(`Accounts 11th ${'Partnership '.repeat(20)}2026-05-13.mp4`);
    assert.ok(title.length <= 100);
    assert.ok(title.endsWith('— 2026-05-13'));
});
