const POINTS = { confirmed: 5, cleaned: 20 };

function cleanName(name) {
  return typeof name === 'string' ? name.trim() : '';
}

function sameName(a, b) {
  return cleanName(a).toLowerCase() === cleanName(b).toLowerCase();
}

function addConfirm(report, name) {
  const who = cleanName(name);
  const refuse = (message) => ({ ok: false, report, message });

  if (!who) return refuse('Please enter your name first.');
  if (report.cleanedBy) return refuse('This spot has already been cleaned.');
  if (report.confirmedBy) return refuse('Someone has already confirmed this report.');
  if (sameName(who, report.by)) return refuse('You cannot confirm your own report. Ask another visitor to check it.');

  return {
    ok: true,
    report: { ...report, confirmedBy: who },
    message: 'Thank you. This report is now confirmed.',
  };
}

function addClean(report, name, afterPhoto, at) {
  const who = cleanName(name);
  const refuse = (message) => ({ ok: false, report, message });

  if (report.kind !== 'litter') return refuse('Only litter reports can be marked as cleaned.');
  if (!who) return refuse('Please enter your name first.');
  if (report.cleanedBy) return refuse('This spot has already been cleaned.');
  if (!afterPhoto) return refuse('Please add a photo of the spot after cleaning.');

  return {
    ok: true,
    report: { ...report, cleanedBy: who, cleanedAt: at, afterPhoto },
    // Say so now, otherwise the missing points look like a fault.
    message: sameName(who, report.by)
      ? 'Thank you for cleaning up. Cleaning your own report does not earn points.'
      : 'Thank you for cleaning up. You earned ' + POINTS.cleaned + ' points.',
  };
}

function scoreboard(reports) {
  const people = new Map();

  function person(name) {
    const display = cleanName(name);
    const key = display.toLowerCase();
    if (!key) return null;
    if (!people.has(key)) people.set(key, { name: display, points: 0, confirmed: 0, cleaned: 0 });
    return people.get(key);
  }

  for (const report of reports) {
    // Sample reports were made up for the demo, so nobody earned them.
    const reporter = report.sample ? null : person(report.by);
    const confirmer = person(report.confirmedBy);
    const cleaner = person(report.cleanedBy);

    // Checked again here because saved data may not have gone through addConfirm.
    if (reporter && confirmer && reporter !== confirmer) {
      reporter.confirmed += 1;
      reporter.points += POINTS.confirmed;
    }

    if (cleaner) {
      cleaner.cleaned += 1;
      // No points for your own report, which stops people staging litter.
      if (!sameName(report.cleanedBy, report.by)) cleaner.points += POINTS.cleaned;
    }
  }

  return [...people.values()]
    .filter((p) => p.points || p.confirmed || p.cleaned)
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}

if (typeof module !== 'undefined') module.exports = { POINTS, scoreboard, addConfirm, addClean };
