import assert from 'node:assert/strict';
import { summarise, computeStreakWeeks, computeBadges } from '../js/passport.js';
import { toDwcRow, buildPublicCsv, DWC_COLUMNS } from '../js/export.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok - ' + name); };

ok('summarise computes counts, streakWeeks, badges, and nextGoal', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const ledger = [
    { action: 'trip_checkout', delta: 15, created_at: '2026-12-14T08:00:00Z' },
    { action: 'report_litter', delta: 0, created_at: '2026-12-14T07:00:00Z' },
    { action: 'report_sighting', delta: 0, created_at: '2026-12-08T10:00:00Z' },
    { action: 'cleanup', delta: 20, created_at: '2026-12-08T11:00:00Z' },
    { action: 'report_confirmed', delta: 5, created_at: '2026-12-09T12:00:00Z' },
  ];
  const s = summarise(ledger, now);
  assert.equal(s.points, 40);
  assert.equal(s.counts.litter, 1);
  assert.equal(s.counts.sightings, 1);
  assert.equal(s.counts.cleanExits, 1);
  assert.equal(s.counts.cleanups, 1);
  assert.equal(s.counts.confirmed, 1);
  assert.equal(s.streakWeeks, 2);
  assert.equal(s.badges.filter(b => b.earned).length, 5);
  assert.match(s.nextGoal, /Event Goer/);
});

ok('zero-delta actions do not count toward weekly streak', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const streak = computeStreakWeeks([
    { action: 'report_litter', delta: 0, created_at: '2026-12-14T08:00:00Z' },
  ], now);
  assert.equal(streak, 0);
});

ok('computeBadges unlocks all 6 when requirements met', () => {
  const badges = computeBadges({
    litter: 1, sightings: 1, cleanExits: 1, confirmed: 1, cleanups: 1, events: 1, verified: 4,
  }, 2);
  assert.equal(badges.length, 6);
  assert.ok(badges.every(b => b.earned));
});

ok('toDwcRow maps organism_id to Darwin Core organismID', () => {
  assert.equal(DWC_COLUMNS[DWC_COLUMNS.length - 1], 'organismID');
  const r = toDwcRow({
    id: 'r1', kind: 'sighting', lat: 24.1, lng: 53.4, accuracy_m: 6,
    captured_at: '2026-12-14T09:00:00Z', taxon_group: 'reptile', user_choice: 'Hawksbill turtle',
    organism_id: 'DH-TURTLE-014',
  }, true);
  assert.equal(r.organismID, 'DH-TURTLE-014');
});

ok('buildPublicCsv removes observer IDs and keeps sensitive records blurred', () => {
  const csv = buildPublicCsv([{
    id: 'pub-1', kind: 'sighting', site_id: 's1', lat: 24.05, lng: 53.21,
    blur_level: 'cell_0_2deg', is_sensitive: true, observed_at: '2026-12-14T00:00:00Z',
    taxon_group: 'reptile', label: 'Hawksbill turtle', quality: 'needs_id',
  }], { siteNames: { s1: 'Marawah coast' }, date: new Date('2026-12-14T00:00:00Z') });
  assert.match(csv, /Public file: sensitive locations are generalised/);
  assert.match(csv, /Exact location withheld for a sensitive species/);
  assert.match(csv, /Marawah coast/);
  assert.doesNotMatch(csv, /obs-/);
});

console.log(`${n} tests passed`);
