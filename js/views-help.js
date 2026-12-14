// Help research (#/help): open community research people in the UAE can join. Links out only.
import { el, render, setTopbar } from './ui.js';
import { UAE_PLACE, ABU_DHABI_PLACE, ID_GROUPS, identifyUrl, needsIdCount, SECTIONS, HOTLINES } from './research-links.js';

const out = (href, text, cls = 'btn btn-outline btn-sm') =>
  el('a', { class: cls, href, target: '_blank', rel: 'noopener noreferrer', textContent: text });

export async function helpResearch() {
  setTopbar({ title: 'Help research', back: '#/' });

  const bigNum = el('div', { class: 'help-num', textContent: '…' });
  const startBtn = out(identifyUrl({ place: UAE_PLACE }), 'Start identifying on iNaturalist', 'btn btn-primary');
  const groupRow = el('div', { class: 'chips chips-scroll help-groups' });
  let place = UAE_PLACE;
  const placeToggle = el('div', { class: 'toggle', role: 'group', 'aria-label': 'Area' });

  async function loadCounts() {
    bigNum.textContent = '…';
    startBtn.href = identifyUrl({ place });
    try {
      const n = await needsIdCount({ place });
      bigNum.textContent = n == null ? '?' : n.toLocaleString('en');
    } catch {
      bigNum.textContent = 'many';
    }
    groupRow.replaceChildren(...ID_GROUPS.map(([g, label]) => {
      const a = out(identifyUrl({ place, group: g }), label, '');
      a.setAttribute('aria-label', `Identify ${label.toLowerCase()} on iNaturalist`);
      const n = el('span', { class: 'help-chip-n', textContent: '' });
      a.append(n);
      needsIdCount({ place, group: g }).then(c => { n.textContent = c ? ` ${c.toLocaleString('en')}` : ''; }).catch(() => {});
      return a;
    }));
  }

  [[UAE_PLACE, 'All UAE'], [ABU_DHABI_PLACE, 'Abu Dhabi']].forEach(([p, t]) => {
    const b = el('button', { textContent: t, 'aria-pressed': String(p === place) });
    b.onclick = () => {
      place = p;
      placeToggle.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      loadCounts();
    };
    placeToggle.append(b);
  });

  const hero = el('section', { class: 'help-hero stack' },
    el('p', { class: 'help-kicker', textContent: 'Wild photos waiting for a name' }),
    bigNum,
    el('p', { class: 'sub', textContent: 'UAE sightings on iNaturalist that no one has identified yet. Every agreed name turns a photo into research-grade data that scientists use through GBIF.' }),
    placeToggle,
    startBtn,
    el('p', { class: 'sub', style: 'font-size:13px', textContent: 'Opens iNaturalist. You sign in there with your own free account; Dhafra Watch never sees it. Pick a group you know:' }),
    groupRow);

  const sections = SECTIONS.map(s => el('section', {},
    el('div', { class: 'section-hd' }, el('h2', { textContent: s.title })),
    s.note ? el('p', { class: 'sub', style: 'padding:0 16px 8px', textContent: s.note }) : null,
    el('ul', { class: 'list' }, s.items.map(i => el('li', {},
      el('a', { class: 'help-row', href: i.url, target: '_blank', rel: 'noopener noreferrer' },
        el('div', { class: 'feed-main' },
          el('div', { class: 'feed-title-text', textContent: i.name }),
          el('div', { class: 'feed-sub', textContent: i.what })),
        el('span', { class: 'help-out', 'aria-hidden': 'true', textContent: '↗' })))))));

  const hotlines = el('section', { class: 'help-hotline stack' },
    el('h2', { textContent: 'Found a turtle or dugong in trouble?' }),
    el('p', { class: 'sub', textContent: 'Do not move it. Keep people and dogs back, note the place, and call:' }),
    ...HOTLINES.map(h => el('a', { class: 'btn btn-outline', href: 'tel:' + h.tel }, `${h.name}: ${h.label}`)));

  render(el('div', {},
    hero,
    hotlines,
    ...sections,
    el('p', { class: 'sub pad', style: 'font-size:12px', textContent: 'Counts: iNaturalist public API, refreshed hourly. Projects checked Dec 14, 2026. Dhafra Watch only links to these programmes and is not affiliated with them.' })));

  loadCounts();
}
