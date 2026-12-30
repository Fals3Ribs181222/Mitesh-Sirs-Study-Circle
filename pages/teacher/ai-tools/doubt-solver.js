import { createChat } from '../../shared/ai-chat.js';

const chat = createChat({
    question: 'doubtQuestion',
    askBtn: 'btnAskDoubt',
    status: 'doubtStatus',
    answerBox: 'doubtAnswerBox',
    answer: 'doubtAnswer',
    sources: 'doubtSources',
    sourcesList: 'doubtSourcesList',
    suggestions: 'doubtSuggestions',
    suggestionBtns: 'doubtSuggestionBtns',
    copyBtn: 'btnCopyDoubt',
}, { reuseSources: true });

export function init() {
    window.populateGradePills('doubtGrade', true);

    const getSubject = () => document.getElementById('doubtSubject').value;
    const getGrade = () => window.getSelectedGrade('doubtGrade');

    document.getElementById('btnAskDoubt')?.addEventListener('click', () => {
        const question = document.getElementById('doubtQuestion').value.trim();
        const subject = getSubject();
        const grade = getGrade();

        if (!question || !subject || !grade) {
            window.showStatus('doubtStatus', 'Please fill in subject, grade and your question.', 'error');
            return;
        }
        chat.ask(question, subject, grade);
    });

    document.getElementById('btnCopyDoubt')?.addEventListener('click', chat.copyAnswer);
    document.getElementById('btnFeedbackUp')?.addEventListener('click',   () => chat.sendFeedback('up', getSubject(), getGrade()));
    document.getElementById('btnFeedbackDown')?.addEventListener('click', () => chat.sendFeedback('down', getSubject(), getGrade()));
}

export function refresh() {}
