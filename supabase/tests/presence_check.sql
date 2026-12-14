-- Presence rule test (0014). Paste into the Supabase SQL editor and run.
-- It ends with a deliberate exception, so everything (including the test user) is rolled back.
-- Expected, first run Dec 14, 2026: far record refused, on-site record saved, far check-in refused.
do $$
declare v_site uuid; v_lat double precision; v_lng double precision; res text := '';
begin
  insert into auth.users (id, aud, role, raw_user_meta_data, is_anonymous)
  values ('00000000-0000-0000-0000-0000000000cc','authenticated','authenticated','{"display_name":"Presence test"}', true);
  update public.profiles set consent_at = now() where id = '00000000-0000-0000-0000-0000000000cc';
  select id, extensions.st_y(center), extensions.st_x(center) into v_site, v_lat, v_lng from public.sites where slug = 'mirfa-beach';
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000cc","role":"authenticated","is_anonymous":true}', true);
  execute 'set local role authenticated';
  begin
    insert into public.reports (kind, litter_type, site_id, submit_lat, submit_lng, gps_accuracy_m, captured_at, capture_method)
    values ('litter','plastic', v_site, 25.20, 55.27, 8, now(), 'live_camera');
    res := res || ' | far record: SAVED (bad)';
  exception when others then res := res || ' | far record: refused (' || sqlerrm || ')';
  end;
  begin
    insert into public.reports (kind, litter_type, site_id, submit_lat, submit_lng, gps_accuracy_m, captured_at, capture_method)
    values ('litter','plastic', v_site, v_lat + 0.002, v_lng, 8, now(), 'live_camera');
    res := res || ' | on-site record: saved (good)';
  exception when others then res := res || ' | on-site record: REFUSED (' || sqlerrm || ')';
  end;
  begin
    insert into public.trips (site_id, group_size, checkin_lat, checkin_lng, checkin_accuracy_m, checkin_device_at, checkin_photo, checkin_hash)
    values (v_site, 2, 25.20, 55.27, 8, now(), '00000000-0000-0000-0000-0000000000cc/trip/x.jpg', repeat('a', 64));
    res := res || ' | far check-in: SAVED (bad)';
  exception when others then res := res || ' | far check-in: refused (' || sqlerrm || ')';
  end;
  execute 'reset role';
  raise exception 'TEST RESULTS (all rolled back):%', res;
end $$;
