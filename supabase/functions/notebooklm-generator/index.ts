import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { action, source_id } = await req.json();
    
    if (!action || !source_id) {
      throw new Error('Missing action or source_id');
    }

    // Initialize Supabase client with user context
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization')! } } }
    );

    // Verify user is authenticated and is a teacher
    const { data: { user }, error: authError } = await supabaseClient.auth.getUser();
    if (authError || !user) throw new Error('Unauthorized');

    const { data: profile } = await supabaseClient
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    if (profile?.role !== 'teacher') {
      throw new Error('Only teachers can generate materials');
    }

    // Connect to external hosted NotebookLM MCP server
    const mcpServerUrl = Deno.env.get('MCP_SERVER_URL');
    if (!mcpServerUrl) {
      throw new Error('MCP_SERVER_URL secret is not configured.');
    }

    // Call external MCP server (placeholder for SSE/HTTP JSON-RPC depending on Transport)
    // We send a generic POST for the sake of the edge function implementation
    const mcpResponse = await fetch(mcpServerUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${Deno.env.get('MCP_SERVER_TOKEN') ?? ''}`,
      },
      body: JSON.stringify({
        action: action,
        source_ids: [source_id]
      })
    });

    if (!mcpResponse.ok) {
      throw new Error(`MCP Server error: ${await mcpResponse.text()}`);
    }

    const aiResult = await mcpResponse.json();

    // Determine type based on action
    let materialType = 'flashcards';
    if (action.includes('quiz')) materialType = 'quiz';
    if (action.includes('audio')) materialType = 'audio';

    // Save to database
    const { data: insertedData, error: dbError } = await supabaseClient
      .from('generated_materials')
      .insert({
         source_material_id: source_id,
         material_type: materialType,
         content: aiResult.result || aiResult,
         created_by: user.id
      })
      .select()
      .single();

    if (dbError) throw dbError;

    return new Response(JSON.stringify({ success: true, data: insertedData }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    });
  }
});
