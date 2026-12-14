// Every call to Supabase lives here. Row Level Security on the server decides what each person may read or write.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, CONSENT_VERSION, configured } from './config.js';
import { saveDraft, dropDraft, allDrafts } from './queue.js';

export const supa = configured()
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

const need = () => { if (!supa) throw new Error('The app is not connected to its database yet.'); };
const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

// ---------- people ----------
export async function session() {
  if (!supa) return null;
  const { data } = await supa.auth.getSession();
  return data.session;
}
export async function profile() {
  const s = await session();
  if (!s) return null;
  const rows = check(await supa.from('profiles').select('id, display_name, role, consent_at').eq('id', s.user.id).limit(1));
  return rows[0] ? { ...rows[0], anonymous: !!s.user.is_anonymous } : null;
}
export async function startAnonymous(displayName) {
  need();
  const s = await session();
  if (!s) check(await supa.auth.signInAnonymously({ options: { data: { display_name: displayName } } }));
  const { data } = await supa.auth.getUser();
  check(await supa.from('profiles').update({ display_name: displayName, consent_version: CONSENT_VERSION, consent_at: new Date().toISOString() }).eq('id', data.user.id));
}
export async function signInResearcher(email, password) {
  need();
  check(await supa.auth.signInWithPassword({ email, password }));
}
export async function signOut() { if (supa) await supa.auth.signOut(); }

// ---------- sites ----------
export async function nearestSite(fix) {
  need();
  return check(await supa.rpc('nearest_site', { p_lat: fix.lat, p_lng: fix.lng }));
}
export async function createSpot(fix, name) {
  need();
  return check(await supa.rpc('create_spot', { p_lat: fix.lat, p_lng: fix.lng, p_name: name }));
}
export async function siteSummary(slug) {
  need();
  return check(await supa.rpc('site_summary', { p_slug: slug }));
}
export async function siteList() {
  need();
  return check(await supa.from('sites').select('slug, name_en, kind').order('name_en'));
}
export async function sitePublicRecords(siteId) {
  need();
  return check(await supa.from('reports_public').select('*').eq('site_id', siteId).order('observed_at', { ascending: false }).limit(30));
}

// ---------- photos ----------
async function uploadPhoto(uid, folder, photo) {
  const path = `${uid}/${folder}/${crypto.randomUUID()}.jpg`;
  check(await supa.storage.from('photos').upload(path, photo.blob, { contentType: 'image/jpeg', upsert: false }));
  return path;
}
export async function photoUrl(path) {
  if (!supa || !path) return null;
  const { data } = await supa.storage.from('photos').createSignedUrl(path, 3600);
  return data?.signedUrl || null;
}

// ---------- trips ----------
export async function openTrip() {
  if (!supa || !(await session())) return null;
  const rows = check(await supa.from('trips').select('*').eq('result', 'open').limit(1));
  return rows[0] || null;
}
export async function checkIn({ siteId, groupSize, fix, photo }) {
  need();
  const uid = (await session()).user.id;
  const path = await uploadPhoto(uid, 'trip', photo);
  const row = {
    id: crypto.randomUUID(), site_id: siteId, group_size: groupSize,
    checkin_lat: fix.lat, checkin_lng: fix.lng, checkin_accuracy_m: fix.accuracy,
    checkin_device_at: new Date().toISOString(), checkin_photo: path, checkin_hash: photo.hash,
  };
  return check(await supa.from('trips').insert(row).select().single());
}
export async function checkOut({ tripId, fix, photo, leftLitter }) {
  need();
  const uid = (await session()).user.id;
  const path = await uploadPhoto(uid, 'trip', photo);
  return check(await supa.from('trips').update({
    checkout_lat: fix.lat, checkout_lng: fix.lng, checkout_accuracy_m: fix.accuracy,
    checkout_device_at: new Date().toISOString(), checkout_photo: path, checkout_hash: photo.hash, left_litter: leftLitter,
  }).eq('id', tripId).select().single());
}

// ---------- reports (with the offline draft fallback) ----------
async function sendReport(draft) {
  const uid = (await session()).user.id;
  const photo_path = draft.blob ? await uploadPhoto(uid, 'report', { blob: draft.blob }) : null;
  const { error } = await supa.from('reports').insert({ ...draft.row, photo_path });
  // 23505 = already saved on an earlier try (same id): treat as sent
  if (error && error.code !== '23505') throw new Error(error.message);
}
export async function addReport(row, photo) {
  need();
  const draft = { id: row.id, row, blob: photo?.blob || null, savedAt: Date.now() };
  try {
    await sendReport(draft);
    return { sent: true };
  } catch (e) {
    await saveDraft(draft);
    return { sent: false, reason: e.message };
  }
}
export async function retryDrafts() {
  if (!supa || !(await session())) return 0;
  let sent = 0;
  for (const d of await allDrafts()) {
    try { await sendReport(d); await dropDraft(d.id); sent++; } catch (e) { /* stays for next time */ }
  }
  return sent;
}
export const draftCount = async () => (await allDrafts()).length;

// ---------- passport ----------
export async function myLedger() {
  if (!supa || !(await session())) return [];
  return check(await supa.from('points_ledger').select('action, delta, note, created_at').order('created_at', { ascending: false }).limit(200));
}

// ---------- maps and research ----------
export async function publicRecords() {
  if (!supa) return [];
  return check(await supa.from('reports_public').select('*').order('observed_at', { ascending: false }).limit(500));
}
export async function inatRecords() {
  if (!supa) return [];
  return check(await supa.from('inat_public').select('*').limit(500));
}
export async function researchRecords() {
  need();
  return check(await supa.from('researcher_export').select('*').order('captured_at', { ascending: false }).limit(2000));
}
export async function researchRecord(id) {
  need();
  return check(await supa.from('researcher_export').select('*').eq('id', id).single());
}
