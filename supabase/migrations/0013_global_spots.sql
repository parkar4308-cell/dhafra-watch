-- Testers can be anywhere in the world (Host, Dec 14, 2026): drop the UAE-only box from create_spot.
-- Only a valid coordinate is required now. Everything else is unchanged from 0010.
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
  v_name := left(coalesce(nullif(trim(p_name), ''), 'New spot'), 40);
  v_slug := 'spot-' || substr(md5(gen_random_uuid()::text), 1, 8);
  insert into public.sites (slug, name_en, kind, center, radius_m, rules_note)
  values (v_slug, v_name, 'other',
          extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326), 500,
          'Started by a visitor; an admin can rename or merge it');
  return public.nearest_site(p_lat, p_lng);
end $$;

revoke execute on function public.create_spot(double precision, double precision, text) from public;
grant  execute on function public.create_spot(double precision, double precision, text) to authenticated;
