// Event Scout Edge Function for Hima (formerly Dhafra Watch).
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

function parseIcsDate(raw: string): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i);
  if (compact) {
    const [, y, m, d, hh = '09', mm = '00', ss = '00', z] = compact;
    const iso = `${y}-${m}-${d}T${hh}:${mm}:${ss}${z ? 'Z' : '+04:00'}`;
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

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

// WordPress-style RSS news feeds (UAE NGOs announce clean-ups as posts). The date comes from the text later.
function parseRssItems(xml: string, sourceFeed: string) {
  const strip = (v: string) => v.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#\d+;|&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
  const items = xml.split(/<item[\s>]/i).slice(1, 16);
  return items.map((b) => {
    const get = (tag: string) => (b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i')) || [])[1] || '';
    return {
      title: strip(get('title')).slice(0, 160),
      starts_at: '',
      location_text: '',
      description: strip(get('description')).slice(0, 400),
      source_url: strip(get('link')) || `${sourceFeed}#${strip(get('guid'))}`,
      published: strip(get('pubDate')),
    };
  }).filter((e) => e.title);
}

async function geminiJson(prompt: string, schema: unknown, imageB64?: string) {
  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!apiKey) return null;
  const models = [...new Set([
    Deno.env.get('GEMINI_MODEL'),
    // Dec 15, 2026: Google withdrew 2.5 models for new users (404, "use gemini-3.5-flash-lite").
    'gemini-3.5-flash-lite',
    'gemini-3-flash-preview',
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


// Only event pages from known organisers are fetched (no arbitrary URLs: SSRF and cost).
// Extra hosts can be added with the EVENT_URL_ALLOWLIST secret (comma separated).
const DEFAULT_HOSTS = ['lu.ma', 'luma.com', 'eventbrite.com', 'eventbrite.ae',
  'volunteers.ae', 'leadersofchange.ae', 'emiratesnaturewwf.ae', 'ead.gov.ae', 'eeg-uae.org', 'azraqme.org',
  'tadweer.ae', 'dewa.gov.ae', 'goumbook.com', 'uaeyearof.ae', 'theclimatetribe.org'];
function allowedHost(raw: string): boolean {
  let host = '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    host = u.hostname.toLowerCase();
  } catch { return false; }
  const extra = (Deno.env.get('EVENT_URL_ALLOWLIST') || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  return [...DEFAULT_HOSTS, ...extra].some((h) => host === h || host.endsWith('.' + h));
}
const MAX_PAGE_BYTES = 400_000;
const MAX_IMAGE_B64 = 1_500_000;   // about 1.1 MB of JPEG
const EXTRACTS_PER_DAY = 10;

async function readCapped(resp: Response, max: number): Promise<string> {
  const reader = resp.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value); size += value.length;
  }
  reader.cancel().catch(() => {});
  const all = new Uint8Array(Math.min(size, max));
  let off = 0;
  for (const c of chunks) { const part = c.subarray(0, all.length - off); all.set(part, off); off += part.length; if (off >= all.length) break; }
  return new TextDecoder().decode(all);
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
      const uid = authData.user.id;

      if (body.url && !allowedHost(String(body.url))) {
        return new Response(JSON.stringify({ error: 'Paste a link from Luma, Eventbrite or a known UAE organiser, or add a flyer photo instead.' }), { status: 400, headers });
      }
      if (body.image_b64 && String(body.image_b64).length > MAX_IMAGE_B64) {
        return new Response(JSON.stringify({ error: 'That flyer image is too large. Take a smaller photo.' }), { status: 413, headers });
      }
      if (!body.url && !body.image_b64) {
        return new Response(JSON.stringify({ error: 'Add an event link or a flyer photo.' }), { status: 400, headers });
      }

      // Per-person daily cap, counted in access_log (service role).
      const adminX = createClient(supaUrl, serviceKey);
      const since = new Date(Date.now() - 86_400_000).toISOString();
      const { count } = await adminX.from('access_log').select('id', { count: 'exact', head: true })
        .eq('user_id', uid).eq('action', 'event_extract').gte('created_at', since);
      if ((count || 0) >= EXTRACTS_PER_DAY) {
        return new Response(JSON.stringify({ error: `You can read ${EXTRACTS_PER_DAY} event links or flyers a day. Fill the form by hand for now.` }), { status: 429, headers });
      }
      await adminX.from('access_log').insert({ user_id: uid, action: 'event_extract', details: { url: body.url ? String(body.url).slice(0, 200) : null, image: Boolean(body.image_b64) } });

      let pageText = '';
      if (body.url) {
        const resp = await fetch(String(body.url), { signal: AbortSignal.timeout(5000), redirect: 'follow' }).catch(() => null);
        // A redirect may not leave the allowlist.
        if (resp?.ok && allowedHost(resp.url || String(body.url))) {
          const html = await readCapped(resp, MAX_PAGE_BYTES);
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
      const admin = createClient(supaUrl, serviceKey);
      const cronSecret = Deno.env.get('SCOUT_CRON_SECRET');
      const givenSecret = req.headers.get('x-scout-secret') || '';
      let authorized = !!(cronSecret && givenSecret && givenSecret === cronSecret);
      if (!authorized && givenSecret) {
        const { data: vaultOk } = await admin.rpc('verify_cron_secret', { p_secret: givenSecret });
        authorized = vaultOk === true;
      }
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
        const now = Date.now();
        if (txt.includes('BEGIN:VEVENT')) {
          // Luma feeds return the whole history: keep only events that have not started yet.
          candidates.push(...parseIcsEvents(txt, url).filter((e) => {
            const iso = parseIcsDate(e.starts_at);
            return iso && Date.parse(iso) > now;
          }));
        } else if (/<rss|<channel/i.test(txt)) {
          // News posts from the last 60 days; Gemini decides if one announces a dated event.
          candidates.push(...parseRssItems(txt, url).filter((e) => {
            const t = Date.parse(e.published);
            return !Number.isNaN(t) && now - t < 60 * 86_400_000;
          }));
        }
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
                starts_at: { type: 'STRING', nullable: true },
              },
              required: ['index', 'is_environment_event', 'category'],
            },
          },
        },
        required: ['kept'],
      };

      const verdict = await geminiJson(
        `Filter these UAE/Al Dhafra event candidates. Keep ONLY genuine environmental volunteering, clean-up, wildlife, or leave-no-trace camping events that people can attend. News articles, reports and opinion pieces are NOT events. For each kept item give starts_at as ISO-8601 with +04:00 only if the date is stated; otherwise null. Today is ${new Date().toISOString().slice(0, 10)}.\n${JSON.stringify(candidates.map((c, index) => ({ index, title: c.title, starts_at: c.starts_at || null, location: c.location_text, description: c.description })))}`,
        batchSchema,
      );

      const { data: sites } = await admin.from('sites').select('id, slug');
      const siteBySlug = new Map((sites || []).map((s: { id: string; slug: string }) => [s.slug, s.id]));

      let inserted = 0;
      for (const item of verdict?.kept || []) {
        if (!item.is_environment_event) continue;
        const src = candidates[item.index];
        if (!src) continue;
        const startsAtIso = parseIcsDate(src.starts_at || item.starts_at || '');
        // Never import an event without a date or one that has already happened.
        if (!startsAtIso || Date.parse(startsAtIso) < Date.now()) continue;
        const { error } = await admin.from('events').upsert({
          site_id: item.site_slug ? siteBySlug.get(item.site_slug) || null : null,
          title: src.title.slice(0, 120),
          description: src.description.slice(0, 600),
          starts_at: startsAtIso,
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
