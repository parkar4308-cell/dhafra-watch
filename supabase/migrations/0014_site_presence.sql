-- Presence rule (Host bug report, Dec 14, 2026: "I reported trash on Mirfa beach from my house").
-- A record or check-in may only name a site if its live GPS point is inside that site's radius
-- (plus the reported GPS error, capped at 100 m). Enforced in the database, so a modified client cannot skip it.
-- Trigger names start with "a_" so they fire before reports_bi / trips_bi, which clear or move the raw point.

create or replace function public.site_presence_ok(p_site uuid, p_lat double precision, p_lng double precision, p_acc real)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select extensions.st_distance(
             s.center::extensions.geography,
             extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography)
           <= s.radius_m + least(coalesce(p_acc, 100), 100)
    from public.sites s where s.id = p_site), false)
$$;

create or replace function public.reports_presence_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or new.site_id is null then return new; end if;   -- seeding / no site: nothing to check
  if new.manual_pin then
    raise exception 'A record at a site needs your live location, not a manual pin';
  end if;
  if not public.site_presence_ok(new.site_id, new.submit_lat, new.submit_lng, new.gps_accuracy_m) then
    raise exception 'You are not at this site. Records are saved where you are standing';
  end if;
  return new;
end $$;
drop trigger if exists reports_a_presence on public.reports;
create trigger reports_a_presence before insert on public.reports
  for each row execute function public.reports_presence_check();

create or replace function public.trips_presence_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or new.site_id is null then return new; end if;
  if not public.site_presence_ok(new.site_id, new.checkin_lat, new.checkin_lng, new.checkin_accuracy_m) then
    raise exception 'You are not at this site. Check in when you are there';
  end if;
  return new;
end $$;
drop trigger if exists trips_a_presence on public.trips;
create trigger trips_a_presence before insert on public.trips
  for each row execute function public.trips_presence_check();

revoke execute on function public.site_presence_ok(uuid, double precision, double precision, real),
                           public.reports_presence_check(), public.trips_presence_check()
  from public, anon, authenticated;

-- One-off clean-up of records saved before this rule: detach any record whose exact point is outside its site.
-- The record and its exact point are kept; only the wrong site link is removed.
update public.reports r
set site_id = null
from public.report_exact e, public.sites s
where e.report_id = r.id and s.id = r.site_id
  and extensions.st_distance(s.center::extensions.geography, e.exact_geom::extensions.geography)
      > s.radius_m + least(coalesce(e.accuracy_m, 100), 100);
