create table public.points_ledger (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  action       text not null check (action in ('report_litter','report_sighting','trip_checkout',
                                               'report_confirmed','cleanup','event')),
  delta        int  not null,
  source_table text not null,
  source_id    uuid not null,
  note         text,
  created_at   timestamptz not null default now(),
  constraint points_ledger_once unique (action, source_table, source_id)
);
alter table public.points_ledger enable row level security;
create index points_ledger_user_ix on public.points_ledger (user_id, created_at desc);

-- Written only by the suggest Edge Function (service role). Report rows copy from here, so AI provenance cannot be typed by a client.
create table public.ai_suggestions (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  photo_hash  text not null check (photo_hash ~ '^[0-9a-f]{64}$'),
  kind_hint   text,
  label       text,
  taxon_group text,
  confidence  real check (confidence between 0 and 1),
  candidates  jsonb,
  model       text not null,
  created_at  timestamptz not null default now(),
  unique (user_id, photo_hash)
);
alter table public.ai_suggestions enable row level security;

create table public.inat_cache (
  inat_id               bigint primary key,
  taxon_name            text,
  common_name           text,
  iconic_taxon          text,
  geom                  extensions.geometry(Point,4326) not null,
  obscured              boolean not null,
  positional_accuracy_m int,
  observed_on           date,
  quality_grade         text,
  license_code          text,
  url                   text not null,
  fetched_at            timestamptz not null default now()
);
alter table public.inat_cache enable row level security;
