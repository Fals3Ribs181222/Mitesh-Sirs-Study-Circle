// Runs in place of the AI functions while the AI features are switched off.
// See Documentation/15-RAG-Pipeline-and-AI-Tools.md for how to bring them back.
const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve((req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    return new Response(JSON.stringify({ error: "The AI features are switched off." }), {
        status: 410,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
});
