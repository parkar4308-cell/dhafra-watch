// Live iNaturalist overlay: research-grade wild animal sightings (all of Animalia) inside the map view.
// Public API, no key. Data and photos stay credited to their observers on iNaturalist.
// Photos are shown only when the observer licensed them under Creative Commons; otherwise we link out.

export const INAT_API = 'https://api.inaturalist.org/v1/observations';
export const PAGE = 200;
const TRY_MS = 12000;

// iNaturalist "iconic taxa" folded into the groups people recognise.
export const INAT_GROUPS = [
  ['all', 'All animals'],
  ['Aves', 'Birds'],
  ['Reptilia', 'Reptiles'],
  ['Mammalia', 'Mammals'],
  ['sea', 'Fish and sea life'],
  ['Insecta', 'Insects and spiders'],
];
const GROUP_OF = {
  Aves: 'Aves', Reptilia: 'Reptilia', Mammalia: 'Mammalia', Amphibia: 'Reptilia',
  Actinopterygii: 'sea', Mollusca: 'sea',
  Insecta: 'Insecta', Arachnida: 'Insecta',
};
export const groupOf = iconic => GROUP_OF[iconic] || 'other';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// bounds: { south, west, north, east } in degrees.
export function buildInatUrl(bounds, { page = 1 } = {}) {
  const r = v => Number(v).toFixed(4);
  const p = new URLSearchParams({
    taxon_id: '1',            // Animalia
    quality_grade: 'research',
    captive: 'false',
    geo: 'true',
    swlat: r(bounds.south), swlng: r(bounds.west),
    nelat: r(bounds.north), nelng: r(bounds.east),
    per_page: String(PAGE), page: String(page),
    order_by: 'observed_on', order: 'desc',
    locale: 'en',
  });
  return `${INAT_API}?${p}`;
}

export function parseInat(json) {
  const out = [];
  const seen = new Set();
  for (const o of json?.results || []) {
    if (!o || seen.has(o.id) || !o.location) continue;
    const [lat, lng] = String(o.location).split(',').map(Number);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    seen.add(o.id);
    const ph = (o.photos || [])[0];
    const ccPhoto = ph && ph.license_code && ph.url;
    out.push({
      id: o.id,
      lat, lng,
      common_name: o.taxon?.preferred_common_name || null,
      taxon_name: o.taxon?.name || 'Unknown animal',
      iconic_taxon: o.taxon?.iconic_taxon_name || null,
      group: groupOf(o.taxon?.iconic_taxon_name),
      observed_on: o.observed_on || null,
      month: o.observed_on ? Number(String(o.observed_on).slice(5, 7)) : null,
      obscured: Boolean(o.obscured),            // iNaturalist already moved the point for threatened species or private observers
      accuracy_m: o.positional_accuracy ?? null,
      url: o.uri || `https://www.inaturalist.org/observations/${o.id}`,
      observer: o.user?.login || null,
      thumb_url: ccPhoto ? ph.url : null,
      photo_url: ccPhoto ? ph.url.replace('/square.', '/medium.') : null,
      photo_credit: ph?.attribution || null,
      photo_license: ph?.license_code || null,
      has_photo: Boolean(ph),
    });
  }
  return out;
}

// Rows from our own inat_cache copy, shaped like parseInat output (used when the live API is unreachable).
export function fromCache(rows) {
  return (rows || []).filter(o => o.lat != null && o.lng != null).map(o => ({
    id: o.inat_id ?? o.id, lat: o.lat, lng: o.lng,
    common_name: o.common_name || null, taxon_name: o.taxon_name || 'Unknown animal',
    iconic_taxon: o.iconic_taxon || null, group: groupOf(o.iconic_taxon),
    observed_on: o.observed_on || null,
    month: o.observed_on ? Number(String(o.observed_on).slice(5, 7)) : null,
    obscured: Boolean(o.obscured), accuracy_m: o.positional_accuracy_m ?? null,
    url: o.url, observer: null, thumb_url: null, photo_url: null, photo_credit: null,
    photo_license: o.license_code || null, has_photo: false,
  }));
}

export function filterInat(list, { group = 'all', month = 0 } = {}) {
  return list.filter(o => (group === 'all' || o.group === group) && (!month || o.month === month));
}

const cacheKey = b => 'inat:' + [b.south, b.west, b.north, b.east].map(v => Number(v).toFixed(2)).join(',');

// Returns { items, total, live }. live = false means the shipped cache was used.
export async function fetchInatLive(bounds, { fallback = [], fetchImpl = globalThis.fetch } = {}) {
  const key = cacheKey(bounds);
  try {
    const hit = globalThis.sessionStorage?.getItem(key);
    if (hit) return JSON.parse(hit);
  } catch { /* private mode */ }
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), TRY_MS) : null;
  try {
    const res = await fetchImpl(buildInatUrl(bounds), { signal: ctl?.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error('iNaturalist ' + res.status);
    const json = await res.json();
    const result = { items: parseInat(json), total: json.total_results ?? 0, live: true };
    try { globalThis.sessionStorage?.setItem(key, JSON.stringify(result)); } catch { /* full */ }
    return result;
  } catch {
    const inBox = fromCache(fallback).filter(o => o.lat >= bounds.south && o.lat <= bounds.north && o.lng >= bounds.west && o.lng <= bounds.east);
    return { items: inBox, total: inBox.length, live: false };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const inatLabel = o => o.common_name ? `${o.common_name} (${o.taxon_name})` : o.taxon_name;
