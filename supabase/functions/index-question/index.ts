import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function embedText(text: string): Promise<number[]> {
    const res = await fetch("https://api.voyageai.com/v1/embeddings", {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${Deno.env.get("VOYAGE_API_KEY")}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            model: "voyage-3-lite",
            input: [text],
        }),
    });

    if (!res.ok) {
        const err = await res.json();
        throw new Error(`Voyage AI error: ${JSON.stringify(err)}`);
    }

    const data = await res.json();
    return data.data[0].embedding;
}

Deno.serve(async (req) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: corsHeaders });
    }

    try {
        const {
            question_text,
            answer_text,
            subject,
            grade,
            section,
            marks,
            question_type,
            cog_level,
            topic_tags,
            year,
            uploaded_by,
        } = await req.json();

        if (!question_text || !answer_text || !subject || !grade || !section || !marks || !question_type) {
            return new Response(
                JSON.stringify({ error: "Missing required fields: question_text, answer_text, subject, grade, section, marks, question_type" }),
                { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
        }

        const embedding = await embedText(question_text);

        const { error } = await supabase.from("question_bank").insert({
            question_text,
            answer_text,
            subject,
            grade,
            section,
            marks,
            question_type,
            cog_level:    cog_level  ?? "balanced",
            topic_tags:   topic_tags ?? [],
            year:         year       ?? null,
            uploaded_by:  uploaded_by ?? null,
            embedding,
        });

        if (error) throw new Error(`Insert error: ${error.message}`);

        return new Response(
            JSON.stringify({ success: true }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );

    } catch (err) {
        console.error("index-question error:", err.message);
        return new Response(
            JSON.stringify({ error: err.message }),
            { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
    }
});
