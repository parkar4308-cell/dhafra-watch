// Nearby bins, recycling points and recycling centres from OpenStreetMap (Overpass API: free, no key, worldwide).
// Data (c) OpenStreetMap contributors, ODbL. Results are cached per ~1 km cell so we stay a light Overpass user.

// Main Overpass server first, then a public mirror. Each try gives up after 12 s so the map never hangs.
// Tested Dec 14, 2026: overpass-api.de was overloaded (502 / timeouts); the mail.ru mirror answered in 9 to 20 s.
const OVERPASS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter'];
const TRY_MS = 25000;
const CACHE_MS = 30 * 60 * 1000;

export const WASTE_KINDS = {
  bin: { label: 'Bin', color: '#5C665F' },
  recycling: { label: 'Recycling point', color: '#2F6B3F' },
  centre: { label: 'Recycling centre', color: '#0E5A6E' },
  disposal: { label: 'Waste skip', color: '#7A4F12' },
};

export function buildQuery(lat, lng, nearM = 1500, centreM = 25000) {
  return `[out:json][timeout:20];(
node(around:${nearM},${lat},${lng})["amenity"~"^(waste_basket|recycling|waste_disposal)$"];
way(around:${nearM},${lat},${lng})["amenity"~"^(recycling|waste_disposal)$"];
node(around:${centreM},${lat},${lng})["amenity"="recycling"]["recycling_type"="centre"];
way(around:${centreM},${lat},${lng})["amenity"="recycling"]["recycling_type"="centre"];
);out center tags;`;
}

// Pure: Overpass JSON -> plain points. Node tests cover this.
export function parseOverpass(json) {
  const seen = new Set();
  const out = [];
  for (const e of json?.elements || []) {
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    const t = e.tags || {};
    if (lat == null || lng == null || seen.has(e.type + e.id)) continue;
    seen.add(e.type + e.id);
    let kind = 'bin';
    if (t.amenity === 'recycling') kind = t.recycling_type === 'centre' ? 'centre' : 'recycling';
    else if (t.amenity === 'waste_disposal') kind = 'disposal';
    const accepts = Object.keys(t)
      .filter(k => k.startsWith('recycling:') && t[k] === 'yes')
      .map(k => k.slice(10).replace(/_/g, ' '));
    out.push({ id: `${e.type}/${e.id}`, lat, lng, kind, name: t.name || t.operator || '', accepts, hours: t.opening_hours || '' });
  }
  return out;
}

export function distanceM(a, b) {
  const rad = d => d * Math.PI / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// Closest point of each kind, with its distance in metres.
export function nearestByKind(points, here) {
  const best = {};
  for (const p of points) {
    const d = distanceM(here, p);
    if (!best[p.kind] || d < best[p.kind].distance) best[p.kind] = { ...p, distance: d };
  }
  return best;
}

// Shipped copy of the UAE test areas (scripts/seed_osm_waste.py). Instant and offline; public Overpass is often overloaded.
const LOCAL_URL = 'data/osm_waste_uae.json';
let localCache = null;

export function inBox(lat, lng, [s, w, n, e]) {
  return lat >= s && lat <= n && lng >= w && lng <= e;
}

// Pure: points from the shipped file within the near radius, plus recycling centres within the wide radius.
export function pickNearby(points, here, nearM = 1500, centreM = 25000) {
  return points.filter(p => {
    const d = distanceM(here, p);
    return d <= nearM || (p.kind === 'centre' && d <= centreM);
  });
}

async function loadLocal() {
  if (localCache) return localCache;
  const res = await fetch(LOCAL_URL);
  if (!res.ok) throw new Error('local waste file missing');
  const j = await res.json();
  localCache = {
    boxes: j.boxes || [],
    points: j.points.map(p => ({ id: p.id, lat: p.lat, lng: p.lng, kind: p.k, name: p.n || '', accepts: p.a ? p.a.split(', ') : [], hours: p.h || '' })),
  };
  return localCache;
}

export async function fetchNearbyWaste(lat, lng) {
  try {
    const local = await loadLocal();
    if (local.boxes.some(b => inBox(lat, lng, b))) return pickNearby(local.points, { lat, lng });
  } catch (_e) { /* no shipped file: fall through to live Overpass */ }
  const key = `osm-waste:${lat.toFixed(2)},${lng.toFixed(2)}`;
  try {
    const hit = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.points;
  } catch (_e) { /* ignore a bad cache entry */ }
  let points = null;
  for (const url of OVERPASS) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TRY_MS);
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: buildQuery(lat, lng) }), signal: ctl.signal });
      if (res.ok) { points = parseOverpass(await res.json()); break; }
    } catch (_e) { /* timeout or network: try the next server */ } finally { clearTimeout(timer); }
  }
  if (!points) throw new Error('Bins and recycling could not load right now. Try Near me again in a minute.');
  try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), points })); } catch (_e) { /* storage full */ }
  return points;
}
