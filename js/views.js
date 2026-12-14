import { el, say, render, busy, fmtWhen } from './ui.js';
import { takePhoto } from './camera.js';
import { getFix } from './geo.js';
import * as D from './data.js';
import { configured, DATASET_NAME } from './config.js';
import { summarise, label } from './passport.js';
import { buildCsv } from './export.js';

const COLORS = { litter: '#B7791F', sighting: '#2F6B3F', inat: '#0E5A6E' };
const LITTER = [['plastic', 'Plastic'], ['fishing_net_or_line', 'Net or line'], ['cans_or_metal', 'Cans, metal'], ['glass', 'Glass'], ['charcoal_or_food', 'Charcoal, food'], ['other_litter', 'Other']];
const GROUPS = [['bird', 'Bird'], ['reptile', 'Reptile'], ['mammal', 'Mammal'], ['marine', 'Marine'], ['insect', 'Insect'], ['plant', 'Plant'], ['other', 'Other']];

let lastFix = null;
export const state = { site: null };

const go = hash => { location.hash = hash; };
const notReady = () => render(el('div', { class: 'pad stack' },
  el('h1', { textContent: 'Almost ready' }),
  el('p', { class: 'sub', textContent: 'This copy of the app is not connected to its database yet.' })));

function leafletMap(node, center = [23.6, 53.4], zoom = 8) {
  const m = L.map(node, { zoomControl: false, attributionControl: true }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
  setTimeout(() => m.invalidateSize(), 50);
  return m;
}
const dot = (lat, lng, color, r = 7) => L.circleMarker([lat, lng], { radius: r, color: '#EEF0EA', weight: 2, fillColor: color, fillOpacity: 0.95 });

async function needPerson(next) {
  const p = await D.profile().catch(() => null);
  if (!p || !p.consent_at) { go('#/start?next=' + encodeURIComponent(next)); return null; }
  return p;
}

// ---------- Site (home): found by GPS, no QR needed ----------
export async function home() {
  if (!configured()) return notReady();
  const status = el('p', { class: 'sub', textContent: 'Finding where you are…' });
  render(el('div', { class: 'pad stack' }, el('div', { class: 'eyebrow', textContent: 'Dhafra Watch' }), el('h1', { textContent: 'Your site' }), status));
  try {
    lastFix = await getFix();
  } catch (e) {
    return pickSite(e.message);
  }
  const near = await D.nearestSite(lastFix).catch(() => null);
  if (near) return go('#/site/' + near.slug);
  const name = el('input', { type: 'text', maxLength: 40, placeholder: 'Mirfa beach, north end', autocomplete: 'off' });
  const startBtn = el('button', { class: 'btn btn-primary', textContent: 'Start a spot here' });
  startBtn.onclick = async () => {
    if (!(await needPerson('#/'))) return;
    const undo = busy(startBtn, 'Starting…');
    try {
      const s = await D.createSpot(lastFix, name.value);
      go('#/site/' + s.slug);
    } catch (e) { undo(); say(e.message); }
  };
  render(el('div', {},
    el('div', { class: 'pad stack' },
      el('div', { class: 'eyebrow', textContent: `GPS ±${Math.round(lastFix.accuracy)} m` }),
      el('h1', { textContent: 'No site here yet' }),
      el('p', { class: 'sub', textContent: 'Start one where you stand. Anyone who comes here later adds to the same record.' }),
      el('label', { class: 'field' }, 'Name this spot', name)),
    el('div', { class: 'actions' }, startBtn,
      el('a', { class: 'btn btn-quiet', href: '#/sites', textContent: 'Pick a site from the list' }))));
}

export async function pickSite(reason) {
  if (!configured()) return notReady();
  const sites = await D.siteList().catch(() => []);
  render(el('div', {},
    el('div', { class: 'pad stack' },
      el('h1', { textContent: 'Pick a site' }),
      reason ? el('p', { class: 'sub', textContent: reason + ' Trips logged without GPS get "needs a check".' }) : null),
    el('ul', { class: 'list', style: 'margin-top:16px' },
      sites.map(s => el('li', {}, el('a', { href: '#/site/' + s.slug }, el('span', { textContent: s.name_en }), el('span', { class: 'meta', textContent: s.kind })))))));
}

export async function site(slug) {
  if (!configured()) return notReady();
  const sum = await D.siteSummary(slug).catch(() => null);
  if (!sum) return render(el('div', { class: 'empty', textContent: 'That site was not found.' }));
  state.site = sum.site;
  const trip = await D.openTrip().catch(() => null);
  const nt = sum.notrace_30d || {};
  const mapNode = el('div', { class: 'map', role: 'img', 'aria-label': 'Map of public records at this site' });
  const checkBtn = trip
    ? el('a', { class: 'btn btn-primary', href: '#/checkout', textContent: 'Check out of your trip' })
    : el('a', { class: 'btn btn-primary', href: '#/checkin/' + slug, textContent: 'Check in here' });
  render(el('div', {},
    el('div', { class: 'pad' },
      el('div', { class: 'eyebrow', textContent: lastFix ? "You're at this site" : 'Site' }),
      el('h1', { style: 'margin-top:6px', textContent: sum.site.name_en }),
      el('p', { class: 'sub', textContent: sum.site.kind === 'other' ? 'Spot started by a visitor' : 'Al Dhafra' })),
    el('div', { style: 'margin-top:14px' }, mapNode),
    el('div', { class: 'stats' },
      el('div', {}, el('div', { class: 'num c-litter', textContent: sum.open_litter }), el('div', { class: 'lab', textContent: 'open litter' })),
      el('div', {}, el('div', { class: 'num c-wild', textContent: sum.sightings_30d }), el('div', { class: 'lab', textContent: 'sightings, 30 days' })),
      el('div', {}, el('div', { class: 'num', textContent: nt.pass || 0 }), el('div', { class: 'lab', textContent: 'clean exits, 30 days' }))),
    el('div', { class: 'actions' }, checkBtn, el('a', { class: 'btn btn-quiet', href: '#/sites', textContent: 'Not this site? Pick another' }))));
  const m = leafletMap(mapNode, [sum.site.lat, sum.site.lng], 14);
  L.circle([sum.site.lat, sum.site.lng], { radius: sum.site.radius_m, color: '#0E5A6E', weight: 1.5, fill: false, dashArray: '4 6' }).addTo(m);
  (await D.sitePublicRecords(sum.site.id).catch(() => [])).forEach(r => dot(r.lat, r.lng, COLORS[r.kind]).bindPopup(r.label || r.litter_type || r.taxon_group).addTo(m));
}

// ---------- Start: name and consent ----------
export async function start(next = '#/') {
  if (!configured()) return notReady();
  const name = el('input', { type: 'text', maxLength: 30, required: true, placeholder: 'Sara', autocomplete: 'nickname' });
  const consent = el('input', { type: 'checkbox' });
  const btn = el('button', { class: 'btn btn-primary', textContent: 'Start' });
  btn.onclick = async () => {
    if (!name.value.trim()) return say('Enter a name first.');
    if (!consent.checked) return say('Tick the box to continue.');
    const undo = busy(btn, 'Starting…');
    try { await D.startAnonymous(name.value.trim()); go(next); } catch (e) { undo(); say(e.message); }
  };
  render(el('div', {},
    el('div', { class: 'pad stack' },
      el('h1', { textContent: 'Before you start' }),
      el('p', { class: 'sub', textContent: 'No email needed. Your name shows on your passport only.' }),
      el('label', { class: 'field' }, 'Your first name or a nickname', name),
      el('label', { class: 'check' }, consent, el('span', { textContent: 'I am 18 or older. I will photograph the ground, litter and animals, not people. My records are shared as open data (CC BY 4.0), with exact locations of sensitive animals hidden from the public.' }))),
    el('div', { class: 'actions' }, btn)));
}

// ---------- Trips ----------
export async function checkin(slug) {
  if (!configured()) return notReady();
  if (!(await needPerson('#/checkin/' + slug))) return;
  const sum = await D.siteSummary(slug);
  let size = 2;
  const sizes = el('div', { class: 'chips', role: 'group', 'aria-label': 'Group size' },
    [1, 2, 3, 4, 6, 10].map(n => {
      const b = el('button', { textContent: n === 10 ? '10+' : String(n), 'aria-pressed': String(n === size) });
      b.onclick = () => { size = n; sizes.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
      return b;
    }));
  const btn = el('button', { class: 'btn btn-primary', textContent: 'Take the before photo' });
  btn.onclick = async () => {
    const photo = await takePhoto('Photograph your pitch before you settle in');
    if (!photo) return;
    const undo = busy(btn, 'Checking in…');
    try {
      const fix = await getFix();
      await D.checkIn({ siteId: sum.site.id, groupSize: size, fix, photo });
      say('Checked in. Check out with an after photo when you leave.');
      go('#/site/' + slug);
    } catch (e) { undo(); say(e.message); }
  };
  render(el('div', {},
    el('div', { class: 'pad stack' },
      el('div', { class: 'eyebrow', textContent: sum.site.name_en }),
      el('h1', { textContent: 'Check in' }),
      el('p', { class: 'sub', textContent: 'Photograph your pitch now. When you leave, photograph the same view again. Clean exits earn points.' }),
      el('p', { style: 'font-weight:500;margin-top:20px', textContent: 'How many in your group?' }), sizes),
    el('div', { class: 'actions' }, btn)));
}

export async function checkout() {
  if (!configured()) return notReady();
  if (!(await needPerson('#/checkout'))) return;
  const trip = await D.openTrip();
  if (!trip) return render(el('div', { class: 'empty' }, 'You have no open trip. ', el('a', { href: '#/', textContent: 'Check in at a site' })));
  const before = await D.photoUrl(trip.checkin_photo);
  const left = el('input', { type: 'checkbox' });
  const btn = el('button', { class: 'btn btn-primary', textContent: 'Take the after photo' });
  btn.onclick = async () => {
    const photo = await takePhoto('Photograph the same view as your before photo');
    if (!photo) return;
    const undo = busy(btn, 'Checking…');
    try {
      const fix = await getFix();
      const done = await D.checkOut({ tripId: trip.id, fix, photo, leftLitter: left.checked });
      showResult(done, before, photo.url);
      window.dispatchEvent(new Event('app:refresh'));
    } catch (e) { undo(); say(e.message); }
  };
  render(el('div', {},
    el('div', { class: 'photo' }, before ? el('img', { src: before, alt: 'Your before photo' }) : null, el('span', { class: 'tag', style: 'left:14px;bottom:12px', textContent: 'Before, ' + fmtWhen(trip.checkin_at) })),
    el('div', { class: 'pad stack' },
      el('h1', { textContent: 'Check out' }),
      el('p', { class: 'sub', textContent: 'Stand where you took the before photo and frame the same view.' }),
      el('label', { class: 'check', style: 'margin-top:16px' }, left, el('span', { textContent: 'We are leaving some litter behind' }))),
    el('div', { class: 'actions' }, btn)));
}

const RESULT_TEXT = { pass: 'Left clean', needs_check: 'Needs a check', fail: 'Litter left' };
function showResult(trip, beforeUrl, afterUrl) {
  const mins = Math.round((new Date(trip.checkout_at) - new Date(trip.checkin_at)) / 60000);
  render(el('div', {},
    el('div', { class: 'photo' },
      el('img', { src: afterUrl, alt: 'Your after photo' }),
      beforeUrl ? el('div', { class: 'inset' }, el('img', { src: beforeUrl, alt: 'Your before photo' })) : null,
      el('span', { class: 'tag', style: 'right:14px;bottom:12px', textContent: 'After, now' })),
    el('div', { class: 'pad' },
      el('div', { class: 'result ' + trip.result, textContent: RESULT_TEXT[trip.result] || trip.result }),
      trip.result_reasons?.length ? el('ul', { class: 'reasons' }, trip.result_reasons.map(r => el('li', { textContent: r }))) : null),
    el('div', { class: 'stats', style: 'border-bottom:1px solid var(--rule)' },
      el('div', {}, el('div', { class: 'num', style: 'font-size:22px', textContent: '±' + Math.round(trip.checkout_accuracy_m || 0) + ' m' }), el('div', { class: 'lab', textContent: 'GPS accuracy' })),
      el('div', {}, el('div', { class: 'num', style: 'font-size:22px', textContent: trip.group_size }), el('div', { class: 'lab', textContent: 'people' })),
      el('div', {}, el('div', { class: 'num', style: 'font-size:22px', textContent: mins }), el('div', { class: 'lab', textContent: 'minutes' }))),
    el('div', { class: 'actions' },
      el('a', { class: 'btn btn-primary', href: '#/passport' }, el('span', { textContent: 'See your passport' }), trip.result === 'pass' ? el('span', { class: 'pts', textContent: '+15 points' }) : null))));
}

// ---------- Add: litter or wildlife from one camera screen ----------
export async function add() {
  if (!configured()) return notReady();
  if (!(await needPerson('#/add'))) return;
  const trip = await D.openTrip().catch(() => null);
  let kind = 'litter', type = null, photo = null;
  const preview = el('div', { class: 'photo' }, el('span', { class: 'tag', style: 'left:14px;top:14px', textContent: 'No photo yet' }));
  const typeBox = el('div', {});
  const species = el('input', { type: 'text', maxLength: 80, placeholder: 'Socotra cormorant' });
  const count = el('input', { type: 'number', min: 1, max: 10000, value: 1, inputMode: 'numeric' });
  const hide = el('input', { type: 'checkbox' });
  const kindBox = el('div', { class: 'choice', role: 'group', 'aria-label': 'What did you find?', style: 'grid-template-columns:1fr 1fr' });
  const drawType = () => {
    const opts = kind === 'litter' ? LITTER : GROUPS;
    type = null;
    typeBox.replaceChildren(
      el('p', { style: 'font-weight:500;margin:16px 0 8px', textContent: kind === 'litter' ? 'What kind of litter?' : 'What kind of animal?' }),
      el('div', { class: 'chips' }, opts.map(([v, t]) => {
        const b = el('button', { textContent: t, 'aria-pressed': 'false' });
        b.onclick = () => { type = v; typeBox.querySelectorAll('.chips button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); };
        return b;
      })),
      kind === 'litter'
        ? el('label', { class: 'field', style: 'margin-top:14px' }, 'About how many items?', count)
        : el('div', {}, el('label', { class: 'field', style: 'margin-top:14px' }, 'Name, if you know it', species),
            el('label', { class: 'check', style: 'margin-top:12px' }, hide, el('span', { textContent: 'Hide the exact spot (nest, den or other sensitive place)' }))));
  };
  [['litter', 'Litter'], ['sighting', 'Wildlife']].forEach(([v, t]) => {
    const b = el('button', { textContent: t, 'aria-pressed': String(v === kind) });
    b.onclick = () => { kind = v; kindBox.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); drawType(); };
    kindBox.append(b);
  });
  drawType();
  const shoot = el('button', { class: 'btn btn-primary', textContent: 'Take photo' });
  const send = el('button', { class: 'btn btn-primary', textContent: 'Save record', hidden: true });
  shoot.onclick = async () => {
    const p = await takePhoto('Photograph what you found');
    if (!p) return;
    photo = p;
    preview.replaceChildren(el('img', { src: p.url, alt: 'Your photo' }));
    shoot.className = 'btn btn-quiet'; shoot.textContent = 'Retake photo';
    send.hidden = false;
  };
  send.onclick = async () => {
    if (!photo) return say('Take a photo first.');
    if (!type) return say(kind === 'litter' ? 'Pick the kind of litter.' : 'Pick the kind of animal.');
    const undo = busy(send, 'Saving…');
    try {
      const fix = await getFix();
      const site = await D.nearestSite(fix).catch(() => null);
      let siteId = null;
      if (site) siteId = (await D.siteSummary(site.slug)).site.id;
      const row = {
        id: crypto.randomUUID(), site_id: siteId, trip_id: trip?.id || null, kind,
        litter_type: kind === 'litter' ? type : null, item_count: kind === 'litter' ? Number(count.value) || 1 : null,
        taxon_group: kind === 'sighting' ? type : null, species_text: kind === 'sighting' ? species.value.trim() || null : null,
        user_choice: kind === 'sighting' ? (species.value.trim() || null) : type,
        submit_lat: fix.lat, submit_lng: fix.lng, gps_accuracy_m: fix.accuracy, user_obscure: kind === 'sighting' && hide.checked,
        captured_at: new Date().toISOString(), capture_method: photo.method, photo_hash: photo.hash,
      };
      const r = await D.addReport(row, photo);
      say(r.sent ? 'Saved to the site record.' : 'No signal. Saved on this phone, it will send when you are back online.');
      go('#/passport');
    } catch (e) { undo(); say(e.message); }
  };
  render(el('div', {}, preview,
    el('div', { class: 'pad' },
      el('h1', { textContent: 'Add a record' }),
      el('p', { class: 'sub', style: 'margin-bottom:14px', textContent: trip ? 'Linked to your open trip.' : 'Photos come from the camera only.' }),
      kindBox, typeBox),
    el('div', { class: 'actions' }, shoot, send)));
}

// ---------- Passport ----------
export async function passport() {
  if (!configured()) return notReady();
  const p = await D.profile().catch(() => null);
  if (!p) return render(el('div', { class: 'pad stack' }, el('h1', { textContent: 'Your passport' }),
    el('p', { class: 'sub', textContent: 'Every litter report, sighting and clean exit adds to one passport.' }),
    el('div', { class: 'actions', style: 'padding-left:0;padding-right:0' }, el('a', { class: 'btn btn-primary', href: '#/start?next=%23%2Fpassport', textContent: 'Start' }),
      el('a', { class: 'btn btn-quiet', href: '#/signin', textContent: 'Researcher sign-in' }))));
  const s = summarise(await D.myLedger());
  const drafts = await D.draftCount().catch(() => 0);
  render(el('div', {},
    el('div', { class: 'pad' }, el('div', { class: 'eyebrow', textContent: p.role === 'researcher' ? 'Researcher' : 'Passport' }), el('h1', { style: 'margin-top:6px', textContent: p.display_name })),
    el('div', { class: 'stats' },
      el('div', {}, el('div', { class: 'num c-sea', textContent: s.points }), el('div', { class: 'lab', textContent: 'points' })),
      el('div', {}, el('div', { class: 'num', textContent: s.actions }), el('div', { class: 'lab', textContent: 'actions' })),
      el('div', {}, el('div', { class: 'num c-litter', textContent: drafts }), el('div', { class: 'lab', textContent: 'waiting to send' }))),
    s.totals.length ? el('dl', { class: 'kv' }, s.totals.flatMap(t => [el('dt', { textContent: t.label }), el('dd', { textContent: t.count })])) : null,
    el('h2', { class: 'pad', style: 'padding-top:24px', textContent: 'Recent' }),
    s.recent.length
      ? el('ul', { class: 'list', style: 'margin-top:10px' }, s.recent.map(r => el('li', {}, el('div', { class: 'row' },
          el('div', { style: 'flex:1' }, el('div', { textContent: label(r.action) }), el('div', { class: 'meta', textContent: r.note || '' })),
          el('div', { class: 'meta', textContent: (r.delta > 0 ? '+' + r.delta + ' · ' : '') + fmtWhen(r.created_at) })))))
      : el('p', { class: 'empty', textContent: 'Your first record or clean exit shows here.' }),
    el('div', { class: 'actions' }, el('button', { class: 'btn btn-quiet', textContent: 'Sign out', onclick: async () => { await D.signOut(); go('#/'); } }))));
}

// ---------- Researcher ----------
export async function signin() {
  if (!configured()) return notReady();
  const email = el('input', { type: 'email', autocomplete: 'username', required: true });
  const pw = el('input', { type: 'password', autocomplete: 'current-password', required: true });
  const btn = el('button', { class: 'btn btn-primary', textContent: 'Sign in' });
  btn.onclick = async () => {
    const undo = busy(btn, 'Signing in…');
    try { await D.signOut(); await D.signInResearcher(email.value.trim(), pw.value); go('#/research'); }
    catch (e) { undo(); say('Those details did not match. Check them and try again.'); }
  };
  render(el('div', {}, el('div', { class: 'pad stack' },
    el('h1', { textContent: 'Researcher sign-in' }),
    el('p', { class: 'sub', textContent: 'Approved researchers see exact locations. Every download is logged.' }),
    el('label', { class: 'field' }, 'Email', email), el('label', { class: 'field' }, 'Password', pw)),
    el('div', { class: 'actions' }, btn)));
}

export async function research() {
  if (!configured()) return notReady();
  const p = await D.profile().catch(() => null);
  if (!p || p.role === 'member') return go('#/signin');
  const [rows, pub, inat] = await Promise.all([D.researchRecords(), D.publicRecords(), D.inatRecords().catch(() => [])]);
  let mode = 'exact', group = 'all';
  const mapNode = el('div', { class: 'map tall', role: 'img', 'aria-label': 'Research map' });
  const listNode = el('ul', { class: 'list', style: 'margin-top:12px' });
  const toggle = el('div', { class: 'toggle', role: 'group', 'aria-label': 'Map view' });
  const filters = el('div', { class: 'chips', style: 'padding:12px 20px 0' });
  render(el('div', {},
    el('div', { class: 'note', textContent: 'Exact locations are visible to you only. Use is logged. Do not share exact points of sensitive species.' }),
    toggle, el('div', { style: 'margin-top:12px' }, mapNode), filters,
    el('div', { class: 'actions' }, el('button', { class: 'btn btn-primary', textContent: 'Download Darwin Core CSV', onclick: download })),
    el('h2', { class: 'pad', style: 'padding-top:4px', textContent: 'Records' }), listNode));
  const m = leafletMap(mapNode);
  const layer = L.layerGroup().addTo(m);
  const inatLayer = L.layerGroup().addTo(m);
  inat.forEach(o => dot(o.lat, o.lng, COLORS.inat, 5).bindPopup(`${o.common_name || o.taxon_name} (iNaturalist, ${o.observed_on})`).addTo(inatLayer));
  const visible = () => rows.filter(r => group === 'all' || (group === 'sensitive' ? r.is_sensitive : r.kind === group));
  function draw() {
    layer.clearLayers();
    const vis = visible();
    if (mode === 'exact') {
      vis.forEach(r => {
        if (r.accuracy_m) L.circle([r.lat, r.lng], { radius: r.accuracy_m, color: COLORS[r.kind], weight: 1, fillOpacity: 0.08 }).addTo(layer);
        dot(r.lat, r.lng, COLORS[r.kind]).on('click', () => go('#/record/' + r.id)).addTo(layer);
      });
    } else {
      const ids = new Set(vis.map(r => r.id));
      pub.filter(r => ids.has(r.id)).forEach(r => dot(r.lat, r.lng, COLORS[r.kind], r.is_sensitive ? 14 : 7).bindPopup(r.is_sensitive ? 'Sensitive: location generalised for the public' : (r.label || r.litter_type)).addTo(layer));
    }
    const pts = vis.map(r => mode === 'exact' ? [r.lat, r.lng] : [r.public_lat, r.public_lng]);
    if (pts.length) m.fitBounds(pts, { maxZoom: 14, padding: [30, 30] });
    listNode.replaceChildren(...vis.map(r => el('li', {}, el('a', { href: '#/record/' + r.id },
      el('span', { class: 'dot', style: 'background:' + COLORS[r.kind] }),
      el('span', { style: 'flex:1' }, el('div', { textContent: r.user_choice || r.species_text || r.litter_type || r.taxon_group }),
        el('div', { class: 'meta', textContent: `${r.site_name || 'No site'}, ${fmtWhen(r.captured_at)}, ±${Math.round(r.accuracy_m || 0)} m, ${r.quality}` })),
      r.is_sensitive ? el('span', { class: 'meta', textContent: 'sensitive' }) : null))));
    if (!vis.length) listNode.replaceChildren(el('li', { class: 'empty', textContent: 'No records match this filter.' }));
  }
  [['exact', 'Exact (you)'], ['public', 'Public view']].forEach(([v, t]) => {
    const b = el('button', { textContent: t, 'aria-pressed': String(v === mode) });
    b.onclick = () => { mode = v; toggle.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); };
    toggle.append(b);
  });
  [['all', 'All'], ['sighting', 'Wildlife'], ['litter', 'Litter'], ['sensitive', 'Sensitive']].forEach(([v, t]) => {
    const b = el('button', { textContent: t, 'aria-pressed': String(v === group) });
    b.onclick = () => { group = v; filters.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); };
    filters.append(b);
  });
  draw();
  async function download() {
    const vis = visible();
    const withPhotos = await Promise.all(vis.map(async r => ({ ...r, photo_url: r.photo_path ? `photo:${r.photo_path}` : '' })));
    const csv = buildCsv(withPhotos, { exact: true, dataset: DATASET_NAME });
    const a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: `dhafra-watch-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    say(`Downloaded ${vis.length} records.`);
  }
}

export async function record(id) {
  if (!configured()) return notReady();
  const r = await D.researchRecord(id).catch(() => null);
  if (!r) return render(el('div', { class: 'empty', textContent: 'This record is not available to you.' }));
  const url = await D.photoUrl(r.photo_path);
  const e = r.effort || {};
  const row = (k, v) => [el('dt', { textContent: k }), el('dd', { textContent: v ?? 'not given' })];
  render(el('div', {},
    el('div', { class: 'photo' }, url ? el('img', { src: url, alt: 'Record photo' }) : null),
    el('div', { class: 'pad' },
      el('div', { class: 'eyebrow', textContent: r.kind === 'litter' ? 'Litter' : 'Wildlife' }),
      el('h1', { style: 'margin-top:6px', textContent: r.user_choice || r.species_text || r.litter_type || r.taxon_group }),
      el('p', { class: 'sub', textContent: `${r.site_name || 'No site'}, ${fmtWhen(r.captured_at)}` })),
    el('h3', { class: 'pad', textContent: 'Where' }),
    el('dl', { class: 'kv', style: 'margin-top:8px' },
      row('Exact point', `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`),
      row('GPS accuracy', r.accuracy_m ? `±${Math.round(r.accuracy_m)} m` : null),
      row('Public sees', r.is_sensitive ? `blurred to ${r.blur_level}` : `rounded to ${r.blur_level}`)),
    el('h3', { class: 'pad', textContent: 'Who said what' }),
    el('dl', { class: 'kv', style: 'margin-top:8px' },
      row('AI suggested', r.ai_label ? `${r.ai_label} (${Math.round((r.ai_confidence || 0) * 100)}%)` : 'no AI used'),
      row('Camper chose', r.user_choice), row('Expert', r.expert_choice || 'not reviewed yet'), row('Quality', r.quality)),
    el('h3', { class: 'pad', textContent: 'Effort and capture' }),
    el('dl', { class: 'kv', style: 'margin-top:8px' },
      row('Trip', r.trip_id ? `${e.minutes ?? '?'} min, ${e.group_size ?? '?'} people` : 'not part of a trip'),
      row('Device time', fmtWhen(r.captured_at)), row('Server time', fmtWhen(r.received_at)),
      row('Capture', r.capture_method === 'live_camera' ? 'live camera' : 'file'), row('Observer', r.observer_code)),
    el('div', { class: 'actions' }, el('a', { class: 'btn btn-quiet', href: '#/research', textContent: 'Back to the map' }))));
}
