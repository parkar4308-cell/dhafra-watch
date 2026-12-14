// Event Scout Edge Function for Dhafra Watch.
// Mode 1 ("scan"): Fetches configured public Luma .ics / RSS feeds, batches candidates into 1 Gemini Flash-Lite
//                  call to filter for UAE/Al Dhafra environmental events, deduplicates by source_url, inserts as 'unverified'.
// Mode 2 ("extract"): Extracts structured event fields from a pasted public URL or a WhatsApp/Instagram flyer screenshot
//                     so hosts can auto-fill the Host Event sheet without social-media scraping.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { corsHeaders } from './cors.ts';

const EVENT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    is_environment_event: { type: 'BOOLEAN' },
    title: { type: 'STRING' },
    starts_at: { type: 'STRING', nullable: true },
    location_text: { type: 'STRING', nullable: true },
    organiser_name: { type: 'STRING', nullable: true },
    category: { type: 'STRING', enum: ['cleanup', 'wildlife', 'camping', 'restoration', 'other'] },
    site_slug: { type: 'STRING', nullable: true },
    description: { type: 'STRING', nullable: true },
  },
  required: ['is_environment_event', 'title', 'category'],
};

function parseIcsEvents(icsText: string, sourceFeed: string) {
  const blocks = icsText.split(/BEGIN:VEVENT/i).slice(1);
  return blocks.slice(0, 20).map((b) => {
    const get = (k: string) => {
      const m = b.match(new RegExp(`^${k}(?:;[^:]*)?:(.*)$`, 'mi'));
      return m ? m[1].trim().replace(/\\n/g, ' ').replace(/\\,/g, ',') : '';
    };
    return {
      title: get('SUMMARY'),
      starts_at: get('DTSTART'),
      location_text: get('LOCATION'),
      description: get('DESCRIPTION').slice(0, 280),
      source_url: get('URL') || `${sourceFeed}#${get('UID')}`,
    };
  }).filter((e) => e.title);
}

async function geminiJson(prompt: string, schema: unknown, imageB64?: string) {
  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!apiKey) return null;
  const models = [...new Set([
    Deno.env.get('GEMINI_MODEL'),
    'gemini-3-flash-preview',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
  ].filter(Boolean))] as string[];
  const parts: unknown[] = [{ text: prompt }];
  if (imageB64) {
    parts.push({ inlineData: { mimeType: 'image/jpeg', data: imageB64.replace(/^data:image\/[a-z+]+;base64,/i, '') } });
  }
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 1024,
              responseMimeType: 'application/json',
              responseSchema: schema,
            },
          }),
        },
      );
      if (!res.ok) continue;
      const json = await res.json();
      const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (txt) return JSON.parse(txt);
    } catch (_e) { /* try next model */ }
  }
  return null;
}

Deno.serve(async (req) => {
  const headers = { ...corsHeaders(req), 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers });

  try {
    const supaUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const authHeader = req.headers.get('Authorization') || '';
    const body = await req.json().catch(() => ({}));
    const mode = body.mode || 'extract';

    if (mode === 'extract') {
      const userClient = createClient(supaUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
      const { data: authData } = await userClient.auth.getUser();
      if (!authData.user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers });

      let pageText = '';
      if (body.url && /^https?:\/\//i.test(body.url)) {
        const resp = await fetch(body.url, { signal: AbortSignal.timeout(5000) }).catch(() => null);
        if (resp?.ok) {
          const html = await resp.text();
          pageText = html.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .slice(0, 3500);
        }
      }

      const prompt = `Extract an event for Al Dhafra / UAE environmental activities (beach cleanups, wildlife walks, camping, mangrove planting).
Known sites slugs: mirfa-beach, tal-moreeb, marawah-coast, sir-bani-yas-shore.
Return ISO-8601 starts_at if found (timezone +04:00), or null.
${pageText ? `Web page text: ${pageText}` : 'Extract details from the attached event flyer image.'}`;

      const extracted = await geminiJson(prompt, EVENT_SCHEMA, body.image_b64);
      return new Response(JSON.stringify({ event: extracted }), { status: 200, headers });
    }

    if (mode === 'scan') {
      const cronSecret = Deno.env.get('SCOUT_CRON_SECRET');
      const givenSecret = req.headers.get('x-scout-secret') || '';
      let authorized = !!(cronSecret && givenSecret && givenSecret === cronSecret);
      if (!authorized && authHeader) {
        const userClient = createClient(supaUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
        const { data: isRes } = await userClient.rpc('is_researcher');
        authorized = isRes === true;
      }
      if (!authorized) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers });
      }

      const feedUrls = (Deno.env.get('EVENT_FEED_URLS') || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!feedUrls.length) {
        return new Response(JSON.stringify({ inserted: 0, message: 'No EVENT_FEED_URLS configured' }), { status: 200, headers });
      }
      const candidates: Array<Record<string, string>> = [];
      for (const url of feedUrls.slice(0, 6)) {
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) }).catch(() => null);
        if (!res?.ok) continue;
        const txt = await res.text();
        if (txt.includes('BEGIN:VEVENT')) candidates.push(...parseIcsEvents(txt, url));
      }
      if (!candidates.length) {
        return new Response(JSON.stringify({ inserted: 0, scanned: 0 }), { status: 200, headers });
      }

      const batchSchema = {
        type: 'OBJECT',
        properties: {
          kept: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                index: { type: 'INTEGER' },
                is_environment_event: { type: 'BOOLEAN' },
                category: { type: 'STRING', enum: ['cleanup', 'wildlife', 'camping', 'restoration', 'other'] },
                site_slug: { type: 'STRING', nullable: true },
              },
              required: ['index', 'is_environment_event', 'category'],
            },
          },
        },
        required: ['kept'],
      };

      const verdict = await geminiJson(
        `Filter these UAE/Al Dhafra event candidates. Keep ONLY genuine environmental volunteering, clean-up, wildlife, or leave-no-trace camping events:\n${JSON.stringify(candidates.map((c, index) => ({ index, title: c.title, location: c.location_text, description: c.description })))}`,
        batchSchema,
      );

      const admin = createClient(supaUrl, serviceKey);
      const { data: sites } = await admin.from('sites').select('id, slug');
      const siteBySlug = new Map((sites || []).map((s: { id: string; slug: string }) => [s.slug, s.id]));

      let inserted = 0;
      for (const item of verdict?.kept || []) {
        if (!item.is_environment_event) continue;
        const src = candidates[item.index];
        if (!src || !src.starts_at) continue;
        const { error } = await admin.from('events').upsert({
          site_id: item.site_slug ? siteBySlug.get(item.site_slug) || null : null,
          title: src.title.slice(0, 120),
          description: src.description.slice(0, 600),
          starts_at: new Date(src.starts_at).toISOString(),
          location_text: src.location_text.slice(0, 120),
          source_url: src.source_url,
          luma_url: src.source_url.includes('lu.ma') ? src.source_url : null,
          category: item.category,
          status: 'unverified',
        }, { onConflict: 'source_url', ignoreDuplicates: true });
        if (!error) inserted++;
      }
      return new Response(JSON.stringify({ scanned: candidates.length, inserted }), { status: 200, headers });
    }

    return new Response(JSON.stringify({ error: 'Unknown mode' }), { status: 400, headers });
  } catch (_err) {
    return new Response(JSON.stringify({ event: null, error: 'Scout unavailable' }), { status: 200, headers });
  }
});
