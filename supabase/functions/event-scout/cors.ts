// CORS headers for Supabase Edge Functions serving GitHub Pages + local dev previews.
const ALLOWED = [
  'https://parkar4308-cell.github.io',
  'http://localhost',
  'http://127.0.0.1',
];

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allow = ALLOWED.some((prefix) => origin.startsWith(prefix))
    ? origin
    : 'https://parkar4308-cell.github.io';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-scout-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}
