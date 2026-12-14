import assert from 'node:assert/strict';
import { parseOverpass, nearestByKind, distanceM, buildQuery } from '../js/nearby.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok - ' + name); };

const sample = { elements: [
  { type: 'node', id: 1, lat: 24.475, lon: 54.341, tags: { amenity: 'waste_basket' } },
  { type: 'node', id: 2, lat: 24.476, lon: 54.342, tags: { amenity: 'recycling', recycling_type: 'container', 'recycling:plastic_bottles': 'yes', 'recycling:cans': 'yes' } },
  { type: 'way', id: 3, center: { lat: 24.40, lon: 54.50 }, tags: { amenity: 'recycling', recycling_type: 'centre', name: 'Tadweer centre', opening_hours: 'Mo-Su 08:00-20:00' } },
  { type: 'node', id: 4, lat: 24.474, lon: 54.340, tags: { amenity: 'waste_disposal' } },
  { type: 'node', id: 1, lat: 24.475, lon: 54.341, tags: { amenity: 'waste_basket' } },
  { type: 'node', id: 5, tags: { amenity: 'waste_basket' } },
] };

ok('classifies bins, recycling points, centres and skips', () => {
  const p = parseOverpass(sample);
  assert.deepEqual(p.map(x => x.kind), ['bin', 'recycling', 'centre', 'disposal']);
});
ok('drops duplicates and points without a location', () => {
  assert.equal(parseOverpass(sample).length, 4);
});
ok('lists what a recycling point accepts', () => {
  assert.deepEqual(parseOverpass(sample)[1].accepts, ['plastic bottles', 'cans']);
});
ok('uses the centre of a way and keeps name and hours', () => {
  const c = parseOverpass(sample)[2];
  assert.equal(c.lat, 24.40); assert.equal(c.name, 'Tadweer centre'); assert.equal(c.hours, 'Mo-Su 08:00-20:00');
});
ok('distance is about right', () => {
  const d = distanceM({ lat: 24.475, lng: 54.341 }, { lat: 24.476, lng: 54.341 });
  assert.ok(d > 105 && d < 117, String(d));
});
ok('nearest of each kind', () => {
  const best = nearestByKind(parseOverpass(sample), { lat: 24.4751, lng: 54.3411 });
  assert.equal(best.bin.id, 'node/1');
  assert.ok(best.centre.distance > 10000);
});
ok('query searches near for bins and wide for centres', () => {
  const q = buildQuery(24.47, 54.34);
  assert.match(q, /around:1500,24\.47,54\.34/);
  assert.match(q, /around:25000,24\.47,54\.34\)\["amenity"="recycling"\]\["recycling_type"="centre"\]/);
});
console.log(`${n} tests passed`);

import { pickNearby, inBox } from '../js/nearby.js';
const pts = [
  { id: 'a', kind: 'bin', lat: 24.4750, lng: 54.3410 },
  { id: 'b', kind: 'bin', lat: 24.5100, lng: 54.3410 },
  { id: 'c', kind: 'centre', lat: 24.6000, lng: 54.3410 },
  { id: 'd', kind: 'centre', lat: 25.2000, lng: 55.2700 },
];
ok('local pick keeps near bins and centres within 25 km only', () => {
  assert.deepEqual(pickNearby(pts, { lat: 24.4745, lng: 54.3410 }).map(p => p.id), ['a', 'c']);
});
ok('box check', () => {
  assert.equal(inBox(24.47, 54.34, [24.20, 54.25, 24.65, 54.75]), true);
  assert.equal(inBox(51.50, -0.12, [24.20, 54.25, 24.65, 54.75]), false);
});
console.log('local pick tests done');
