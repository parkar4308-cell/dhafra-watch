import * as V from './views.js';
import * as D from './data.js';
import { say } from './ui.js';

const routes = [
  [/^#\/?$/, () => V.home(), 'site'],
  [/^#\/sites$/, () => V.pickSite(), 'site'],
  [/^#\/site\/([a-z0-9-]+)$/, m => V.site(m[1]), 'site'],
  [/^#\/start(?:\?next=(.*))?$/, m => V.start(m[1] ? decodeURIComponent(m[1]) : '#/'), 'passport'],
  [/^#\/checkin\/([a-z0-9-]+)$/, m => V.checkin(m[1]), 'site'],
  [/^#\/checkout$/, () => V.checkout(), 'site'],
  [/^#\/add$/, () => V.add(), 'add'],
  [/^#\/passport$/, () => V.passport(), 'passport'],
  [/^#\/signin$/, () => V.signin(), 'research'],
  [/^#\/research$/, () => V.research(), 'research'],
  [/^#\/record\/([0-9a-f-]+)$/, m => V.record(m[1]), 'research'],
];

async function chrome() {
  const p = await D.profile().catch(() => null);
  document.getElementById('nav-research').hidden = !(p && p.role !== 'member');
  const trip = await D.openTrip().catch(() => null);
  const bar = document.getElementById('tripbar');
  bar.hidden = !trip;
  if (trip) {
    bar.replaceChildren(document.createTextNode('Trip open since ' + new Date(trip.checkin_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })));
    const a = Object.assign(document.createElement('a'), { href: '#/checkout', textContent: 'Check out' });
    bar.append(a);
  }
}

async function route() {
  const hash = location.hash || '#/';
  for (const [re, fn, tab] of routes) {
    const m = hash.match(re);
    if (m) {
      document.querySelectorAll('.nav a').forEach(a => a.setAttribute('aria-current', a.dataset.tab === tab ? 'page' : 'false'));
      try { await fn(m); } catch (e) { say(e.message); }
      chrome();
      return;
    }
  }
  location.hash = '#/';
}

window.addEventListener('hashchange', route);
window.addEventListener('app:refresh', () => chrome());
window.addEventListener('online', async () => { const n = await D.retryDrafts(); if (n) say(`${n} saved record${n > 1 ? 's' : ''} sent.`); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
route();
D.retryDrafts().then(n => { if (n) say(`${n} saved record${n > 1 ? 's' : ''} sent.`); }).catch(() => {});
