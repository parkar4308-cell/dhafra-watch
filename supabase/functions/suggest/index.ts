// Gemini Vision suggestion Edge Function for Hima (formerly Dhafra Watch).
// Suggests litter_type or wildlife taxon/species + person_visible privacy check.
// Writes to public.ai_suggestions with the service role so client triggers verify AI provenance.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { corsHeaders } from './cors.ts';

const LITTER_ENUM = ['plastic', 'fishing_net_or_line', 'cans_or_metal', 'glass', 'charcoal_or_food', 'other_litter'];
const TAXON_ENUM = ['bird', 'reptile', 'mammal', 'marine', 'insect', 'plant', 'other'];
const KIND_ENUM = ['litter', 'sighting', 'both', 'unclear'];

const PROMPT = `You label one photo for a litter and wildlife reporting app used in Al Dhafra, Abu Dhabi, UAE.
Return only JSON that matches the schema. No other text.
kind: one of "litter", "sighting", "both", "unclear".
litter_type: one of "plastic", "fishing_net_or_line", "cans_or_metal", "glass", "charcoal_or_food", "other_litter", or null.
taxon_group: one of "bird", "reptile", "mammal", "marine", "insect", "plant", "other", or null.
species_common and species_scientific: your best guess only if the animal or plant is clearly visible; otherwise null.
confidence: a number from 0 to 1 for your main label.
person_visible: true if any person, face or number plate is visible.
If you are unsure, use kind "unclear" and confidence below 0.3. Never guess a location.`;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    kind: { type: 'STRING', enum: KIND_ENUM },
    litter_type: { type: 'STRING', nullable: true },
    taxon_group: { type: 'STRING', nullable: true },
    species_common: { type: 'STRING', nullable: true },
    species_scientific: { type: 'STRING', nullable: true },
    confidence: { type: 'NUMBER' },
    person_visible: { type: 'BOOLEAN' },
  },
  required: ['kind', 'confidence', 'person_visible'],
};

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function decodeBase64(b64: string): Uint8Array {
  const clean = b64.replace(/^data:image\/[a-z+]+;base64,/i, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function callGemini(model: string, apiKey: string, imageB64: string, kindHint: string) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: `${PROMPT}\nThe user's hint (may be wrong): ${kindHint}.` },
            { inlineData: { mimeType: 'image/jpeg', data: imageB64 } },
          ],
        }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 512,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
    },
  );
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    console.error('Gemini error', model, res.status, errTxt.slice(0, 200));
    throw Object.assign(new Error(`Gemini ${res.status}`), { status: res.status });
  }
  const json = await res.json();
  const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!txt) throw new Error('Empty Gemini payload');
  return { parsed: JSON.parse(txt), model };
}

