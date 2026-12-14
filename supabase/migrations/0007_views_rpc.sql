-- PUBLIC view. Deliberately NOT security_invoker: it runs as its owner so anonymous visitors can read it,
-- and it exposes only safe columns (no user_id, no exact point, no photo for sensitive records).
-- The Supabase advisor will warn "security definer view"; that is expected and documented here.
create view public.reports_public with (security_barrier = on) as
select r.id, r.kind, r.site_id, r.litter_type, r.item_count, r.taxon_group,
       coalesce(r.expert_choice, r.user_choice, r.species_text) as label,
       extensions.st_y(r.public_geom) as lat,
       extensions.st_x(r.public_geom) as lng,
       r.blur_level, r.is_sensitive,
       case when r.is_sensitive then date_trunc('day', r.captured_at) else r.captured_at end as observed_at,
       r.status, r.quality,
       case when r.is_sensitive then null else r.photo_path end as photo_path
from public.reports r
where r.status <> 'hidden';

-- Effort for researchers without opening trips (pitch photos and positions stay private).
create or replace function public.trip_effort(p_trip uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'minutes', round(extract(epoch from (coalesce(t.checkout_at, now()) - t.checkin_at)) / 60),
           'group_size', t.group_size,
           'result', t.result)
  from public.trips t
  where t.id = p_trip and (t.user_id = auth.uid() or public.is_researcher())
$$;

-- RESEARCHER view. security_invoker = on, so RLS on reports and report_exact decides the rows:
-- anon gets nothing, a member gets own rows, a researcher gets all.
create view public.researcher_export with (security_invoker = on) as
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
       public.trip_effort(r.trip_id) as effort
from public.reports r
join public.report_exact e on e.report_id = r.id
left join public.sites s on s.id = r.site_id
where r.status <> 'hidden';

-- Site page: counts only, trips never expose a position.
create or replace function public.site_summary(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'site', jsonb_build_object('id', s.id, 'slug', s.slug, 'name_en', s.name_en, 'name_ar', s.name_ar,
                               'kind', s.kind, 'lat', extensions.st_y(s.center), 'lng', extensions.st_x(s.center),
                               'radius_m', s.radius_m, 'rules_note', s.rules_note),
    'open_litter',   (select count(*) from public.reports r
                      where r.site_id = s.id and r.kind = 'litter' and r.status in ('new','confirmed')),
    'sightings_30d', (select count(*) from public.reports r
                      where r.site_id = s.id and r.kind = 'sighting' and r.status <> 'hidden'
                        and r.received_at > now() - interval '30 days'),
    'notrace_30d',   (select coalesce(jsonb_object_agg(x.result, x.n), '{}'::jsonb) from (
                        select t.result, count(*) as n from public.trips t
                        where t.site_id = s.id and t.result <> 'open'
                          and t.checkout_at > now() - interval '30 days'
                        group by t.result) x))
  from public.sites s where s.slug = p_slug
$$;

-- Storage helper: is this photo visible to the caller? Definer so anon can be told yes for public photos.
create or replace function public.photo_visible(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select split_part(p_name, '/', 1) = coalesce(auth.uid()::text, '-')
      or exists (select 1 from public.reports r
                 where r.photo_path = p_name and r.status <> 'hidden'
                   and (not r.is_sensitive or public.is_researcher()))
$$;

revoke execute on function public.trip_effort(uuid), public.site_summary(text), public.photo_visible(text) from public;
grant  execute on function public.site_summary(text), public.photo_visible(text) to anon, authenticated;
grant  execute on function public.trip_effort(uuid) to authenticated;
