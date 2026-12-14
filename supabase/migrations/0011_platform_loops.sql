-- Additive platform loops migration (keeps 0001-0010 tables, triggers, and RLS untouched).
-- Adds: organism_id + sites_public, peer confirmations (+5), clean-up closures (+20),
-- researcher review actions, community events + check-ins (+10), observation requests, and access_log.

alter table public.reports
  add column if not exists organism_id text check (char_length(organism_id) <= 60);

-- Append organism_id to researcher_export keeping existing column order intact.
create or replace view public.researcher_export with (security_invoker = on) as
select r.id, r.kind, r.site_id, s.name_en as site_name, s.slug as site_slug, r.trip_id,
       extensions.st_y(e.exact_geom) as lat,
       extensions.st_x(e.exact_geom) as lng,
       e.accuracy_m, r.manual_pin,
       extensions.st_y(r.public_geom) as public_lat,
       extensions.st_x(r.public_geom) as public_lng,
       r.blur_level, r.is_sensitive,
       r.captured_at, r.received_at, r.capture_method, r.photo_path, r.photo_hash,
       r.litter_type, r.item_count, r.taxon_group, r.species_text, r.note,
       r.ai_label, r.ai_confidence, r.ai_model,
       r.user_choice, r.user_accepted_ai, r.expert_choice,
       r.quality, r.status,
       'obs-' || left(md5(r.user_id::text), 10) as observer_code,
       public.trip_effort(r.trip_id) as effort,
       r.organism_id
from public.reports r
join public.report_exact e on e.report_id = r.id
left join public.sites s on s.id = r.site_id
where r.status <> 'hidden';

grant select on public.researcher_export to authenticated;

-- Public site view with plain lat/lng so map/picker never needs raw geometry parsing.
create or replace view public.sites_public with (security_invoker = on) as
select s.id, s.slug, s.name_en, s.name_ar, s.kind,
       extensions.st_y(s.center) as lat,
       extensions.st_x(s.center) as lng,
       s.radius_m, s.rules_note
from public.sites s;

grant select on public.sites_public to anon, authenticated;

-- Ensure app_config.points includes event points without overwriting existing keys.
update public.app_config
set value = jsonb_set(value, '{event}', '10'::jsonb, true)
where key = 'points' and not (value ? 'event');

-- ---------- Peer confirmations ----------
create table if not exists public.report_confirmations (
  id         bigint generated always as identity primary key,
  report_id  uuid not null references public.reports(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (report_id, user_id)
);
alter table public.report_confirmations enable row level security;
revoke all on public.report_confirmations from anon;
revoke insert, update, delete on public.report_confirmations from authenticated;
grant select on public.report_confirmations to authenticated;

create policy report_confirmations_select on public.report_confirmations
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_researcher()));

-- ---------- Clean-up closures ----------
create table if not exists public.report_cleanups (
  id         bigint generated always as identity primary key,
  report_id  uuid not null unique references public.reports(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  photo_path text not null,
  photo_hash text not null check (photo_hash ~ '^[0-9a-f]{64}$'),
  lat        double precision check (lat is null or lat between -90 and 90),
  lng        double precision check (lng is null or lng between -180 and 180),
  created_at timestamptz not null default now()
);
alter table public.report_cleanups enable row level security;
revoke all on public.report_cleanups from anon;
revoke insert, update, delete on public.report_cleanups from authenticated;
grant select on public.report_cleanups to authenticated;

create policy report_cleanups_select on public.report_cleanups
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_researcher()));

-- ---------- Community events ----------
create table if not exists public.events (
  id             uuid primary key default gen_random_uuid(),
  site_id        uuid references public.sites(id) on delete set null,
  title          text not null check (char_length(title) between 3 and 120),
  description    text check (char_length(description) <= 600),
  starts_at      timestamptz not null,
  ends_at        timestamptz,
  location_text  text check (char_length(location_text) <= 120),
  luma_url       text,
  source_url     text unique,
  organiser_name text check (char_length(organiser_name) <= 80),
  category       text not null default 'cleanup' check (category in ('cleanup','wildlife','camping','restoration','other')),
  status         text not null default 'unverified' check (status in ('unverified','approved','hidden')),
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);
alter table public.events enable row level security;
create index if not exists events_starts_ix on public.events (starts_at asc);
revoke insert, update, delete on public.events from anon, authenticated;
grant select on public.events to anon, authenticated;