async function callOpenRouter(apiKey: string, model: string, imageB64: string, kindHint: string) {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 256,
      response_format: { type: 'json_object' },
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: `${PROMPT}\nUser hint: ${kindHint}. Respond strictly as JSON.` },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageB64}` } },
        ],
      }],
    }),
  });
  if (!res.ok) throw Object.assign(new Error(`OpenRouter ${res.status}`), { status: res.status });
  const json = await res.json();
  const txt = json?.choices?.[0]?.message?.content;
  if (!txt) throw new Error('Empty OpenRouter payload');
  return { parsed: JSON.parse(txt), model };
}

function sanitise(raw: Record<string, unknown>) {
  const kind = KIND_ENUM.includes(String(raw.kind)) ? String(raw.kind) : 'unclear';
  const litter_type = LITTER_ENUM.includes(String(raw.litter_type)) ? String(raw.litter_type) : null;
  const taxon_group = TAXON_ENUM.includes(String(raw.taxon_group)) ? String(raw.taxon_group) : null;
  const species_common = typeof raw.species_common === 'string' ? raw.species_common.slice(0, 80) : null;
  const species_scientific = typeof raw.species_scientific === 'string' ? raw.species_scientific.slice(0, 80) : null;
  const confidence = Math.max(0, Math.min(1, Number(raw.confidence) || 0));
  const person_visible = Boolean(raw.person_visible);
  const label = species_common || litter_type || taxon_group || null;
  return { kind, litter_type, taxon_group, species_common, species_scientific, confidence, person_visible, label };
}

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
    const uid = authData.user.id;

    const body = await req.json();
    const { image_b64, photo_hash, kind_hint = 'unknown' } = body || {};
    if (!image_b64 || !photo_hash || !/^[0-9a-f]{64}$/.test(photo_hash)) {
      return new Response(JSON.stringify({ error: 'Invalid input' }), { status: 400, headers });
    }

    const bytes = decodeBase64(image_b64);
    if (bytes.byteLength > 700_000) {
      return new Response(JSON.stringify({ error: 'Image too large' }), { status: 400, headers });
    }
    const actualHash = await sha256Hex(bytes);
    if (actualHash !== photo_hash) {
      return new Response(JSON.stringify({ error: 'Photo hash mismatch' }), { status: 400, headers });
    }

    const admin = createClient(supaUrl, serviceKey);
    const { data: cached } = await admin
      .from('ai_suggestions')
      .select('kind_hint, label, taxon_group, confidence, candidates, model')
      .eq('user_id', uid)
      .eq('photo_hash', photo_hash)
      .maybeSingle();
    if (cached) {
      return new Response(JSON.stringify({ suggestion: cached.candidates || cached, cached: true }), { status: 200, headers });
    }

    const since = new Date(Date.now() - 86_400_000).toISOString();
    const { count } = await admin
      .from('ai_suggestions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', uid)
      .gte('created_at', since);
    if ((count || 0) >= 30) {
      return new Response(JSON.stringify({ suggestion: null, reason: 'daily_limit' }), { status: 200, headers });
    }

    const gemKey = Deno.env.get('GEMINI_API_KEY');
    const models = [...new Set([
      Deno.env.get('GEMINI_MODEL'),
      Deno.env.get('GEMINI_FALLBACK_MODEL'),
      // Dec 15, 2026: Google withdrew 2.5 models for new users (404, "use gemini-3.5-flash-lite").
      'gemini-3.5-flash-lite',
      'gemini-3-flash-preview',
      'gemini-2.5-flash-lite',
    ].filter(Boolean))] as string[];
    const orKey = Deno.env.get('OPENROUTER_API_KEY');
    const orModel = Deno.env.get('OPENROUTER_MODEL') || 'qwen/qwen2.5-vl-7b-instruct:free';

    if (!gemKey && !orKey) {
      return new Response(JSON.stringify({ suggestion: null, reason: 'disabled' }), { status: 200, headers });
    }

    const cleanB64 = String(image_b64).replace(/^data:image\/[a-z+]+;base64,/i, '');
    let out: { parsed: Record<string, unknown>; model: string } | null = null;

    if (gemKey) {
      for (const m of models) {
        try {
          out = await callGemini(m, gemKey, cleanB64, String(kind_hint));
          break;
        } catch (_e) { /* try next Gemini model */ }
      }
    }
    if (!out && orKey) {
      try {
        out = await callOpenRouter(orKey, orModel, cleanB64, String(kind_hint));
      } catch (_e3) { /* fall through */ }
    }
    if (!out) {
      return new Response(JSON.stringify({ suggestion: null, reason: 'unavailable' }), { status: 200, headers });
    }

    const clean = sanitise(out.parsed);
    await admin.from('ai_suggestions').upsert({
      user_id: uid,
      photo_hash,
      kind_hint: clean.kind,
      label: clean.label,
      taxon_group: clean.taxon_group,
      confidence: clean.confidence,
      candidates: clean,
      model: out.model,
    }, { onConflict: 'user_id,photo_hash' });

    return new Response(JSON.stringify({ suggestion: clean, model: out.model }), { status: 200, headers });
  } catch (_err) {
    return new Response(JSON.stringify({ suggestion: null, reason: 'invalid' }), { status: 200, headers });
  }
});
