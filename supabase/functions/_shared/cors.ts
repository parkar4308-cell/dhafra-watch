// CORS headers for Supabase Edge Functions: the Hima web app (Vercel and GitHub Pages) and local dev previews.
const ALLOWED_PREFIXES = [
  'https://parkar4308-cell.github.io',
  'https://hima-dhafra.vercel.app',
  'https://dhafra-watch.vercel.app',
  'http://localhost',
  'http://127.0.0.1',
];
// Vercel preview builds of this project only (e.g. https://hima-git-platform-parkar.vercel.app).
const ALLOWED_PATTERNS = [/^https:\/\/(hima|dhafra-watch)-[a-z0-9-]+-parkar\.vercel\.app$/];

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const ok = ALLOWED_PREFIXES.some((p) => origin === p || origin.startsWith(p + '/') || (p.startsWith('http://') && origin.startsWith(p)))
    || ALLOWED_PATTERNS.some((re) => re.test(origin));
  return {
    'Access-Control-Allow-Origin': ok ? origin : 'https://hima-dhafra.vercel.app',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
