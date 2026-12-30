import { createChat } from '../../shared/ai-chat.js';

const chat = createChat({
    question: 'aiQuestion',
    askBtn: 'btnStudentAsk',
    status: 'aiStatus',
    answerBox: 'aiAnswerBox',
    answer: 'aiAnswer',
    sources: 'aiSources',
    sourcesList: 'aiSourcesList',
    suggestions: 'aiSuggestions',
    suggestionBtns: 'aiSuggestionBtns',
    copyBtn: 'btnCopyAI',
}, {
    onAnswered: () => { document.getElementById('btnClearAI').style.display = ''; },
});

let user;

export function init() {
    user = window.auth.getUser();
    attachListeners();

    // Consume quick-ask from home panel
    const quickAskRaw = sessionStorage.getItem('aiQuickAsk');
    if (quickAskRaw) {
        sessionStorage.removeItem('aiQuickAsk');
        try {
            const { subject, question } = JSON.parse(quickAskRaw);
            const subjectEl  = document.getElementById('aiSubject');
            const questionEl = document.getElementById('aiQuestion');
            if (subjectEl && subject)   subjectEl.value  = subject;
            if (questionEl && question) questionEl.value = question;
            if (question) setTimeout(handleAsk, 150);
        } catch (e) { /* ignore */ }
    }
}

export function refresh() {}

function attachListeners() {
    const sendFeedback = (rating) =>
        chat.sendFeedback(rating, document.getElementById('aiSubject')?.value, user?.grade);

    document.getElementById('btnStudentAsk')?.addEventListener('click', handleAsk);
    document.getElementById('btnCopyAI')?.addEventListener('click', chat.copyAnswer);
    document.getElementById('btnFeedbackUp')?.addEventListener('click', () => sendFeedback('up'));
    document.getElementById('btnFeedbackDown')?.addEventListener('click', () => sendFeedback('down'));
    document.getElementById('btnClearAI')?.addEventListener('click', clearAll);

    // Allow Enter (without Shift) to submit
    document.getElementById('aiQuestion')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleAsk();
        }
    });
}

function handleAsk() {
    const question = document.getElementById('aiQuestion')?.value.trim();
    const subject  = document.getElementById('aiSubject')?.value;

    if (!question) {
        window.showStatus('aiStatus', 'Please enter a question.', 'error');
        return;
    }
    if (!subject) {
        window.showStatus('aiStatus', 'Please select a subject.', 'error');
        return;
    }
    return chat.ask(question, subject, user.grade);
}

function clearAll() {
    chat.clear();
    document.getElementById('btnClearAI').style.display = 'none';
}
