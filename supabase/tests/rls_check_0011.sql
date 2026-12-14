-- RLS and RPC verification for 0011_platform_loops.sql.
-- Paste into the Supabase SQL editor and run. Rolls back cleanly at the end.
begin;

create temp table rls_0011_result (who text, check_name text, passed boolean, detail text);
grant all on rls_0011_result to anon, authenticated;

insert into auth.users (id, aud, role, email, raw_user_meta_data, is_anonymous)
values
  ('00000000-0000-0000-0000-0000000000c1', 'authenticated', 'authenticated', null, '{"display_name":"Camper One"}', true),
  ('00000000-0000-0000-0000-0000000000c2', 'authenticated', 'authenticated', null, '{"display_name":"Camper Two"}', true),
  ('00000000-0000-0000-0000-0000000000e1', 'authenticated', 'authenticated', 'res-0011@example.invalid', '{"display_name":"Dr. Nadia"}', false);

update public.profiles set consent_at = now()
where id in ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000e1');
update public.profiles set role = 'researcher' where id = '00000000-0000-0000-0000-0000000000e1';

-- Fixture litter + sighting owned by Camper One
insert into public.reports (id, user_id, kind, litter_type, item_count, submit_lat, submit_lng, gps_accuracy_m, captured_at, capture_method)
values
  ('00000000-0000-4000-8000-000000001001', '00000000-0000-0000-0000-0000000000c1', 'litter', 'plastic', 4, 24.122, 53.442, 8, now(), 'live_camera'),
  ('00000000-0000-4000-8000-000000001002', '00000000-0000-0000-0000-0000000000c1', 'litter', 'glass',   2, 24.123, 53.443, 8, now(), 'live_camera');

-- 1. Anon cannot read access_log or call RPCs
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  begin
    perform 1 from public.access_log limit 1;
    insert into rls_0011_result values ('anon', 'blocked from access_log', false, 'was able to select');
  exception when insufficient_privilege then
    insert into rls_0011_result values ('anon', 'blocked from access_log', true, 'insufficient_privilege');
  end;
  begin
    perform public.confirm_report('00000000-0000-4000-8000-000000001001');
    insert into rls_0011_result values ('anon', 'blocked from confirm_report', false, 'was able to execute');
  exception when insufficient_privilege then
    insert into rls_0011_result values ('anon', 'blocked from confirm_report', true, 'insufficient_privilege');
  end;
end $$;
reset role;

-- 2. Camper One cannot confirm own report; cleaning own report gives 0 pts
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated","is_anonymous":true}';
do $$ declare res jsonb; begin
  begin
    perform public.confirm_report('00000000-0000-4000-8000-000000001001');
    insert into rls_0011_result values ('camper1', 'self-confirm blocked', false, 'self-confirm succeeded');
  exception when others then
    insert into rls_0011_result values ('camper1', 'self-confirm blocked', true, sqlerrm);
  end;

  res := public.close_litter_report('00000000-0000-4000-8000-000000001002',
    '00000000-0000-0000-0000-0000000000c1/report/clean.jpg', repeat('c', 64), 24.123, 53.443);
  insert into rls_0011_result values ('camper1', 'self-clean awards 0 pts', (res->>'points_earned')::int = 0, res::text);

  begin
    perform public.review_report('00000000-0000-4000-8000-000000001001', 'agree', null, null);
    insert into rls_0011_result values ('camper1', 'blocked from review_report', false, 'non-researcher reviewed');
  exception when others then
    insert into rls_0011_result values ('camper1', 'blocked from review_report', true, sqlerrm);
  end;
end $$;
reset role;

-- 3. Camper Two confirms Camper One's report (+5 to Camper One) & tests events (+10)
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated","is_anonymous":true}';
do $$ declare res jsonb; ev jsonb; chk jsonb; pts int; begin
  res := public.confirm_report('00000000-0000-4000-8000-000000001001');
  insert into rls_0011_result values ('camper2', 'peer confirm succeeds', (res->>'ok')::boolean, res::text);

  ev := public.create_event('Test Beach Clean', now() + interval '2 days', null, 'Mirfa', 'Bring gloves', null, 'Camper Two', 'cleanup');
  chk := public.checkin_event((ev->>'id')::uuid);
  insert into rls_0011_result values ('camper2', 'event checkin awards +10', (chk->>'points_earned')::int = 10, chk::text);
end $$;
reset role;

do $$ declare pts_check int; begin
  select delta into strict pts_check from public.points_ledger
  where source_id = '00000000-0000-4000-8000-000000001001' and action = 'report_confirmed';
  insert into rls_0011_result values ('ledger', 'reporter credited +5 on confirm', pts_check = 5, 'delta=' || pts_check);
end $$;

-- 4. Researcher reviews report and logs export
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated","is_anonymous":false}';
do $$ declare res jsonb; lg jsonb; begin
  res := public.review_report('00000000-0000-4000-8000-000000001001', 'agree', 'Plastic bottles', 'DH-TEST-01');
  insert into rls_0011_result values ('researcher', 'review upgrades quality & organism_id',
    res->>'quality' = 'reviewed' and res->>'organism_id' = 'DH-TEST-01', res::text);
  lg := public.log_research_export(5, '{"group":"all"}'::jsonb);
  insert into rls_0011_result values ('researcher', 'export logged', (lg->>'logged')::boolean, lg::text);
end $$;
reset role;

do $$ declare failed_count int; failed_list text; begin
  select count(*), string_agg(who || ': ' || check_name || ' (' || detail || ')', '; ')
    into failed_count, failed_list
  from rls_0011_result where not passed;
  if failed_count > 0 then
    raise exception 'RLS/RPC CHECK FAILED (%): %', failed_count, failed_list;
  end if;
end $$;

select who, check_name, passed, detail from rls_0011_result;
rollback;
