create table public.app_config (
  key   text primary key,
  value jsonb not null,
  note  text
);
alter table public.app_config enable row level security;

insert into public.app_config (key, value, note) values
  ('points',  '{"trip_pass":15,"report_confirmed":5,"cleanup":20}', 'report_confirmed and cleanup are used from P1 (points.js values)'),
  ('notrace', '{"max_distance_m":150,"min_minutes":2,"max_days":7,"max_accuracy_m":100}', 'min_minutes is 2 for the Dec 15 tester demo; set 120 for real camps and say so in the README'),
  ('sensitive_groups', '["reptile","mammal","marine"]', 'sightings in these groups are blurred to a 0.2 degree cell'),
  ('consent', '{"version":"p0-2026-12-15"}', null);

create table public.sites (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  name_en    text not null,
  name_ar    text,
  kind       text not null check (kind in ('beach','camp','island','test','other')),
  center     extensions.geometry(Point,4326) not null,
  radius_m   int not null default 2000 check (radius_m between 50 and 50000),
  rules_note text,
  created_at timestamptz not null default now()
);
alter table public.sites enable row level security;
create index sites_center_gix on public.sites using gist (center);

create table public.sensitive_taxa (
  id              serial primary key,
  common_lc       text not null,          -- lower case, matched as a substring
  scientific_lc   text not null,
  taxon_group     text not null,
  reason          text not null,
  source          text not null,          -- URL or 'to verify'
  unique (scientific_lc)
);
alter table public.sensitive_taxa enable row level security;
