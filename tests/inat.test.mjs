import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildInatUrl, parseInat, filterInat, fromCache, fetchInatLive, groupOf } from '../js/inat.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok - ' + name); };
const sample = JSON.parse(readFileSync(new URL('./fixtures/inat_sample.json', import.meta.url)));
const box = { south: 22.6, west: 51.5, north: 24.75, east: 54.0 };

await ok('url asks for research-grade wild animals in the box', () => {
  const u = new URL(buildInatUrl(box));
  assert.equal(u.searchParams.get('taxon_id'), '1');
  assert.equal(u.searchParams.get('quality_grade'), 'research');
  assert.equal(u.searchParams.get('captive'), 'false');
  assert.equal(u.searchParams.get('swlat'), '22.6000');
  assert.equal(u.searchParams.get('nelng'), '54.0000');
});

await ok('parses the real sample: points, names, groups', () => {
  const list = parseInat(sample);
  assert.equal(list.length, 40);
  for (const o of list) {
    assert.ok(Number.isFinite(o.lat) && Number.isFinite(o.lng));
    assert.ok(o.url.startsWith('https://www.inaturalist.org/observations/'));
    assert.ok(o.taxon_name);
  }
  assert.ok(list.some(o => o.group === 'Aves'));
});

await ok('photos only when Creative Commons licensed', () => {
  const list = parseInat(sample);
  for (const o of list) {
    if (o.photo_url) assert.ok(o.photo_license, 'shown photo must carry a licence');
    if (!o.photo_license) assert.equal(o.photo_url, null);
  }
  const shown = list.find(o => o.photo_url);
  if (shown) assert.match(shown.photo_url, /\/medium\./);
});

await ok('dedupes and skips records without a location', () => {
  const r = sample.results[0];
  const list = parseInat({ results: [r, r, { ...r, id: 9, location: null }] });
  assert.equal(list.length, 1);
});

await ok('group and month filters', () => {
  const list = [{ group: 'Aves', month: 3 }, { group: 'Reptilia', month: 5 }, { group: 'Aves', month: 5 }];
  assert.equal(filterInat(list, { group: 'Aves' }).length, 2);
  assert.equal(filterInat(list, { month: 5 }).length, 2);
  assert.equal(filterInat(list, { group: 'Aves', month: 5 }).length, 1);
  assert.equal(groupOf('Actinopterygii'), 'sea');
  assert.equal(groupOf('Fungi'), 'other');
});

await ok('falls back to our cache inside the box when the API fails', async () => {
  const cache = [{ inat_id: 1, lat: 24.1, lng: 53.4, taxon_name: 'Chelonia mydas', iconic_taxon: 'Reptilia', observed_on: '2026-05-19' },
                 { inat_id: 2, lat: 25.2, lng: 55.3, taxon_name: 'Far away', iconic_taxon: 'Aves' }];
  const res = await fetchInatLive(box, { fallback: cache, fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(res.live, false);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].group, 'Reptilia');
  assert.equal(fromCache(cache)[0].month, 5);
});

await ok('live fetch returns parsed items and total', async () => {
  const res = await fetchInatLive({ ...box, south: 22.61 }, { fetchImpl: async () => ({ ok: true, json: async () => sample }) });
  assert.equal(res.live, true);
  assert.equal(res.total, sample.total_results);
  assert.equal(res.items.length, 40);
});

console.log(`${n} passed`);
