import assert from 'node:assert/strict';
import { DWC_COLUMNS, buildCsv, csvCell, toDwcRow } from '../js/export.js';
import { summarise } from '../js/passport.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok - ' + name); };

const sighting = {
  id: 'a1', kind: 'sighting', lat: 24.1234567, lng: 53.4567891, accuracy_m: 6.4,
  public_lat: 24.05, public_lng: 53.41, blur_level: 'cell_0_2deg', is_sensitive: true,
  captured_at: '2026-12-15T05:00:00Z', taxon_group: 'reptile', user_choice: 'Green turtle',
  ai_label: 'Hawksbill turtle', ai_confidence: 0.62, expert_choice: null, quality: 'needs_id',
  capture_method: 'live_camera', observer_code: 'obs-abc', effort: { minutes: 95, group_size: 3 },
  site_name: 'Mirfa beach', note: '=cmd()',
};

ok('header row has every column in order', () => {
  const lines = buildCsv([sighting]).trim().split('\n');
  assert.equal(lines[3], DWC_COLUMNS.join(','));
});

ok('first lines carry licence and citation', () => {
  const csv = buildCsv([sighting], { date: new Date('2026-12-15T00:00:00Z') });
  assert.match(csv.split('\n')[0], /CC BY 4\.0/);
  assert.match(csv.split('\n')[1], /Cite as/);
});

ok('exact file keeps exact coordinates and accuracy', () => {
  const r = toDwcRow(sighting, true);
  assert.equal(r.decimalLatitude, 24.1234567);
  assert.equal(r.coordinateUncertaintyInMeters, 6);
  assert.equal(r.informationWithheld, '');
});

ok('public file uses blurred coordinates and says so', () => {
  const r = toDwcRow(sighting, false);
  assert.equal(r.decimalLatitude, 24.05);
  assert.equal(r.coordinateUncertaintyInMeters, '');
  assert.match(r.informationWithheld, /withheld/);
  assert.match(r.dataGeneralizations, /cell_0_2deg/);
});

ok('AI, camper and expert IDs stay in separate columns', () => {
  const r = toDwcRow(sighting);
  assert.equal(r.ai_label, 'Hawksbill turtle');
  assert.equal(r.camper_choice, 'Green turtle');
  assert.equal(r.expert_choice, '');
  assert.equal(r.vernacularName, 'Green turtle');
});

ok('effort is written as minutes and group size', () => {
  assert.equal(toDwcRow(sighting).samplingEffort, '95 min, 3 people');
});

ok('formula-looking text is defused', () => {
  assert.equal(csvCell('=cmd()'), `"'=cmd()"`);
  assert.equal(csvCell('-12.5'), '"-12.5"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
});

ok('litter row has no vernacular name', () => {
  const r = toDwcRow({ ...sighting, kind: 'litter', litter_type: 'plastic', taxon_group: null, user_choice: null });
  assert.equal(r.vernacularName, '');
  assert.equal(r.litter_type, 'plastic');
});

ok('passport totals one ledger across activities', () => {
  const s = summarise([
    { action: 'report_litter', delta: 0, created_at: '2026-12-15T05:00:00Z' },
    { action: 'trip_checkout', delta: 15, created_at: '2026-12-15T07:00:00Z' },
    { action: 'report_sighting', delta: 0, created_at: '2026-12-15T06:00:00Z' },
  ]);
  assert.equal(s.points, 15);
  assert.equal(s.actions, 3);
  assert.equal(s.recent[0].action, 'trip_checkout');
  assert.equal(s.totals.length, 3);
});

ok('passport keeps only the last 10 actions', () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ action: 'report_litter', delta: 0, created_at: new Date(2026, 11, 1, i).toISOString() }));
  assert.equal(summarise(many).recent.length, 10);
});

console.log(`${n} tests passed`);
