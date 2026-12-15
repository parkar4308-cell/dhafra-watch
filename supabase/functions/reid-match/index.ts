// Individual Animal Re-ID Edge Function for Hima (formerly Dhafra Watch).
// Calls the researcher's Hugging Face Space (BVRA/MegaDescriptor-L-384) to embed a wildlife sighting photo,
// caches the 1536-dim vector in public.report_embeddings (pgvector), and runs match_individual_animal().
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { corsHeaders } from './cors.ts';

Deno.serve(async (req) => {
  const headers = { ...corsHeaders(req), 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers });

  try {
    const supaUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') || '';

    const userClient = createClient(supaUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: authData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !authData.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers });
    }
    const { data: isRes } = await userClient.rpc('is_researcher');
    if (isRes !== true) {
      return new Response(JSON.stringify({ error: 'Researcher access required' }), { status: 403, headers });
    }

    const body = await req.json().catch(() => ({}));
    const reportId = String(body.report_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(reportId)) {
      return new Response(JSON.stringify({ error: 'Invalid report_id' }), { status: 400, headers });
    }

    const spaceUrl = (Deno.env.get('REID_SPACE_URL') || '').trim().replace(/\/$/, '');
    if (!spaceUrl) {
      return new Response(JSON.stringify({ ok: false, reason: 'space_not_configured' }), { status: 200, headers });
    }

    const admin = createClient(supaUrl, serviceKey);
    const { data: rep, error: repErr } = await admin
      .from('reports')
      .select('id, kind, taxon_group, photo_path, organism_id')
      .eq('id', reportId)
      .single();
    if (repErr || !rep) {
      return new Response(JSON.stringify({ ok: false, reason: 'not_found' }), { status: 404, headers });
    }
    if (rep.kind !== 'sighting') {
      return new Response(JSON.stringify({ ok: false, reason: 'not_sighting' }), { status: 200, headers });
    }
    if (!rep.photo_path) {
      return new Response(JSON.stringify({ ok: false, reason: 'no_photo' }), { status: 200, headers });
    }

    let vecStr: string | null = null;
    let modelName = 'BVRA/MegaDescriptor-L-384';

    const { data: cached } = await admin
      .from('report_embeddings')
      .select('embedding, model')
      .eq('report_id', reportId)
      .maybeSingle();

    if (cached?.embedding) {
      vecStr = typeof cached.embedding === 'string'
        ? cached.embedding
        : `[${(cached.embedding as number[]).join(',')}]`;
      modelName = cached.model || modelName;
    } else {
      const { data: fileBlob, error: dlErr } = await admin.storage.from('photos').download(rep.photo_path);
      if (dlErr || !fileBlob) {
        return new Response(JSON.stringify({ ok: false, reason: 'photo_download_failed' }), { status: 200, headers });
      }

      const fd = new FormData();
      fd.append('file', fileBlob, 'sighting.jpg');
      const hfToken = (Deno.env.get('HF_TOKEN') || '').trim();
      const embedHeaders: Record<string, string> = {};
      if (hfToken) embedHeaders['Authorization'] = `Bearer ${hfToken}`;

      const res = await fetch(`${spaceUrl}/embed`, {
        method: 'POST',
        headers: embedHeaders,
        body: fd,
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) {
        return new Response(JSON.stringify({ ok: false, reason: `space_http_${res.status}` }), { status: 200, headers });
      }
      const parsed = await res.json();
      const emb = parsed?.embedding;
      if (!Array.isArray(emb) || emb.length !== 1536) {
        return new Response(JSON.stringify({ ok: false, reason: 'invalid_embedding' }), { status: 200, headers });
      }
      modelName = String(parsed.model || modelName);
      vecStr = `[${emb.map(Number).join(',')}]`;

      await admin.from('report_embeddings').upsert({
        report_id: reportId,
        embedding: vecStr,
        model: modelName,
      }, { onConflict: 'report_id' });
    }

    const { data: matches, error: matchErr } = await userClient.rpc('match_individual_animal', {
      p_embedding: vecStr,
      p_taxon_group: rep.taxon_group,
      p_limit: 3,
      p_exclude_report_id: rep.id,
    });
    if (matchErr) {
      return new Response(JSON.stringify({ ok: false, reason: 'match_error', detail: matchErr.message }), { status: 200, headers });
    }

    await admin.from('access_log').insert({
      user_id: authData.user.id,
      action: 'reid_match',
      details: { report_id: reportId, taxon_group: rep.taxon_group, match_count: (matches || []).length },
    });

    return new Response(JSON.stringify({ ok: true, model: modelName, matches: matches || [] }), { status: 200, headers });
  } catch (_err) {
    return new Response(JSON.stringify({ ok: false, reason: 'reid_unavailable' }), { status: 200, headers });
  }
});
