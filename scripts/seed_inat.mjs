// node scripts/seed_inat.mjs > supabase/seed_inat.sql
// Pulls real research-grade iNaturalist records for the Al Dhafra box (same box as the old demo) and prints INSERTs.
// No invented records: everything comes from the public iNaturalist API.
const url = 'https://api.inaturalist.org/v1/observations?nelat=24.75&nelng=54.0&swlat=22.6&swlng=51.5' +
  '&captive=false&quality_grade=research&per_page=30&order_by=observed_on&iconic_taxa=Mammalia,Aves,Reptilia';

const q = v => v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`;
const res = await fetch(url, { headers: { 'User-Agent': 'dhafra-watch-seed (hackathon prototype)' } });
if (!res.ok) { console.error('iNaturalist returned', res.status); process.exit(1); }
const data = await res.json();
// Keep wild animals placed to 1 km or better (no feral pigeons or pet cats with 400 km accuracy circles).
const DOMESTIC = ['Felis catus', 'Columba livia domestica'];
const rows = data.results
  .filter(o => o.location && !DOMESTIC.includes(o.taxon?.name) && (o.positional_accuracy ?? 0) <= 1000)
  .slice(0, 25);
console.log(`-- ${rows.length} research-grade iNaturalist records, fetched ${new Date().toISOString()} from ${url}`);
for (const o of rows) {
  const [lat, lng] = o.location.split(',').map(Number);
  console.log(`insert into public.inat_cache (inat_id, taxon_name, common_name, iconic_taxon, geom, obscured, positional_accuracy_m, observed_on, quality_grade, license_code, url) values (` +
    `${o.id}, ${q(o.taxon?.name)}, ${q(o.taxon?.preferred_common_name)}, ${q(o.taxon?.iconic_taxon_name)}, ` +
    `extensions.st_setsrid(extensions.st_makepoint(${lng}, ${lat}), 4326), ${!!o.obscured}, ${o.positional_accuracy ?? 'null'}, ` +
    `${q(o.observed_on)}, ${q(o.quality_grade)}, ${q(o.license_code)}, ${q(o.uri)}) on conflict (inat_id) do nothing;`);
}
