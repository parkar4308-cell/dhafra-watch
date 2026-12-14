// Darwin Core style CSV for researchers. Pure functions: no DOM, no network, so node can test them.
// Standard Darwin Core terms first, then clearly named extra columns for things Darwin Core has no term for.

export const DWC_COLUMNS = [
  'occurrenceID', 'basisOfRecord', 'eventDate', 'decimalLatitude', 'decimalLongitude',
  'coordinateUncertaintyInMeters', 'geodeticDatum', 'vernacularName', 'recordedBy',
  'samplingEffort', 'associatedMedia', 'informationWithheld', 'dataGeneralizations',
  'license', 'occurrenceRemarks',
  // extras (not Darwin Core terms)
  'record_kind', 'litter_type', 'item_count', 'taxon_group', 'site_name',
  'ai_label', 'ai_confidence', 'camper_choice', 'expert_choice', 'quality', 'capture_method',
];

const LICENCE = 'CC BY 4.0';

// A leading quote stops spreadsheets running a typed value as a formula (ported from the old index.html).
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@]/.test(s) && isNaN(Number(s))) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function effortText(effort) {
  if (!effort) return '';
  const parts = [];
  if (effort.minutes !== undefined && effort.minutes !== null) parts.push(`${effort.minutes} min`);
  if (effort.group_size) parts.push(`${effort.group_size} people`);
  return parts.join(', ');
}

// row: one object from the researcher_export view. exact = true for the researcher file.
export function toDwcRow(row, exact = true) {
  const lat = exact ? row.lat : row.public_lat;
  const lng = exact ? row.lng : row.public_lng;
  const name = row.expert_choice || row.user_choice || row.species_text || row.litter_type || '';
  const withheld = !exact && row.is_sensitive ? 'Exact location withheld for a sensitive species' : '';
  const generalised = exact ? '' : `Coordinates generalised (${row.blur_level})`;
  return {
    occurrenceID: row.id,
    basisOfRecord: 'HumanObservation',
    eventDate: row.captured_at,
    decimalLatitude: lat,
    decimalLongitude: lng,
    coordinateUncertaintyInMeters: exact && row.accuracy_m ? Math.round(row.accuracy_m) : '',
    geodeticDatum: 'WGS84',
    vernacularName: row.kind === 'sighting' ? name : '',
    recordedBy: row.observer_code || '',
    samplingEffort: effortText(row.effort),
    associatedMedia: row.photo_url || '',
    informationWithheld: withheld,
    dataGeneralizations: generalised,
    license: LICENCE,
    occurrenceRemarks: row.note || '',
    record_kind: row.kind,
    litter_type: row.litter_type || '',
    item_count: row.item_count ?? '',
    taxon_group: row.taxon_group || '',
    site_name: row.site_name || '',
    ai_label: row.ai_label || '',
    ai_confidence: row.ai_confidence ?? '',
    camper_choice: row.user_choice || '',
    expert_choice: row.expert_choice || '',
    quality: row.quality || '',
    capture_method: row.capture_method || '',
  };
}

// Citation and licence go in comment lines at the top so the file explains itself.
export function buildCsv(rows, { exact = true, dataset = 'Al Dhafra field records', version = 'p0', date = new Date() } = {}) {
  const day = date.toISOString().slice(0, 10);
  const header = [
    `# ${dataset}, version ${version}, exported ${day}. Licence: ${LICENCE}.`,
    `# Cite as: ${dataset} (${day}). Contributors are pseudonymous (recordedBy).`,
    exact ? '# Exact coordinates: do not share this file. Use is logged.' : '# Public file: sensitive locations are generalised.',
  ];
  const body = rows.map(r => toDwcRow(r, exact)).map(o => DWC_COLUMNS.map(c => csvCell(o[c])).join(','));
  return [...header, DWC_COLUMNS.join(','), ...body].join('\n') + '\n';
}