create policy events_select_public on public.events
  for select to anon, authenticated using (status <> 'hidden');

create table if not exists public.event_rsvps (
  id            uuid not null unique default gen_random_uuid(),
  event_id      uuid not null references public.events(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  checked_in_at timestamptz,
  created_at    timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table public.event_rsvps enable row level security;
revoke all on public.event_rsvps from anon;
revoke insert, update, delete on public.event_rsvps from authenticated;
grant select on public.event_rsvps to authenticated;

create policy event_rsvps_select_own on public.event_rsvps
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.event_going_count(p_event_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.event_rsvps where event_id = p_event_id
$$;

revoke execute on function public.event_going_count(uuid) from public;
grant  execute on function public.event_going_count(uuid) to anon, authenticated;

create or replace view public.events_public with (security_invoker = on) as
select e.id, e.site_id, s.slug as site_slug, s.name_en as site_name,
       e.title, e.description, e.starts_at, e.ends_at, e.location_text,
       e.luma_url, e.source_url, e.organiser_name, e.category, e.status, e.created_at,
       public.event_going_count(e.id) as going_count
from public.events e
left join public.sites s on s.id = e.site_id
where e.status <> 'hidden';

revoke all on public.events_public from anon, authenticated;
grant select on public.events_public to anon, authenticated;

-- ---------- Observation requests (area-level bounties) ----------
create table if not exists public.observation_requests (
  id           uuid primary key default gen_random_uuid(),
  site_id      uuid not null references public.sites(id) on delete cascade,
  taxon_group  text not null check (taxon_group in ('bird','reptile','mammal','marine','insect','plant','other')),
  title        text not null check (char_length(title) between 3 and 120),
  instructions text check (char_length(instructions) <= 400),
  target_until date,
  active       boolean not null default true,
  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
alter table public.observation_requests enable row level security;
revoke insert, update, delete on public.observation_requests from anon, authenticated;
grant select on public.observation_requests to anon, authenticated;

create policy observation_requests_select_active on public.observation_requests
  for select to anon, authenticated using (active = true);

-- ---------- Researcher access & review log ----------
create table if not exists public.access_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  action     text not null,
  details    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.access_log enable row level security;
revoke all on public.access_log from anon, authenticated;
grant select on public.access_log to authenticated;

create policy access_log_select_admin on public.access_log
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role in ('moderator','admin')));

-- ---------- SECURITY DEFINER RPCs ----------

-- 1. Peer confirmation (+5 pts to original reporter; never self-confirm)
create or replace function public.confirm_report(p_report_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_rep    record;
  v_pts    int;
  v_ins_id bigint;
begin
  if v_uid is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  select id, user_id, status into v_rep from public.reports where id = p_report_id and status <> 'hidden';
  if not found then raise exception 'Report not found'; end if;
  if v_rep.status = 'closed' then raise exception 'This report is already closed'; end if;
  if v_rep.user_id = v_uid then raise exception 'You cannot confirm your own report'; end if;

  insert into public.report_confirmations (report_id, user_id)
  values (p_report_id, v_uid)
  on conflict (report_id, user_id) do nothing
  returning id into v_ins_id;
  if v_ins_id is null then
    raise exception 'You already confirmed this report';
  end if;

  update public.reports set status = 'confirmed' where id = p_report_id and status = 'new';

  select coalesce((value->>'report_confirmed')::int, 5) into v_pts from public.app_config where key = 'points';
  insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
  values (v_rep.user_id, 'report_confirmed', v_pts, 'reports', p_report_id, 'Confirmed by another visitor')
  on conflict on constraint points_ledger_once do nothing;

  return jsonb_build_object('ok', true, 'status', 'confirmed', 'points_awarded_to_reporter', v_pts);
end $$;

-- 2. Clean-up closure (+20 pts to cleaner only if different from original reporter)
create or replace function public.close_litter_report(
  p_report_id uuid,
  p_photo_path text,
  p_photo_hash text,
  p_lat double precision default null,
  p_lng double precision default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_rep  record;
  v_pts  int;
  v_own  boolean;
begin
  if v_uid is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  if p_photo_path is null or p_photo_path not like v_uid::text || '/%' then
    raise exception 'A live after photo in your folder is required';
  end if;
  if p_photo_hash is null or p_photo_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'A valid photo hash is required';
  end if;

  select id, user_id, kind, status into v_rep from public.reports where id = p_report_id and status <> 'hidden';
  if not found then raise exception 'Report not found'; end if;
  if v_rep.kind <> 'litter' then raise exception 'Only litter reports can be marked cleaned'; end if;
  if v_rep.status = 'closed' then raise exception 'This litter spot is already marked cleaned'; end if;

  insert into public.report_cleanups (report_id, user_id, photo_path, photo_hash, lat, lng)
  values (p_report_id, v_uid, p_photo_path, p_photo_hash, p_lat, p_lng);

  update public.reports set status = 'closed' where id = p_report_id;

  v_own := (v_rep.user_id = v_uid);
  select coalesce((value->>'cleanup')::int, 20) into v_pts from public.app_config where key = 'points';
  if v_own then v_pts := 0; end if;

  insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
  values (v_uid, 'cleanup', v_pts, 'reports', p_report_id,
          case when v_own then 'Cleaned your own report (0 pts)' else 'Clean-up verified with after photo' end)
  on conflict on constraint points_ledger_once do nothing;

  return jsonb_build_object('ok', true, 'status', 'closed', 'points_earned', v_pts, 'own_report', v_own);
end $$;

-- 3. Researcher review actions & individual organism tagging
create or replace function public.review_report(
  p_report_id uuid,
  p_verdict text,
  p_expert_choice text default null,
  p_organism_id text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  v_rep     record;
  v_quality public.record_quality;
  v_status  public.report_status;
  v_choice  text;
begin
  if v_uid is null or not public.is_researcher() then
    raise exception 'Researcher access is required';
  end if;
  if p_verdict not in ('agree','id_wrong','captive','duplicate','location_wrong','tag_individual') then
    raise exception 'Unknown review verdict';
  end if;

  select * into v_rep from public.reports where id = p_report_id;
  if not found then raise exception 'Report not found'; end if;

  v_quality := v_rep.quality;
  v_status  := v_rep.status;
  v_choice  := v_rep.expert_choice;

  if p_verdict = 'agree' then
    v_quality := 'reviewed';
    v_choice  := coalesce(nullif(trim(p_expert_choice), ''), v_rep.user_choice, v_rep.species_text, v_rep.litter_type, v_rep.taxon_group);
    if v_status = 'new' then v_status := 'confirmed'; end if;
  elsif p_verdict = 'id_wrong' then
    if nullif(trim(p_expert_choice), '') is null then
      raise exception 'Enter the corrected identification first';
    end if;
    v_quality := 'reviewed';
    v_choice  := left(trim(p_expert_choice), 80);
  elsif p_verdict in ('captive','location_wrong') then
    v_quality := 'casual';
    v_choice  := coalesce(nullif(trim(p_expert_choice), ''), p_verdict);
  elsif p_verdict = 'duplicate' then
    v_status  := 'hidden';
  end if;

  update public.reports
  set expert_choice = v_choice,
      expert_by     = v_uid,
      quality       = v_quality,
      status        = v_status,
      organism_id   = coalesce(nullif(trim(p_organism_id), ''), organism_id)
  where id = p_report_id;

  insert into public.access_log (user_id, action, details)
  values (v_uid, 'review_report', jsonb_build_object(
    'report_id', p_report_id, 'verdict', p_verdict, 'expert_choice', v_choice, 'organism_id', p_organism_id));

  return jsonb_build_object('ok', true, 'quality', v_quality, 'status', v_status,
                            'expert_choice', v_choice, 'organism_id', coalesce(nullif(trim(p_organism_id), ''), v_rep.organism_id));
end $$;

-- 4. Community events: create, RSVP, check in (+10 pts)
create or replace function public.create_event(
  p_title text,
  p_starts_at timestamptz,
  p_site_id uuid default null,
  p_location_text text default null,
  p_description text default null,
  p_luma_url text default null,
  p_organiser_name text default null,
  p_category text default 'cleanup'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  if coalesce(nullif(trim(p_title), ''), '') = '' then
    raise exception 'An event title is required';
  end if;
  insert into public.events (site_id, title, description, starts_at, location_text, luma_url, organiser_name, category, status, created_by)
  values (p_site_id, left(trim(p_title), 120), left(nullif(trim(p_description), ''), 600), p_starts_at,
          left(nullif(trim(p_location_text), ''), 120), nullif(trim(p_luma_url), ''),
          left(nullif(trim(p_organiser_name), ''), 80), coalesce(nullif(p_category, ''), 'cleanup'), 'unverified', v_uid)
  returning id into v_id;

  insert into public.event_rsvps (event_id, user_id) values (v_id, v_uid) on conflict do nothing;
  return jsonb_build_object('ok', true, 'id', v_id, 'status', 'unverified');
end $$;

create or replace function public.rsvp_event(p_event_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_going boolean;
begin
  if v_uid is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  if not exists (select 1 from public.events where id = p_event_id and status <> 'hidden') then
    raise exception 'Event not found';
  end if;
  if exists (select 1 from public.event_rsvps where event_id = p_event_id and user_id = v_uid) then
    delete from public.event_rsvps where event_id = p_event_id and user_id = v_uid and checked_in_at is null;
    v_going := exists (select 1 from public.event_rsvps where event_id = p_event_id and user_id = v_uid);
  else
    insert into public.event_rsvps (event_id, user_id) values (p_event_id, v_uid);
    v_going := true;
  end if;
  return jsonb_build_object('ok', true, 'going', v_going);
end $$;

create or replace function public.checkin_event(p_event_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  v_ev      record;
  v_rsvp_id uuid;
  v_pts     int;
begin
  if v_uid is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  select id, title into v_ev from public.events where id = p_event_id and status <> 'hidden';
  if not found then raise exception 'Event not found'; end if;

  insert into public.event_rsvps (event_id, user_id, checked_in_at)
  values (p_event_id, v_uid, now())
  on conflict (event_id, user_id) do update set checked_in_at = coalesce(public.event_rsvps.checked_in_at, now())
  returning id into v_rsvp_id;

  select coalesce((value->>'event')::int, 10) into v_pts from public.app_config where key = 'points';
  insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
  values (v_uid, 'event', v_pts, 'event_rsvps', v_rsvp_id, left(v_ev.title, 80))
  on conflict on constraint points_ledger_once do nothing;

  return jsonb_build_object('ok', true, 'points_earned', v_pts);
end $$;

-- 5. Observation requests & logged researcher exports
create or replace function public.create_observation_request(
  p_site_id uuid,
  p_taxon_group text,
  p_title text,
  p_instructions text default null,
  p_target_until date default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null or not public.is_researcher() then
    raise exception 'Researcher access is required';
  end if;
  insert into public.observation_requests (site_id, taxon_group, title, instructions, target_until, created_by)
  values (p_site_id, p_taxon_group, left(trim(p_title), 120), left(nullif(trim(p_instructions), ''), 400), p_target_until, v_uid)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.log_research_export(
  p_count int,
  p_filter jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.is_researcher() then
    raise exception 'Researcher access is required';
  end if;
  insert into public.access_log (user_id, action, details)
  values (v_uid, 'darwin_core_export', jsonb_build_object('count', p_count, 'filter', coalesce(p_filter, '{}'::jsonb)));
  return jsonb_build_object('logged', true);
end $$;

revoke execute on function
  public.confirm_report(uuid),
  public.close_litter_report(uuid, text, text, double precision, double precision),
  public.review_report(uuid, text, text, text),
  public.create_event(text, timestamptz, uuid, text, text, text, text, text),
  public.rsvp_event(uuid),
  public.checkin_event(uuid),
  public.create_observation_request(uuid, text, text, text, date),
  public.log_research_export(int, jsonb)
from public, anon;

grant execute on function
  public.confirm_report(uuid),
  public.close_litter_report(uuid, text, text, double precision, double precision),
  public.review_report(uuid, text, text, text),
  public.create_event(text, timestamptz, uuid, text, text, text, text, text),
  public.rsvp_event(uuid),
  public.checkin_event(uuid),
  public.create_observation_request(uuid, text, text, text, date),
  public.log_research_export(int, jsonb)
to authenticated;
