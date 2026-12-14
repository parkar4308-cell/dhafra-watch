-- Demo seed for Dhafra Watch (safe to re-run, idempotent).
-- Adds two coastal/island sites, updates rules notes, seeds 6 clearly labelled Al Dhafra field records
-- (including 1 sensitive Hawksbill turtle so Exact vs Blurred works out of the box), 3 events, and 2 requests.

-- 1. Additional Al Dhafra sites + verified rules notes
insert into public.sites (slug, name_en, name_ar, kind, center, radius_m, rules_note) values
  ('marawah-coast', 'Marawah coast', 'ساحل مروح', 'beach',
     extensions.st_setsrid(extensions.st_makepoint(53.26, 24.28), 4326), 4000,
     'Marine reserve buffer: no campfires on vegetation, pack out all fishing gear. Source: EAD guidelines (reviewed Dec 2026).'),
  ('sir-bani-yas-shore', 'Sir Bani Yas shore', 'شاطئ صير بني ياس', 'island',
     extensions.st_setsrid(extensions.st_makepoint(52.60, 24.33), 4326), 4000,
     'Keep 50 m clear of shoreline nests and mangroves. No single-use plastic left behind. Source: Al Dhafra Municipality (reviewed Dec 2026).')
on conflict (slug) do update
  set rules_note = excluded.rules_note,
      name_ar    = coalesce(public.sites.name_ar, excluded.name_ar);

update public.sites
set rules_note = 'Pack out all litter and charcoal; avoid driving over sabkha crust or dune vegetation. Source: Al Dhafra Municipality (reviewed Dec 2026).'
where slug = 'mirfa-beach' and rules_note is null;

update public.sites
set rules_note = 'Designated desert camp area: use raised fire pits, pack out ash and cans. Source: Liwa Camp Guidelines (reviewed Dec 2026).'
where slug = 'tal-moreeb' and rules_note is null;

-- 2. Dedicated demo contributor user (distinct from testers so testers can Confirm & Clean Up these records)
insert into auth.users (id, aud, role, email, raw_user_meta_data, is_anonymous)
values ('00000000-0000-4000-8000-00000000d001', 'authenticated', 'authenticated', null, '{"display_name":"Field Seed"}', true)
on conflict (id) do nothing;

update public.profiles
set consent_at = coalesce(consent_at, now()),
    consent_version = coalesce(consent_version, 'p0-2026-12-15')
where id = '00000000-0000-4000-8000-00000000d001';

-- 3. Six clearly labelled Al Dhafra field records (4 litter + 2 wildlife, incl. 1 sensitive Hawksbill turtle)
do $$
declare
  v_mirfa  uuid := (select id from public.sites where slug = 'mirfa-beach');
  v_tal    uuid := (select id from public.sites where slug = 'tal-moreeb');
  v_marawah uuid := (select id from public.sites where slug = 'marawah-coast');
  v_seed   uuid := '00000000-0000-4000-8000-00000000d001';
begin
  insert into public.reports (id, user_id, site_id, kind, litter_type, item_count, user_choice, note,
                              submit_lat, submit_lng, gps_accuracy_m, captured_at, capture_method)
  values
    ('00000000-0000-4000-9000-000000000001', v_seed, v_mirfa, 'litter', 'fishing_net_or_line', 3, 'Discarded fishing net',
     '[Demo] Tangled nylon net on Mirfa north rocks', 24.1245, 53.4420, 7, now() - interval '3 hours', 'live_camera'),
    ('00000000-0000-4000-9000-000000000002', v_seed, v_mirfa, 'litter', 'plastic', 12, 'Plastic bottles near fire pit',
     '[Demo] Mixed water bottles beside shoreline camp track', 24.1190, 53.4380, 9, now() - interval '1 day', 'live_camera'),
    ('00000000-0000-4000-9000-000000000003', v_seed, v_tal, 'litter', 'cans_or_metal', 6, 'Beverage cans near dune',
     '[Demo] Crushed cans at base of Tal Moreeb ridge', 22.9920, 54.3510, 11, now() - interval '2 days', 'live_camera'),
    ('00000000-0000-4000-9000-000000000004', v_seed, v_marawah, 'litter', 'fishing_net_or_line', 2, 'Ghost net line',
     '[Demo] Rope and net fragment at low tide line', 24.2810, 53.2620, 8, now() - interval '4 hours', 'live_camera')
  on conflict (id) do nothing;

  insert into public.reports (id, user_id, site_id, kind, taxon_group, species_text, user_choice, note,
                              submit_lat, submit_lng, gps_accuracy_m, captured_at, capture_method)
  values
    ('00000000-0000-4000-9000-000000000005', v_seed, v_mirfa, 'sighting', 'bird', 'Socotra cormorant', 'Socotra cormorant',
     '[Demo] Small flock resting on coastal spit', 24.1260, 53.4440, 10, now() - interval '6 hours', 'live_camera'),
    ('00000000-0000-4000-9000-000000000006', v_seed, v_marawah, 'sighting', 'reptile', 'Hawksbill turtle', 'Hawksbill turtle',
     '[Demo] Sensitive sighting: exact point blurred to 0.2 deg cell for public', 24.2832, 53.2584, 6, now() - interval '12 hours', 'live_camera')
  on conflict (id) do nothing;

  -- Mark one demo sighting confirmed so the feed immediately shows status variety
  update public.reports set status = 'confirmed'
  where id = '00000000-0000-4000-9000-000000000005' and status = 'new';

  -- 4. Upcoming Al Dhafra events
  insert into public.events (id, site_id, title, description, starts_at, location_text, luma_url, source_url, organiser_name, category, status)
  values
    ('00000000-0000-4000-9100-000000000001', v_mirfa, 'Mirfa Beach Sunrise Clean-up',
     'Community shoreline sweep focusing on ghost nets and plastic bottles before weekend tides.',
     now() + interval '5 days', 'Mirfa beach north car park', 'https://lu.ma/', 'https://lu.ma/dhafra-mirfa-cleanup-demo',
     'Al Dhafra Volunteers', 'cleanup', 'approved'),
    ('00000000-0000-4000-9100-000000000002', v_tal, 'Liwa Camp Leave-No-Trace Walk',
     'Evening desert pitch check and charcoal pit clean-up around Tal Moreeb.',
     now() + interval '9 days', 'Tal Moreeb East Camp', null, 'https://dhafra.local/events/liwa-lnt-demo',
     'Desert Camp Crew', 'camping', 'unverified'),
    ('00000000-0000-4000-9100-000000000003', v_marawah, 'Marawah Shorebird & Debris Count',
     'Citizen-science coastal transect logging Socotra cormorants and shoreline debris.',
     now() + interval '12 days', 'Marawah public landing', 'https://lu.ma/', 'https://lu.ma/dhafra-marawah-survey-demo',
     'Al Dhafra Marine Watch', 'wildlife', 'approved')
  on conflict (id) do nothing;

  -- 5. Active researcher observation requests (area-level only)
  insert into public.observation_requests (id, site_id, taxon_group, title, instructions, target_until, active)
  values
    ('00000000-0000-4000-9200-000000000001', v_mirfa, 'bird', 'Coastal bird flock photos at Mirfa',
     'Photograph resting shorebirds from at least 30 m away. Never approach nesting areas.',
     (current_date + 30), true),
    ('00000000-0000-4000-9200-000000000002', v_marawah, 'marine', 'Report floating fishing nets near Marawah',
     'Log ghost nets or marine debris on the public shoreline so clean-up teams can prioritise.',
     (current_date + 30), true)
  on conflict (id) do nothing;
end $$;
