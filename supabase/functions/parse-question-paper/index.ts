import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { extractText as extractPdfText } from "https://esm.sh/unpdf";

const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SECTION_MARKS: Record<string, number> = { A: 1, B: 4, C: 8 };

// ── Tool definition ───────────────────────────────────────────
const tools = [{
    name: "save_question",
    description: "Save one extracted question and its model answer from the paper.",
    input_schema: {
        type: "object",
        properties: {
            section: {
                type: "string",
                enum: ["A", "B", "C"],
                description: "Paper section. A = 1 mark, B = 4 marks, C = 8 marks.",
            },
            question_type: {
                type: "string",
                enum: [
                    "mcq", "assertion-reason", "true-false", "analogy",
                    "fill-blank", "state-term",
                    "distinction", "case-identify", "enumerate", "case-scenario",
                    "case-passage", "two-part", "long-enumerate",
                ],
                description: "Best-match question type.",
            },
            question_text: {
                type: "string",
                description: "Complete question text including all options and sub-parts.",
            },
            answer_text: {
                type: "string",
                description: "Model answer. Use marking scheme if present; otherwise generate an ISC-style answer.",
            },
        },
        required: ["section", "question_type", "question_text", "answer_text"],
    },
}];

// ── PDF text extraction ───────────────────────────────────────
async function extractTextFromPdf(url: string): Promise<string> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to fetch PDF: ${res.status}`);
    const buffer = await res.arrayBuffer();
    const { text } = await extractPdfText(new Uint8Array(buffer), { mergePages: true });
    if (!text || text.trim().length < 50) {
        throw new Error("PDF appears empty or is a scanned image — only digital PDFs are supported.");
    }
    return text;
}

// ── Agentic tool-use loop ─────────────────────────────────────
async function extractQuestionsWithTools(
    text: string,
    subject: string,
    grade: string,
): Promise<any[]> {
    const systemPrompt = `You are parsing an ISC ${subject} exam paper for Class ${grade}.

Your job: call save_question() for EVERY question in the paper — Section A, B, and C.

Rules:
- Call save_question() once per question. Do NOT batch multiple questions in one call.
- Include ALL alternatives (OR questions) as separate calls.
- Section A: split grouped MCQs into individual save_question() calls.
- For MCQs: include all 4 options in question_text; state the correct option in answer_text.
- For Assertion-Reason: state which option (A/B/C/D) is correct and why in answer_text.
- For distinctions: provide a 4-point distinction in answer_text.
- For case questions: include the full case passage in question_text.
- If no marking scheme is visible, generate a concise ISC-style model answer from your knowledge.
- Plain text only — no markdown, no asterisks.
- When you have called save_question() for every question, stop.`;

    const messages: any[] = [{
        role: "user",
        content: `${systemPrompt}\n\nPaper text:\n${text.slice(0, 30000)}`,
    }];

    const collected: any[] = [];
    const MAX_ROUNDS = 15;

    for (let round = 0; round < MAX_ROUNDS; round++) {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
                "x-api-key":         Deno.env.get("ANTHROPIC_API_KEY")!,
                "anthropic-version": "2023-06-01",
                "content-type":      "application/json",
            },
            body: JSON.stringify({
                model:       "claude-sonnet-4-6",
                max_tokens:  4096,
                tools,
                tool_choice: { type: "auto" },
                messages,
            }),
        });

        if (!res.ok) {
            const err = await res.json();
            throw new Error(`Claude API error: ${JSON.stringify(err)}`);
        }

        const response = await res.json();
        messages.push({ role: "assistant", content: response.content });

        // Collect all tool calls from this round
        const toolResults: any[] = [];
        for (const block of response.content) {
            if (block.type === "tool_use" && block.name === "save_question") {
                collected.push(block.input);
                toolResults.push({
                    type:        "tool_result",
                    tool_use_id: block.id,
                    content:     "Saved.",
                });
            }
        }

        if (toolResults.length > 0) {
            messages.push({ role: "user", content: toolResults });
        }

        // Stop when Claude is done
        if (response.stop_reason === "end_turn") break;
        if (response.stop_reason !== "tool_use")  break;
    }

    if (collected.length === 0) {
        throw new Error("No questions could be extracted. Check the PDF is a digital (not scanned) ISC paper.");
    }

    return collected;
}

// ── Batch embed ───────────────────────────────────────────────
async function embedBatch(texts: string[]): Promise<number[][]> {
    const BATCH = 64;
    const all: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
        const res = await fetch("https://api.voyageai.com/v1/embeddings", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${Deno.env.get("VOYAGE_API_KEY")}`,
                "Content-Type":  "application/json",
            },
            body: JSON.stringify({ model: "voyage-3-lite", input: texts.slice(i, i + BATCH) }),
        });
        if (!res.ok) {
            const err = await res.json();
            throw new Error(`Voyage AI error: ${JSON.stringify(err)}`);
        }
        const data = await res.json();
        all.push(...data.data.map((d: any) => d.embedding));
    }
    return all;
}

// ── Handler ───────────────────────────────────────────────────
Deno.serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    try {
        const { file_url, subject, grade, year, uploaded_by } = await req.json();

        if (!file_url || !subject || !grade) {
            return new Response(
                JSON.stringify({ error: "Missing required fields: file_url, subject, grade" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        // 1. Extract PDF text
        const text = await extractTextFromPdf(file_url);

        // 2. Extract questions via tool use (no JSON parsing)
        const questions = await extractQuestionsWithTools(text, subject, grade);

        // 3. Validate
        const valid = questions.filter(q =>
            q.section && SECTION_MARKS[q.section] &&
            q.question_text?.trim() &&
            q.answer_text?.trim()
        ).map(q => ({
            subject,
            grade,
            section:       q.section,
            marks:         SECTION_MARKS[q.section],
            question_type: q.question_type ?? "enumerate",
            cog_level:     "balanced",
            topic_tags:    [],
            year:          year ? parseInt(year, 10) : null,
            question_text: q.question_text.trim(),
            answer_text:   q.answer_text.trim(),
            uploaded_by:   uploaded_by ?? null,
        }));

        if (valid.length === 0) {
            throw new Error("No valid questions found after extraction.");
        }

        // 4. Embed all questions
        const embeddings = await embedBatch(valid.map(q => q.question_text));

        // 5. Insert
        const rows = valid.map((q, i) => ({ ...q, embedding: embeddings[i] }));
        const { error } = await supabase.from("question_bank").insert(rows);
        if (error) throw new Error(`DB insert error: ${error.message}`);

        return new Response(
            JSON.stringify({ success: true, imported: rows.length }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );

    } catch (err) {
        console.error("parse-question-paper error:", err.message);
        return new Response(
            JSON.stringify({ error: err.message }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
