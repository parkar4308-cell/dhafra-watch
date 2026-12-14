-- 0018_integrity_2.sql (AGY swarm findings, Dec 14, 2026)
-- Trip points capped, reused photos refused, points only at approved events,
-- visitor spots capped, event links must be https, re-ID matches need a minimum similarity.

-- ---------- 1. Clean-exit points: at most 2 a day per person ----------
create or replace function public.ledger_on_trip() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pts int;
begin
  if new.result in ('pass','fail','needs_check') and new.result is distinct from old.result then
    select (value->>'trip_pass')::int into pts from public.app_config where key = 'points';
    if new.result = 'pass' and public.awards_today(new.user_id, 'trip_checkout') >= 2 then pts := 0; end if;
    insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
    values (new.user_id, 'trip_checkout', case when new.result = 'pass' then pts else 0 end, 'trips', new.id,
            case when new.result = 'pass' and pts = 0 then 'Self-reported clean exit (daily points limit reached)'
                 when new.result = 'pass' then 'Self-reported clean exit, rules passed'
                 when new.result = 'fail' then 'Litter left at the pitch'
                 else 'Waiting for a person to check the photos' end)
    on conflict on constraint points_ledger_once
    do update set delta = excluded.delta, note = excluded.note;
  end if;
  return null;
end $$;
revoke execute on function public.ledger_on_trip() from public, anon, authenticated;

-- ---------- 2. A photo can prove only one thing ----------
create or replace function public.cleanup_photo_unique() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.report_cleanups c where c.photo_hash = new.photo_hash)
     or exists (select 1 from public.reports r where r.photo_hash = new.photo_hash) then
    raise exception 'This photo was already used. Take a new after photo at the spot.';
  end if;
  return new;
end $$;
revoke execute on function public.cleanup_photo_unique() from public, anon, authenticated;
drop trigger if exists report_cleanups_photo_unique on public.report_cleanups;
create trigger report_cleanups_photo_unique before insert on public.report_cleanups
  for each row execute function public.cleanup_photo_unique();

-- ---------- 3. Event check-in: points only at events a moderator approved ----------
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
  select id, title, site_id, starts_at, ends_at, created_by, status into v_ev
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
  if v_ev.status <> 'approved' then
    v_pts := 0; v_note := v_note || ' (event not approved yet, no points)';
  elsif v_ev.site_id is null then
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

-- ---------- 4. Visitor spots: at most 5 new spots a day per person ----------
create or replace function public.create_spot(p_lat double precision, p_lng double precision, p_name text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  existing jsonb;
  v_slug   text;
  v_name   text;
begin
  if auth.uid() is null or not public.can_contribute() then
    raise exception 'Sign in and accept the terms first';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'A valid location is needed';
  end if;
  existing := public.nearest_site(p_lat, p_lng);
  if existing is not null then
    return existing;
  end if;
  if (select count(*) from public.access_log
      where user_id = auth.uid() and action = 'create_spot' and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'You can start 5 new spots a day. Save at an existing site or try tomorrow.';
  end if;
  v_name := left(coalesce(nullif(trim(p_name), ''), 'New spot'), 40);
  v_slug := 'spot-' || substr(md5(gen_random_uuid()::text), 1, 8);
  insert into public.sites (slug, name_en, kind, center, radius_m, rules_note)
  values (v_slug, v_name, 'other',
          extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326), 500,
          'Started by a visitor; an admin can rename or merge it');
  insert into public.access_log (user_id, action, details) values (auth.uid(), 'create_spot', jsonb_build_object('slug', v_slug));
  return public.nearest_site(p_lat, p_lng);
end $$;
revoke execute on function public.create_spot(double precision, double precision, text) from public, anon;
grant  execute on function public.create_spot(double precision, double precision, text) to authenticated;

-- ---------- 5. Event links must be https ----------
alter table public.events drop constraint if exists events_luma_https;
alter table public.events add constraint events_luma_https check (luma_url is null or luma_url ~ '^https://');

-- ---------- 6. Re-ID: never suggest a weak match ----------
create or replace function public.match_individual_animal(
  p_embedding extensions.vector(1536),
  p_taxon_group text,
  p_limit int default 3,
  p_exclude_report_id uuid default null
) returns table (
  report_id uuid,
  organism_id text,
  species_label text,
  site_name text,
  captured_at timestamptz,
  similarity double precision
)
language sql stable security definer set search_path = '' as $$
  select r.id as report_id,
         r.organism_id,
         coalesce(r.expert_choice, r.user_choice, r.species_text, r.taxon_group) as species_label,
         s.name_en as site_name,
         r.captured_at,
         1 - (e.embedding operator(extensions.<=>) p_embedding) as similarity
  from public.report_embeddings e
  join public.reports r on r.id = e.report_id
  left join public.sites s on s.id = r.site_id
  where public.is_researcher()
    and r.kind = 'sighting'
    and r.status <> 'hidden'
    and r.taxon_group = p_taxon_group
    and r.organism_id is not null
    and (p_exclude_report_id is null or r.id <> p_exclude_report_id)
    and 1 - (e.embedding operator(extensions.<=>) p_embedding) >= 0.55
  order by e.embedding operator(extensions.<=>) p_embedding
  limit greatest(1, least(p_limit, 10))
$$;
revoke execute on function public.match_individual_animal(extensions.vector, text, int, uuid) from public, anon;
grant  execute on function public.match_individual_animal(extensions.vector, text, int, uuid) to authenticated;
