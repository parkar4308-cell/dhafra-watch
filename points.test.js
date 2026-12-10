const assert = require('assert');
const { POINTS, scoreboard, addConfirm, addClean } = require('./points.js');

const AT = '2026-12-10T09:00:00Z';

// Frozen, so any attempt to mutate a report shows up in the checks below.
function make(extra) {
  return Object.freeze({
    id: 'r1', kind: 'litter', type: 'plastic', lat: 23.6, lng: 53.7,
    at: AT, by: 'Aisha', photo: 'before.jpg', ...extra,
  });
}

function refused(result, report) {
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.report, report);
  assert.ok(result.message && !result.message.includes('!'));
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('ok - ' + name);
}

test('point values', () => {
  assert.deepStrictEqual(POINTS, { confirmed: 5, cleaned: 20 });
});

test('confirm returns a new object and leaves the original alone', () => {
  const report = make();
  const before = { ...report };
  const result = addConfirm(report, '  Omar ');
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.report.confirmedBy, 'Omar');
  assert.notStrictEqual(result.report, report);
  assert.deepStrictEqual({ ...report }, before);
  assert.ok(!result.message.includes('!'));
});

test('confirm refuses an empty name', () => {
  const report = make();
  for (const name of ['', '   ', undefined, null]) refused(addConfirm(report, name), report);
});

test('confirm refuses your own report, ignoring case and spaces', () => {
  const report = make();
  refused(addConfirm(report, ' AISHA '), report);
});

test('confirm refuses a report already confirmed', () => {
  const report = make({ confirmedBy: 'Omar' });
  refused(addConfirm(report, 'Sara'), report);
});

test('confirm refuses a report already cleaned', () => {
  const report = make({ cleanedBy: 'Omar' });
  refused(addConfirm(report, 'Sara'), report);
});

test('confirm works for animal reports', () => {
  assert.strictEqual(addConfirm(make({ kind: 'animal' }), 'Omar').ok, true);
});

test('clean returns a new object and leaves the original alone', () => {
  const report = make();
  const before = { ...report };
  const result = addClean(report, ' Omar ', 'after.jpg', AT);
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.report, { ...before, cleanedBy: 'Omar', cleanedAt: AT, afterPhoto: 'after.jpg' });
  assert.deepStrictEqual({ ...report }, before);
  assert.ok(!result.message.includes('!'));
});

test('clean is for litter only', () => {
  const report = make({ kind: 'animal' });
  refused(addClean(report, 'Omar', 'after.jpg', AT), report);
});

test('clean refuses an empty name', () => {
  const report = make();
  refused(addClean(report, '  ', 'after.jpg', AT), report);
});

test('clean refuses a missing after photo', () => {
  const report = make();
  refused(addClean(report, 'Omar', '', AT), report);
  refused(addClean(report, 'Omar', undefined, AT), report);
});

test('clean refuses a report already cleaned', () => {
  const report = make({ cleanedBy: 'Omar' });
  refused(addClean(report, 'Sara', 'after.jpg', AT), report);
});

test('cleaning your own report is allowed and says it earns nothing', () => {
  const result = addClean(make(), 'aisha', 'after.jpg', AT);
  assert.strictEqual(result.ok, true);
  assert.ok(result.message.includes('does not earn points'));
});

test('scoreboard gives the reporter points once confirmed, the confirmer none', () => {
  assert.deepStrictEqual(scoreboard([make({ confirmedBy: 'Omar' })]), [
    { name: 'Aisha', points: 5, confirmed: 1, cleaned: 0 },
  ]);
});

test('scoreboard ignores a self confirmation in saved data', () => {
  assert.deepStrictEqual(scoreboard([make({ confirmedBy: ' aisha' })]), []);
});

test('scoreboard gives the cleaner points', () => {
  assert.deepStrictEqual(scoreboard([make({ cleanedBy: 'Omar' })]), [
    { name: 'Omar', points: 20, confirmed: 0, cleaned: 1 },
  ]);
});

test('scoreboard lists a self clean with zero points', () => {
  assert.deepStrictEqual(scoreboard([make({ cleanedBy: 'AISHA ' })]), [
    { name: 'Aisha', points: 0, confirmed: 0, cleaned: 1 },
  ]);
});

test('scoreboard skips sample reporters but still credits the cleaner', () => {
  assert.deepStrictEqual(scoreboard([make({ sample: true, confirmedBy: 'Sara', cleanedBy: 'Omar' })]), [
    { name: 'Omar', points: 20, confirmed: 0, cleaned: 1 },
  ]);
});

test('scoreboard leaves out people with nothing to show', () => {
  assert.deepStrictEqual(scoreboard([make()]), []);
  assert.deepStrictEqual(scoreboard([]), []);
});

test('scoreboard merges names and keeps the first spelling', () => {
  const rows = scoreboard([
    make({ by: ' Aisha ', confirmedBy: 'Omar' }),
    make({ by: 'AISHA', confirmedBy: 'Omar' }),
    make({ by: 'Sara', cleanedBy: 'aisha' }),
  ]);
  assert.deepStrictEqual(rows, [{ name: 'Aisha', points: 30, confirmed: 2, cleaned: 1 }]);
});

test('scoreboard sorts by points, then name', () => {
  const rows = scoreboard([
    make({ by: 'Zayed', confirmedBy: 'Omar' }),
    make({ by: 'Bilal', confirmedBy: 'Omar' }),
    make({ by: 'Noor', cleanedBy: 'Sara' }),
  ]);
  assert.deepStrictEqual(rows.map((r) => r.name), ['Sara', 'Bilal', 'Zayed']);
});

console.log(passed + ' tests passed');
