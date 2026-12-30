// Works out a recording's title, subject, grade and date from its file name.
//   "Accounts 11th Journal Q25 2026-05-13.mp4"
//   "12th_Accounts_Journal_Q1.mp4"
//   "Commerce Gr12 Marketing 13-05-2026.mp4"

export interface RecordingInfo {
    title: string;
    subject: string | null;
    grade: '11th' | '12th' | null; // must match profiles.grade, or students can't see the video
    recordedAt: string | null; // YYYY-MM-DD
}

const YEAR_FIRST = /(?<!\d)(20\d{2})[-_/. ](\d{1,2})[-_/. ](\d{1,2})(?!\d)/;
const DAY_FIRST = /(?<!\d)(\d{1,2})[-_/. ](\d{1,2})[-_/. ](20\d{2})(?!\d)/;
const SUBJECT = /(?<![a-z])(accounts|commerce|economics)(?![a-z])/i;
const GRADE = /(?<![a-z\d])(?:(?:grade|gr|class|std)[\s_.-]*)?(11|12)(?:th)?(?![a-z\d])/i;

function toIsoDate(year: string, month: string, day: string): string | null {
    const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    const date = new Date(`${iso}T00:00:00Z`);
    return !isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

export function parseFilename(filename: string): RecordingInfo {
    let rest = filename.replace(/\.[a-z0-9]{2,4}$/i, '');

    // The date comes out first, so that "11" or "12" in it isn't taken for the grade.
    let recordedAt: string | null = null;
    const yearFirst = rest.match(YEAR_FIRST);
    const dayFirst = rest.match(DAY_FIRST);
    if (yearFirst) {
        recordedAt = toIsoDate(yearFirst[1], yearFirst[2], yearFirst[3]);
        if (recordedAt) rest = rest.replace(yearFirst[0], ' ');
    } else if (dayFirst) {
        recordedAt = toIsoDate(dayFirst[3], dayFirst[2], dayFirst[1]);
        if (recordedAt) rest = rest.replace(dayFirst[0], ' ');
    }

    const clean = (text: string) => text.replace(/[_\-<>\s]+/g, ' ').trim(); // YouTube refuses < and >

    const subjectMatch = rest.match(SUBJECT);
    const subject = subjectMatch
        ? subjectMatch[1][0].toUpperCase() + subjectMatch[1].slice(1).toLowerCase()
        : null;
    const gradeMatch = rest.match(GRADE);
    const grade = gradeMatch ? (`${gradeMatch[1]}th` as '11th' | '12th') : null;

    let name = clean(rest);
    if (subject && gradeMatch) {
        const topic = clean(rest.replace(SUBJECT, ' ').replace(GRADE, ' '));
        name = `${subject} Grade ${gradeMatch[1]}${topic ? ` — ${topic}` : ''}`;
    }
    name ||= 'Class recording';

    // YouTube allows 100 characters. Shorten the name rather than lose the date.
    const datePart = recordedAt ? ` — ${recordedAt}` : '';
    const title = [...name].slice(0, 100 - datePart.length).join('').trim() + datePart;

    return { title, subject, grade, recordedAt };
}
