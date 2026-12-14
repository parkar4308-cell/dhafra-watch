-- RLS smoke test. Paste into the Supabase SQL editor and run. It adds two fixed test users,
-- checks what a visitor, another member and a researcher can read, then deletes the test users.
-- First run Dec 14, 2026: all 8 checks as expected (visitor 0 exact, other member 0/0/0, researcher sees exact).
-- Edit the 24.1215 latitude to a record that exists in your project.
begin;
create temp table rls_result (who text, check_name text, n int);
grant all on rls_result to anon, authenticated;
insert into auth.users (id, aud, role, email, raw_user_meta_data, is_anonymous)
values ('00000000-0000-0000-0000-0000000000aa','authenticated','authenticated','rls-test@example.invalid','{"display_name":"RLS researcher"}', false);
update public.profiles set role='researcher', consent_at=now() where id='00000000-0000-0000-0000-0000000000aa';

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
insert into rls_result select 'visitor','public reports view', count(*) from public.reports_public;
insert into rls_result select 'visitor','public view lat equals exact (should be 0)', count(*) from public.reports_public p where round(p.lat::numeric,4)=24.1215;
reset role;

insert into auth.users (id, aud, role, raw_user_meta_data, is_anonymous)
values ('00000000-0000-0000-0000-0000000000bb','authenticated','authenticated','{"display_name":"Other member"}', true);
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000bb","role":"authenticated","is_anonymous":true}';
insert into rls_result select 'other member','report_exact rows (should be 0)', count(*) from public.report_exact;
insert into rls_result select 'other member','researcher_export rows (should be 0)', count(*) from public.researcher_export;
insert into rls_result select 'other member','trips rows (should be 0)', count(*) from public.trips;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000aa","role":"authenticated","is_anonymous":false}';
insert into rls_result select 'researcher','report_exact rows', count(*) from public.report_exact;
insert into rls_result select 'researcher','researcher_export rows', count(*) from public.researcher_export;
insert into rls_result select 'researcher','export exact lat = 24.1215', count(*) from public.researcher_export where round(lat::numeric,4)=24.1215;
reset role;

delete from auth.users where id in ('00000000-0000-0000-0000-0000000000aa','00000000-0000-0000-0000-0000000000bb');
commit;
select * from rls_result order by who, check_name;
