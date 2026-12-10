const assert = require('assert');
const { distanceKm, rankLitter } = require('./rank.js');

// One degree of latitude is about 111.2 km.
assert(Math.abs(distanceKm({ lat: 24, lng: 53 }, { lat: 25, lng: 53 }) - 111.2) < 0.5);

const litter = [
  { type: 'far', lat: 23.0, lng: 53.0 },
  { type: 'one animal', lat: 24.0, lng: 53.0 },
  { type: 'two animals', lat: 24.5, lng: 53.0 }
];
const animals = [
  { name: 'A', lat: 24.01, lng: 53.0 },
  { name: 'B', lat: 24.51, lng: 53.0 },
  { name: 'C', lat: 24.52, lng: 53.0 },
  { name: 'Hidden', lat: 23.0, lng: 53.0, hidden: true }
];
const ranked = rankLitter(litter, animals);
assert.deepStrictEqual(ranked.map(r => r.type), ['two animals', 'one animal', 'far']);
assert.deepStrictEqual(ranked.map(r => r.near), [2, 1, 0]); // the hidden sighting is ignored

// No wildlife data (offline): the list still works.
assert.deepStrictEqual(rankLitter(litter, []).map(r => r.near), [0, 0, 0]);
console.log('All ranking tests passed');
