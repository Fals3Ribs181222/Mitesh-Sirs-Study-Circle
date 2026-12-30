// AI chat shared by the student "Ask AI" tab and the teacher "Doubt Solver" tab.

const SUGGESTIONS_MARKER = '---SUGGESTIONS---';
const byId = (id) => document.getElementById(id);

export function renderMarkdown(text) {
    if (typeof marked !== 'undefined' && typeof DOMPurify !== 'undefined') {
        return DOMPurify.sanitize(marked.parse(text));
    }
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Sends a question to the rag-query function. Calls onChunk(text) as the answer
// arrives, then onDone({ fullText, sources, suggestions, sessionChunks }).
async function ragQueryStream(body, onChunk, onDone) {
    const { data: { session } } = await window.supabaseClient.auth.getSession();
    const res = await fetch(`${window.CONFIG.SUPABASE_URL}/functions/v1/rag-query`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify(body)
    });

    if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Request failed');
    }

    // Cache hit returns JSON; stream returns text/event-stream
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
        const data = await res.json();
        onChunk(data.answer);
        onDone({ fullText: data.answer, sources: data.sources || [], suggestions: data.suggestions || [] });
        return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const jsonStr = line.slice(6).trim();
            if (!jsonStr) continue;

            try {
                const evt = JSON.parse(jsonStr);
                if (evt.text) {
                    fullText += evt.text;
                    onChunk(evt.text);
                }
                if (evt.done) {
                    onDone({
                        fullText,
                        sources: evt.sources || [],
                        suggestions: evt.suggestions || [],
                        sessionChunks: evt.session_chunks
                    });
                }
                if (evt.error) throw new Error(evt.error);
            } catch (e) {
                if (e.message && e.message !== 'Unexpected end of JSON input') throw e;
            }
        }
    }
}

/**
 * Creates one chat, which remembers its last three questions.
 *
 * @param {object} ids - element ids: question, askBtn, status, answerBox, answer,
 *   sources, sourcesList, suggestions, suggestionBtns, copyBtn
 * @param {object} options
 * @param {boolean} options.reuseSources - send the passages found for the first
 *   question again with follow-up questions
 * @param {function} options.onAnswered - called after each complete answer
 */
export function createChat(ids, { reuseSources = false, onAnswered } = {}) {
    let history = [];
    let sessionChunks = null;
    let last = { question: '', answer: '' };

    function resetFeedbackButtons() {
        ['btnFeedbackUp', 'btnFeedbackDown'].forEach(id => {
            const btn = byId(id);
            if (btn) { btn.disabled = false; btn.style.background = ''; btn.style.color = ''; }
        });
    }

    function showSources(sources) {
        if (sources.length === 0) return;
        byId(ids.sourcesList).textContent = sources.map(s => s.title).join(', ');
        byId(ids.sources).style.display = 'block';
    }

    function showSuggestions(suggestions) {
        if (suggestions.length === 0) return;
        const container = byId(ids.suggestionBtns);
        container.innerHTML = '';
        suggestions.forEach(q => {
            const btn = document.createElement('button');
            btn.className = 'btn btn--outline btn--sm';
            btn.textContent = q;
            btn.addEventListener('click', () => {
                byId(ids.question).value = q;
                byId(ids.askBtn).click();
            });
            container.appendChild(btn);
        });
        byId(ids.suggestions).style.display = 'block';
    }

    async function ask(question, subject, grade) {
        const btn = byId(ids.askBtn);
        const answerBox = byId(ids.answerBox);
        const answerEl = byId(ids.answer);

        if (history.length === 0) sessionChunks = null;

        btn.disabled = true;
        btn.textContent = 'Thinking...';
        byId(ids.sources).style.display = 'none';
        byId(ids.suggestions).style.display = 'none';
        answerEl.innerHTML = '';
        window.showStatus(ids.status, '', 'success');
        resetFeedbackButtons();
        answerBox.style.display = 'block';

        const body = {
            query: question, subject, grade, mode: 'doubt',
            conversation_history: history.slice(-3)
        };
        if (reuseSources && sessionChunks) body.session_chunks = sessionChunks;

        let accumulated = '';
        try {
            await ragQueryStream(
                body,
                (text) => {
                    accumulated += text;
                    answerEl.innerHTML = renderMarkdown(accumulated.split(SUGGESTIONS_MARKER)[0]);
                },
                (result) => {
                    const answer = result.fullText.split(SUGGESTIONS_MARKER)[0].trim();
                    history.push({ question, answer });
                    if (history.length > 3) history.shift();
                    if (result.sessionChunks) sessionChunks = result.sessionChunks;
                    last = { question, answer };

                    answerEl.innerHTML = renderMarkdown(answer);
                    showSources(result.sources);
                    showSuggestions(result.suggestions);
                    onAnswered?.();
                }
            );
        } catch (err) {
            window.showStatus(ids.status, err.message || 'Something went wrong. Please try again.', 'error');
            answerBox.style.display = 'none';
        } finally {
            btn.disabled = false;
            btn.textContent = '✨ Ask AI';
        }
    }

    async function sendFeedback(rating, subject, grade) {
        try {
            await window.api.post('doubt_feedback', {
                user_id: window.auth.getUser()?.id,
                question: last.question,
                answer: last.answer,
                subject,
                grade,
                rating,
            });
            const up = byId('btnFeedbackUp');
            const down = byId('btnFeedbackDown');
            up.disabled = true;
            down.disabled = true;
            const chosen = rating === 'up' ? up : down;
            chosen.style.background = 'var(--primary)';
            chosen.style.color = 'white';
        } catch (e) {
            console.error('Feedback error:', e);
        }
    }

    function copyAnswer() {
        const text = byId(ids.answer)?.innerText;
        if (!text) return;
        navigator.clipboard.writeText(text);
        const btn = byId(ids.copyBtn);
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = 'Copy', 2000);
    }

    function clear() {
        byId(ids.question).value = '';
        byId(ids.answer).innerHTML = '';
        [ids.answerBox, ids.sources, ids.suggestions].forEach(id => { byId(id).style.display = 'none'; });
        window.showStatus(ids.status, '', 'success');
        history = [];
        last = { question: '', answer: '' };
    }

    return { ask, sendFeedback, copyAnswer, clear };
}
