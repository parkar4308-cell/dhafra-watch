create table public.reports (
  id               uuid primary key default gen_random_uuid(),   -- client may send its own uuid for idempotent retry
  user_id          uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  site_id          uuid references public.sites(id),
  trip_id          uuid references public.trips(id) on delete set null,
  kind             public.report_kind not null,
  litter_type      text check (litter_type in ('plastic','fishing_net_or_line','cans_or_metal','glass','charcoal_or_food','other_litter')),
  item_count       int  check (item_count between 1 and 10000),
  taxon_group      text check (taxon_group in ('bird','reptile','mammal','marine','insect','plant','other')),
  species_text     text check (char_length(species_text) <= 80),
  note             text check (char_length(note) <= 280),
  -- identification provenance: three separate sources
  ai_label         text,              -- set by trigger from ai_suggestions only
  ai_confidence    real,
  ai_model         text,
  user_choice      text check (char_length(user_choice) <= 80),
  user_accepted_ai boolean,
  expert_choice    text,              -- P1 review actions
  expert_by        uuid references public.profiles(id),
  -- location: the exact point never stays in this table
  submit_lat       double precision,  -- write-only, cleared by trigger
  submit_lng       double precision,  -- write-only, cleared by trigger
  gps_accuracy_m   real,
  manual_pin       boolean not null default false,
  user_obscure     boolean not null default false,
  is_sensitive     boolean not null default false,
  blur_level       text not null default '100m' check (blur_level in ('100m','1km','cell_0_2deg')),
  public_geom      extensions.geometry(Point,4326) not null,
  -- time and capture
  captured_at      timestamptz not null,                 -- device clock
  received_at      timestamptz not null default now(),   -- server clock
  capture_method   text not null check (capture_method in ('live_camera','file_capture')),
  photo_path       text,
  photo_hash       text check (photo_hash ~ '^[0-9a-f]{64}$'),
  status           public.report_status not null default 'new',
  quality          public.record_quality not null default 'casual',
  constraint reports_submit_cleared check (submit_lat is null and submit_lng is null),
  constraint reports_kind_fields check (
    (kind = 'litter'   and taxon_group is null and litter_type is not null) or
    (kind = 'sighting' and litter_type is null and taxon_group is not null))
);
alter table public.reports enable row level security;
create index reports_public_gix on public.reports using gist (public_geom);
create index reports_site_ix    on public.reports (site_id, received_at desc);
create index reports_photo_ix   on public.reports (photo_path);
create index reports_user_ix    on public.reports (user_id);

create table public.report_exact (
  report_id  uuid primary key
             references public.reports(id) on delete cascade deferrable initially deferred,
  exact_geom extensions.geometry(Point,4326) not null,
  accuracy_m real,
  created_at timestamptz not null default now()
);
alter table public.report_exact enable row level security;
create index report_exact_gix on public.report_exact using gist (exact_geom);

-- Blur once, store it. Re-randomising per request would let someone average back to the true point.
create or replace function public.blur_point(p_lat double precision, p_lng double precision, p_level text)
returns extensions.geometry
language plpgsql volatile set search_path = '' as $$
declare
  cell constant double precision := 0.2;   -- iNaturalist's obscuring cell
  base_lat double precision;
  base_lng double precision;
begin
  if p_level = 'cell_0_2deg' then
    base_lat := floor(p_lat / cell) * cell;
    base_lng := floor(p_lng / cell) * cell;
    return extensions.st_setsrid(extensions.st_makepoint(base_lng + random() * cell, base_lat + random() * cell), 4326);
  elsif p_level = '1km' then
    return extensions.st_setsrid(extensions.st_makepoint(round(p_lng::numeric, 2)::float8, round(p_lat::numeric, 2)::float8), 4326);
  else  -- '100m'
    return extensions.st_setsrid(extensions.st_makepoint(round(p_lng::numeric, 3)::float8, round(p_lat::numeric, 3)::float8), 4326);
  end if;
end $$;

create or replace function public.reports_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_groups jsonb;
  v_name   text;
  v_ai     record;
begin
  new.user_id := coalesce(auth.uid(), new.user_id);        -- postgres seeding may pass user_id; clients cannot
  if new.user_id is null then raise exception 'Sign in first'; end if;
  if new.submit_lat is null or new.submit_lng is null
     or new.submit_lat not between -90 and 90 or new.submit_lng not between -180 and 180 then
    raise exception 'A location is needed';
  end if;

  new.received_at   := now();
  new.status        := 'new';
  new.expert_choice := null;
  new.expert_by     := null;
  new.ai_label      := null;
  new.ai_confidence := null;
  new.ai_model      := null;

  -- sensitivity (deterministic)
  if new.kind = 'litter' then
    new.is_sensitive := false;
    new.blur_level   := '100m';
  else
    select value into v_groups from public.app_config where key = 'sensitive_groups';
    v_name := lower(coalesce(new.species_text, '') || ' ' || coalesce(new.user_choice, ''));
    new.is_sensitive := new.user_obscure
      or coalesce(v_groups ? new.taxon_group, false)
      or exists (select 1 from public.sensitive_taxa t
                 where v_name like '%' || t.common_lc || '%' or v_name like '%' || t.scientific_lc || '%');
    new.blur_level := case when new.is_sensitive then 'cell_0_2deg' else '1km' end;
  end if;

  new.public_geom := public.blur_point(new.submit_lat, new.submit_lng, new.blur_level);

  -- exact point goes to the protected table (FK is deferred, so the parent row may come later in this statement)
  insert into public.report_exact (report_id, exact_geom, accuracy_m)
  values (new.id,
          extensions.st_setsrid(extensions.st_makepoint(new.submit_lng, new.submit_lat), 4326),
          new.gps_accuracy_m);
  new.submit_lat := null;
  new.submit_lng := null;

  -- AI provenance only from the server-written table
  if new.photo_hash is not null then
    select s.label, s.confidence, s.model into v_ai
    from public.ai_suggestions s
    where s.user_id = new.user_id and s.photo_hash = new.photo_hash
    order by s.created_at desc limit 1;
    if found then
      new.ai_label := v_ai.label; new.ai_confidence := v_ai.confidence; new.ai_model := v_ai.model;
    end if;
  end if;

  -- quality label (P0 subset of the ladder; 'reviewed' only via expert_choice from P1)
  new.quality := case
    when new.manual_pin or new.photo_path is null or new.capture_method <> 'live_camera'
         or coalesce(new.gps_accuracy_m, 9999) > 100 then 'casual'
    else 'needs_id' end;
  return new;
end $$;
create trigger reports_bi before insert on public.reports
  for each row execute function public.reports_before_insert();

-- Every action writes the one ledger; reports earn 0 until P1 confirmations exist.
create or replace function public.ledger_on_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
  values (new.user_id,
          case new.kind when 'litter' then 'report_litter' else 'report_sighting' end,
          0, 'reports', new.id, 'Points come when another person confirms it')
  on conflict on constraint points_ledger_once do nothing;
  return null;
end $$;
create trigger reports_ai_ledger after insert on public.reports
  for each row execute function public.ledger_on_report();

revoke execute on function public.blur_point(double precision, double precision, text),
                           public.reports_before_insert(), public.ledger_on_report()
  from public, anon, authenticated;
