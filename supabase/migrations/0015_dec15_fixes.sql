-- Dec 15 fixes from the LLM council verdict (Dec 14, 2026).

-- 1. Remove invented demo data (seed_demo.sql). Real iNaturalist records and the real-place sites stay.
--    Deleting the demo user cascades to its 6 "[Demo]" reports, their exact points and ledger rows.
delete from public.events
where source_url like '%-demo' or source_url like '%dhafra.local%';
delete from public.observation_requests
where id in ('00000000-0000-4000-9200-000000000001', '00000000-0000-4000-9200-000000000002');
delete from auth.users where id = '00000000-0000-4000-8000-00000000d001';

-- 2. Visitor spots (kind 'other') are started where someone stands, which can be their home.
--    The public only ever sees their centre rounded to 0.01 deg (about 1 km). The exact centre stays
--    in public.sites for the server-side presence check.
create or replace view public.sites_public with (security_invoker = on) as
select s.id, s.slug, s.name_en, s.name_ar, s.kind,
       case when s.kind = 'other' then round(extensions.st_y(s.center)::numeric, 2)::float8 else extensions.st_y(s.center) end as lat,
       case when s.kind = 'other' then round(extensions.st_x(s.center)::numeric, 2)::float8 else extensions.st_x(s.center) end as lng,
       s.radius_m, s.rules_note
from public.sites s;
grant select on public.sites_public to anon, authenticated;

create or replace function public.site_summary(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'site', jsonb_build_object('id', s.id, 'slug', s.slug, 'name_en', s.name_en, 'name_ar', s.name_ar,
                               'kind', s.kind,
                               'lat', case when s.kind = 'other' then round(extensions.st_y(s.center)::numeric, 2)::float8 else extensions.st_y(s.center) end,
                               'lng', case when s.kind = 'other' then round(extensions.st_x(s.center)::numeric, 2)::float8 else extensions.st_x(s.center) end,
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
