-- 0017_integrity.sql (evaluation 2, Dec 14, 2026)
-- 1. Exact site centres are no longer readable through the API (visitor spots can be someone's home).
-- 2. Points need presence, a time window and daily caps: no farming from home or with throwaway accounts.

-- ---------- 1. sites: every column except the exact centre ----------
revoke select on public.sites from anon, authenticated;
grant select (id, slug, name_en, name_ar, kind, radius_m, rules_note, created_at) on public.sites to anon, authenticated;

-- sites_public must read the centre to publish it (rounded for visitor spots), so it runs as its owner.
create or replace view public.sites_public with (security_invoker = off) as
select s.id, s.slug, s.name_en, s.name_ar, s.kind,
       case when s.kind = 'other' then round(extensions.st_y(s.center)::numeric, 2)::float8 else extensions.st_y(s.center) end as lat,
       case when s.kind = 'other' then round(extensions.st_x(s.center)::numeric, 2)::float8 else extensions.st_x(s.center) end as lng,
       s.radius_m, s.rules_note
from public.sites s;
grant select on public.sites_public to anon, authenticated;

-- ---------- shared helpers ----------
-- Metres between a point and the exact (unblurred) location of a report.
create or replace function public.report_distance_m(p_report uuid, p_lat double precision, p_lng double precision)
returns double precision
language sql stable security definer set search_path = '' as $$
  select extensions.st_distance(
           coalesce(e.exact_geom, r.public_geom)::extensions.geography,
           extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography)
  from public.reports r left join public.report_exact e on e.report_id = r.id
  where r.id = p_report
$$;
revoke execute on function public.report_distance_m(uuid, double precision, double precision) from public, anon, authenticated;

-- How many point awards of one kind this user got in the last 24 hours.
create or replace function public.awards_today(p_uid uuid, p_action text)
returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.points_ledger
  where user_id = p_uid and action = p_action and delta > 0 and created_at > now() - interval '24 hours'
$$;
revoke execute on function public.awards_today(uuid, text) from public, anon, authenticated;

-- ---------- 2a. confirm a report: only from near the report ----------
drop function if exists public.confirm_report(uuid);
create or replace function public.confirm_report(
  p_report_id uuid,
  p_lat double precision default null,
  p_lng double precision default null,
  p_acc real default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid    uuid := auth.uid();
  v_rep    record;
  v_pts    int;
  v_ins_id bigint;
  v_dist   double precision;
begin
  if v_uid is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  select id, user_id, status into v_rep from public.reports where id = p_report_id and status <> 'hidden';
  if not found then raise exception 'Report not found'; end if;
  if v_rep.status = 'closed' then raise exception 'This report is already closed'; end if;
  if v_rep.user_id = v_uid then raise exception 'You cannot confirm your own report'; end if;
  if p_lat is null or p_lng is null then
    raise exception 'Turn on location: you can only confirm a report you are standing near';
  end if;
  v_dist := public.report_distance_m(p_report_id, p_lat, p_lng);
  if v_dist > 300 + least(coalesce(p_acc, 100), 100) then
    raise exception 'You are % m away. Confirm a report only when you can see it.', round(v_dist);
  end if;

  insert into public.report_confirmations (report_id, user_id)
  values (p_report_id, v_uid)
  on conflict (report_id, user_id) do nothing
  returning id into v_ins_id;
  if v_ins_id is null then raise exception 'You already confirmed this report'; end if;

  update public.reports set status = 'confirmed' where id = p_report_id and status = 'new';

  select coalesce((value->>'report_confirmed')::int, 5) into v_pts from public.app_config where key = 'points';
  -- The reporter earns at most 10 confirmation awards a day, however many accounts confirm.
  if public.awards_today(v_rep.user_id, 'report_confirmed') >= 10 then v_pts := 0; end if;
  insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
  values (v_rep.user_id, 'report_confirmed', v_pts, 'reports', p_report_id, 'Confirmed by another visitor on site')
  on conflict on constraint points_ledger_once do nothing;

  return jsonb_build_object('ok', true, 'status', 'confirmed', 'points_awarded_to_reporter', v_pts);
end $$;
revoke execute on function public.confirm_report(uuid, double precision, double precision, real) from public, anon;
grant  execute on function public.confirm_report(uuid, double precision, double precision, real) to authenticated;

-- ---------- 2b. clean-up: at the spot, with a real uploaded photo, capped ----------
drop function if exists public.close_litter_report(uuid, text, text, double precision, double precision);
create or replace function public.close_litter_report(
  p_report_id uuid,
  p_photo_path text,
  p_photo_hash text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_acc real default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_rep  record;
  v_pts  int;
  v_own  boolean;
  v_dist double precision;
begin
  if v_uid is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  if p_photo_path is null or p_photo_path not like v_uid::text || '/%' then
    raise exception 'A live after photo in your folder is required';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'photos' and o.name = p_photo_path) then
    raise exception 'The after photo did not upload. Try again with signal.';
  end if;
  if p_photo_hash is null or p_photo_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'A valid photo hash is required';
  end if;

  select id, user_id, kind, status into v_rep from public.reports where id = p_report_id and status <> 'hidden';
  if not found then raise exception 'Report not found'; end if;
  if v_rep.kind <> 'litter' then raise exception 'Only litter reports can be marked cleaned'; end if;
  if v_rep.status = 'closed' then raise exception 'This litter spot is already marked cleaned'; end if;
  if p_lat is null or p_lng is null then
    raise exception 'Turn on location: clean-ups count only at the litter spot';
  end if;
  v_dist := public.report_distance_m(p_report_id, p_lat, p_lng);
  if v_dist > 150 + least(coalesce(p_acc, 100), 100) then
    raise exception 'You are % m from this litter spot. Mark it cleaned when you are there.', round(v_dist);
  end if;

  insert into public.report_cleanups (report_id, user_id, photo_path, photo_hash, lat, lng)
  values (p_report_id, v_uid, p_photo_path, p_photo_hash, p_lat, p_lng);

  update public.reports set status = 'closed' where id = p_report_id;

  v_own := (v_rep.user_id = v_uid);
  select coalesce((value->>'cleanup')::int, 20) into v_pts from public.app_config where key = 'points';
  if v_own or public.awards_today(v_uid, 'cleanup') >= 5 then v_pts := 0; end if;

  insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
  values (v_uid, 'cleanup', v_pts, 'reports', p_report_id,
          case when v_own then 'Cleaned your own report (0 pts)'
               when v_pts = 0 then 'Clean-up logged (daily points limit reached)'
               else 'Clean-up at the spot with an after photo' end)
  on conflict on constraint points_ledger_once do nothing;

  return jsonb_build_object('ok', true, 'status', 'closed', 'points_earned', v_pts, 'own_report', v_own);
end $$;
revoke execute on function public.close_litter_report(uuid, text, text, double precision, double precision, real) from public, anon;
grant  execute on function public.close_litter_report(uuid, text, text, double precision, double precision, real) to authenticated;

-- ---------- 2c. events: at most 3 new events a day per person ----------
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
  if p_starts_at < now() - interval '1 day' then
    raise exception 'That date has passed';
  end if;
  if (select count(*) from public.events where created_by = v_uid and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'You can add 3 events a day. Try again tomorrow.';
  end if;
  insert into public.events (site_id, title, description, starts_at, location_text, luma_url, organiser_name, category, status, created_by)
  values (p_site_id, left(trim(p_title), 120), left(nullif(trim(p_description), ''), 600), p_starts_at,
          left(nullif(trim(p_location_text), ''), 120), nullif(trim(p_luma_url), ''),
          left(nullif(trim(p_organiser_name), ''), 80), coalesce(nullif(p_category, ''), 'cleanup'), 'unverified', v_uid)
  returning id into v_id;

  insert into public.event_rsvps (event_id, user_id) values (v_id, v_uid) on conflict do nothing;
  return jsonb_build_object('ok', true, 'id', v_id, 'status', 'unverified');
end $$;

-- ---------- 2d. event check-in: during the event, at its site, not your own, capped ----------
drop function if exists public.checkin_event(uuid);
create or replace function public.checkin_event(
  p_event_id uuid,
  p_lat double precision default null,
  p_lng double precision default null,
  p_acc real default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := auth.uid();
  v_ev      record;
  v_rsvp_id uuid;
  v_pts     int;
  v_note    text;
begin
  if v_uid is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  select id, title, site_id, starts_at, ends_at, created_by into v_ev
  from public.events where id = p_event_id and status <> 'hidden';
  if not found then raise exception 'Event not found'; end if;
  if now() < v_ev.starts_at - interval '1 hour'
     or now() > coalesce(v_ev.ends_at, v_ev.starts_at + interval '8 hours') + interval '1 hour' then
    raise exception 'Check-in opens 1 hour before the event and closes 1 hour after it ends';
  end if;
  if v_ev.site_id is not null then
    if p_lat is null or p_lng is null then
      raise exception 'Turn on location: check-in works only at the event';
    end if;
    if not public.site_presence_ok(v_ev.site_id, p_lat, p_lng, p_acc) then
      raise exception 'You are not at this event''s site';
    end if;
  end if;

  insert into public.event_rsvps (event_id, user_id, checked_in_at)
  values (p_event_id, v_uid, now())
  on conflict (event_id, user_id) do update set checked_in_at = coalesce(public.event_rsvps.checked_in_at, now())
  returning id into v_rsvp_id;

  select coalesce((value->>'event')::int, 10) into v_pts from public.app_config where key = 'points';
  v_note := left(v_ev.title, 80);
  if v_ev.site_id is null then
    v_pts := 0; v_note := v_note || ' (no site, so no points)';
  elsif v_ev.created_by = v_uid then
    v_pts := 0; v_note := v_note || ' (your own event, no points)';
  elsif public.awards_today(v_uid, 'event') >= 2 then
    v_pts := 0; v_note := v_note || ' (daily limit reached)';
  end if;

  insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
  values (v_uid, 'event', v_pts, 'event_rsvps', v_rsvp_id, v_note)
  on conflict on constraint points_ledger_once do nothing;

  return jsonb_build_object('ok', true, 'points_earned', v_pts);
end $$;
revoke execute on function public.checkin_event(uuid, double precision, double precision, real) from public, anon;
grant  execute on function public.checkin_event(uuid, double precision, double precision, real) to authenticated;
