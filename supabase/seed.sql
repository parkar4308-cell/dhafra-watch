-- Sites are found by GPS (Host decision, Dec 14, 2026). Testers start a spot where they stand (create_spot), so no test pitch is needed.
-- Both centres are approximate (Claude, not checked on a map): the Host confirms before the demo.
insert into public.sites (slug, name_en, kind, center, radius_m, rules_note) values
  ('mirfa-beach', 'Mirfa beach', 'beach',
     extensions.st_setsrid(extensions.st_makepoint(53.44, 24.12), 4326), 3000, null),
  ('tal-moreeb', 'Tal Moreeb camp area', 'camp',
     extensions.st_setsrid(extensions.st_makepoint(54.35, 22.99), 4326), 5000, null);

insert into public.sensitive_taxa (common_lc, scientific_lc, taxon_group, reason, source) values
  ('hawksbill',          'eretmochelys imbricata',   'reptile', 'nesting turtle',          'to verify'),
  ('green turtle',       'chelonia mydas',           'reptile', 'nesting turtle',          'to verify'),
  ('dugong',             'dugong dugon',             'marine',  'protected marine mammal', 'to verify'),
  ('socotra cormorant',  'phalacrocorax nigrogularis','bird',   'colonial nesting bird',   'to verify'),
  ('houbara',            'chlamydotis macqueenii',   'bird',    'hunted, protected',       'to verify'),
  ('sand gazelle',       'gazella marica',           'mammal',  'protected ungulate',      'to verify');
-- then run supabase/seed_inat.sql (5 real records from scripts/seed_inat.mjs; never invent records)
