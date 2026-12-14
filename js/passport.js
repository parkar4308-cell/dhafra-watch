// Impact passport: one ledger, every activity. Pure, so node can test it.

const LABELS = {
  report_litter: 'Litter reported',
  report_sighting: 'Wildlife seen',
  trip_checkout: 'Trips closed',
  report_confirmed: 'Reports confirmed',
  cleanup: 'Clean-ups',
  event: 'Events',
};

export function summarise(ledger) {
  const rows = [...(ledger || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const byAction = {};
  let points = 0;
  for (const r of rows) {
    byAction[r.action] = (byAction[r.action] || 0) + 1;
    points += Number(r.delta) || 0;
  }
  const totals = Object.entries(byAction).map(([action, count]) => ({ action, label: LABELS[action] || action, count }));
  return { points, actions: rows.length, totals, recent: rows.slice(0, 10) };
}

export function label(action) {
  return LABELS[action] || action;
}
