begin;
select set_config('t.member',     '<MEMBER_UUID>',     true),
       set_config('t.researcher', '<RESEARCHER_UUID>', true);

-- Fixtures as postgres (RLS bypassed as table owner)
update public.profiles set consent_at = now()
  where id in (current_setting('t.member')::uuid, current_setting('t.researcher')::uuid);
update public.profiles set role = 'researcher' where id = current_setting('t.researcher')::uuid;
insert into public.reports (id, user_id, kind, taxon_group, species_text, submit_lat, submit_lng,
                            gps_accuracy_m, captured_at, capture_method)
values ('00000000-0000-4000-8000-000000000001', current_setting('t.researcher')::uuid,
        'sighting', 'reptile', 'green turtle', 24.1234, 53.4567, 8, now(), 'live_camera');

-- 1. Storage-level invariants (postgres)
do $$ begin
  if exists (select 1 from public.reports where submit_lat is not null or submit_lng is not null) then
    raise exception 'FAIL: exact submit columns were kept'; end if;
  if not exists (select 1 from public.reports where id = '00000000-0000-4000-8000-000000000001'
                 and is_sensitive and blur_level = 'cell_0_2deg') then
    raise exception 'FAIL: turtle not marked sensitive'; end if;
  if exists (select 1 from public.reports r join public.report_exact e on e.report_id = r.id
             where r.is_sensitive and extensions.st_equals(r.public_geom, e.exact_geom)) then
    raise exception 'FAIL: a sensitive public point equals its exact point'; end if;
  raise notice 'PASS postgres invariants';
end $$;

-- 2. Anonymous visitor (no session)
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$ declare n int; begin
  begin perform 1 from public.report_exact limit 1;
        raise exception 'FAIL: anon can query report_exact';
  exception when insufficient_privilege then raise notice 'PASS anon blocked: report_exact'; end;
  begin perform 1 from public.reports limit 1;
        raise exception 'FAIL: anon can query reports';
  exception when insufficient_privilege then raise notice 'PASS anon blocked: reports'; end;
  begin perform 1 from public.researcher_export limit 1;
        raise exception 'FAIL: anon can query researcher_export';
  exception when insufficient_privilege then raise notice 'PASS anon blocked: researcher_export'; end;
  begin perform 1 from public.trips limit 1;
        raise exception 'FAIL: anon can query trips';
  exception when insufficient_privilege then raise notice 'PASS anon blocked: trips'; end;
  select count(*) into n from public.reports_public where id = '00000000-0000-4000-8000-000000000001';
  if n <> 1 then raise exception 'FAIL: public view lost the record'; end if;
  if exists (select 1 from public.reports_public where id = '00000000-0000-4000-8000-000000000001'
             and abs(lat - 24.1234) < 0.000001 and abs(lng - 53.4567) < 0.000001) then
    raise exception 'FAIL: anon sees the exact turtle point'; end if;
  raise notice 'PASS anon';
end $$;
reset role;

-- 3. Member (anonymous auth user, role authenticated)
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', current_setting('t.member'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
do $$ declare n int; rid uuid; tid uuid; res text; begin
  insert into public.reports (kind, litter_type, item_count, submit_lat, submit_lng, gps_accuracy_m,
                              captured_at, capture_method)
  values ('litter', 'plastic', 3, 24.2001, 53.5001, 12, now(), 'live_camera') returning id into rid;
  select count(*) into n from public.report_exact where report_id = rid;
  if n <> 1 then raise exception 'FAIL: member cannot see own exact point'; end if;
  select count(*) into n from public.report_exact where report_id = '00000000-0000-4000-8000-000000000001';
  if n <> 0 then raise exception 'FAIL: member sees another user''s exact point'; end if;
  select count(*) into n from public.researcher_export where id = '00000000-0000-4000-8000-000000000001';
  if n <> 0 then raise exception 'FAIL: member exports another user''s exact point'; end if;
  begin insert into public.report_exact (report_id, exact_geom)
        values (rid, extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326));
        raise exception 'FAIL: member wrote report_exact';
  exception when insufficient_privilege then null; end;
  begin update public.profiles set role = 'researcher' where id = auth.uid();
        raise exception 'FAIL: member changed own role';
  exception when insufficient_privilege then null; end;
  begin insert into public.points_ledger (user_id, action, delta, source_table, source_id)
        values (auth.uid(), 'cleanup', 999, 'reports', rid);
        raise exception 'FAIL: member wrote points';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.points_ledger where source_id = rid and delta = 0;
  if n <> 1 then raise exception 'FAIL: report did not write its ledger row'; end if;
  -- trip rules: same-transaction check-out is 0 minutes, so it must be needs_check, never pass
  insert into public.trips (group_size, checkin_lat, checkin_lng, checkin_accuracy_m, checkin_device_at,
                            checkin_photo, checkin_hash)
  values (2, 24.3, 53.6, 10, now(), current_setting('t.member') || '/trip/a.jpg', repeat('a', 64))
  returning id into tid;
  update public.trips set checkout_lat = 24.3, checkout_lng = 53.6, checkout_accuracy_m = 10,
         checkout_device_at = now(), checkout_photo = current_setting('t.member') || '/trip/b.jpg',
         checkout_hash = repeat('b', 64)
  where id = tid;
  select result::text into res from public.trips where id = tid;
  if res <> 'needs_check' then raise exception 'FAIL: short trip gave %', res; end if;
  begin update public.trips set result = 'pass' where id = tid;
        raise exception 'FAIL: member set own trip result';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS member';
end $$;
reset role;

-- 4. Researcher (email account, not anonymous)
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', current_setting('t.researcher'), 'role', 'authenticated', 'is_anonymous', false)::text, true);
do $$ declare n int; begin
  select count(*) into n from public.researcher_export
   where id = '00000000-0000-4000-8000-000000000001' and abs(lat - 24.1234) < 0.000001;
  if n <> 1 then raise exception 'FAIL: researcher cannot see the exact turtle point'; end if;
  select count(*) into n from public.researcher_export where kind = 'litter' and abs(lat - 24.2001) < 0.000001;
  if n < 1 then raise exception 'FAIL: researcher cannot see the member''s exact point'; end if;
  select count(*) into n from public.trips;
  if n <> 0 then raise exception 'FAIL: researcher reads trips directly'; end if;
  raise notice 'PASS researcher';
end $$;
reset role;

-- 5. An anonymous JWT never gets researcher access, even if the role column says researcher
update public.profiles set role = 'researcher' where id = current_setting('t.member')::uuid;
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', current_setting('t.member'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
do $$ declare n int; begin
  select count(*) into n from public.report_exact where report_id = '00000000-0000-4000-8000-000000000001';
  if n <> 0 then raise exception 'FAIL: anonymous session with researcher role sees exact points'; end if;
  raise notice 'PASS anonymous researcher guard';
end $$;
reset role;

rollback;
