// Public config only. The anon key is public by design: Row Level Security protects the data.
// Never put the service role key or the Gemini key in this file.
export const SUPABASE_URL = 'https://vazlhipnolbkbuaykqzi.supabase.co';
// Supabase "publishable" key: made for browser code. Row Level Security does the protecting.
export const SUPABASE_ANON_KEY = 'sb_publishable_082Y8GEj-ihrA7L3yFUaBg_GVU4pWyr';
export const CONSENT_VERSION = 'p0-2026-12-15';
export const AI_ENABLED = true; // backed by Supabase `suggest` Edge Function + Gemini API
export const DATASET_NAME = 'Hima field records (Al Dhafra)';
export const STUDY_BOX = { swLat: 22.6, swLng: 51.5, neLat: 24.75, neLng: 54.6 };
export const configured = () => !SUPABASE_URL.startsWith('REPLACE');
