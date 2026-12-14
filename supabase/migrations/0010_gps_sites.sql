-- GPS site detection (Host decision, Dec 14, 2026): no QR needed at a site.
-- nearest_site: the closest site whose radius contains the point, else null.
-- create_spot: a signed-in, consenting user starts a new 500 m spot where they stand,
-- unless an existing site already covers that point (then that site is returned).

create or replace function public.nearest_site(p_lat double precision, p_lng double precision)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', s.slug, 'name_en', s.name_en, 'kind', s.kind,
           'distance_m', round(extensions.st_distance(
              s.center::extensions.geography,
              extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography)))
  from public.sites s
  where extensions.st_dwithin(
          s.center::extensions.geography,
          extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
          s.radius_m)
  order by extensions.st_distance(
          s.center::extensions.geography,
          extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography)
  limit 1
$$;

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
  if p_lat not between 22 and 25.5 or p_lng not between 51 and 56.5 then
    raise exception 'Spots can only be started inside the UAE study area';
  end if;
  existing := public.nearest_site(p_lat, p_lng);
  if existing is not null then
    return existing;
  end if;
  v_name := left(coalesce(nullif(trim(p_name), ''), 'New spot'), 40);
  v_slug := 'spot-' || substr(md5(gen_random_uuid()::text), 1, 8);
  insert into public.sites (slug, name_en, kind, center, radius_m, rules_note)
  values (v_slug, v_name, 'other',
          extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326), 500,
          'Started by a visitor; an admin can rename or merge it');
  return public.nearest_site(p_lat, p_lng);
end $$;

revoke execute on function public.nearest_site(double precision, double precision),
                           public.create_spot(double precision, double precision, text) from public;
grant  execute on function public.nearest_site(double precision, double precision) to anon, authenticated;
grant  execute on function public.create_spot(double precision, double precision, text) to authenticated;

-- iNaturalist layer as plain lat/lng. Obscured records are left out: iNaturalist moved them on purpose.
create view public.inat_public with (security_invoker = on) as
select inat_id, taxon_name, common_name, iconic_taxon, observed_on, quality_grade, license_code, url,
       extensions.st_y(geom) as lat, extensions.st_x(geom) as lng
from public.inat_cache
where not obscured;
grant select on public.inat_public to anon, authenticated;
