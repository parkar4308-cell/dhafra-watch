// Impact passport: one ledger, every activity, weekly streak, and 6 place/deed badges. Pure, so Node can test it.

const LABELS = {
  report_litter: 'Litter reported',
  report_sighting: 'Wildlife seen',
  trip_checkout: 'No-trace check-out',
  report_confirmed: 'Report confirmed',
  cleanup: 'Spot cleaned',
  event: 'Event check-in',
};

function isoWeekKey(dateInput) {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function prevIsoWeekKey(weekKey) {
  const [y, w] = weekKey.split('-W').map(Number);
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const day = jan4.getUTCDay() || 7;
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - (day - 1) + (w - 1) * 7 - 7);
  return isoWeekKey(monday);
}

export function computeStreakWeeks(rows, now = new Date()) {
  const verifiedWeeks = new Set();
  for (const r of rows || []) {
    if ((Number(r.delta) || 0) > 0) {
      const k = isoWeekKey(r.created_at);
      if (k) verifiedWeeks.add(k);
    }
  }
  if (!verifiedWeeks.size) return 0;
  let cursor = isoWeekKey(now);
  if (!verifiedWeeks.has(cursor)) {
    const prev = prevIsoWeekKey(cursor);
    if (!verifiedWeeks.has(prev)) return 0;
    cursor = prev;
  }
  let streak = 0;
  while (verifiedWeeks.has(cursor)) {
    streak++;
    cursor = prevIsoWeekKey(cursor);
  }
  return streak;
}

export function computeBadges(counts, streakWeeks) {
  const defs = [
    { id: 'first_exit', name: 'First Clean Exit', rule: 'Pass 1 no-trace check-out', earned: counts.cleanExits >= 1 },
    { id: 'spotter', name: 'Spotter', rule: 'Log 1 litter or wildlife record', earned: (counts.litter + counts.sightings) >= 1 },
    { id: 'first_helper', name: 'First Helper', rule: 'Have 1 report confirmed by someone else', earned: counts.confirmed >= 1 },
    { id: 'clean_crew', name: 'Clean Crew', rule: 'Clean up 1 reported litter spot', earned: counts.cleanups >= 1 },
    { id: 'site_regular', name: 'Site Regular', rule: 'Stay active 2 weeks in a row', earned: streakWeeks >= 2 || counts.verified >= 5 },
    { id: 'event_goer', name: 'Event Goer', rule: 'Check in at 1 Al Dhafra event', earned: counts.events >= 1 },
  ];
  return defs;
}

export function summarise(ledger, now = new Date()) {
  const rows = [...(ledger || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const byAction = {};
  let points = 0;
  const counts = {
    litter: 0,
    sightings: 0,
    trips: 0,
    cleanExits: 0,
    confirmed: 0,
    cleanups: 0,
    events: 0,
    verified: 0,
  };

  for (const r of rows) {
    const d = Number(r.delta) || 0;
    byAction[r.action] = (byAction[r.action] || 0) + 1;
    points += d;
    if (d > 0) counts.verified += 1;
    if (r.action === 'report_litter') counts.litter += 1;
    else if (r.action === 'report_sighting') counts.sightings += 1;
    else if (r.action === 'trip_checkout') {
      counts.trips += 1;
      if (d > 0) counts.cleanExits += 1;
    } else if (r.action === 'report_confirmed') counts.confirmed += 1;
    else if (r.action === 'cleanup') counts.cleanups += 1;
    else if (r.action === 'event') counts.events += 1;
  }

  const totals = Object.entries(byAction).map(([action, count]) => ({ action, label: LABELS[action] || action, count }));
  const streakWeeks = computeStreakWeeks(rows, now);
  const badges = computeBadges(counts, streakWeeks);
  const nextLocked = badges.find(b => !b.earned);
  const nextGoal = nextLocked ? `${nextLocked.rule} -> ${nextLocked.name}` : 'All 6 launch badges unlocked';

  return {
    points,
    actions: rows.length,
    totals,
    recent: rows.slice(0, 10),
    counts,
    streakWeeks,
    badges,
    nextGoal,
  };
}

export function label(action) {
  return LABELS[action] || action;
}
