-- ---------- table and column privileges (Supabase grants ALL to anon/authenticated by default) ----------
revoke all on public.profiles, public.reports, public.report_exact, public.trips,
              public.points_ledger, public.ai_suggestions, public.researcher_export
  from anon;
revoke insert, update, delete on public.sites, public.sensitive_taxa, public.app_config, public.inat_cache
  from anon, authenticated;
revoke insert, update, delete on public.report_exact, public.points_ledger, public.ai_suggestions
  from authenticated;

revoke insert, update, delete on public.profiles from authenticated;
grant  update (display_name, lang, consent_version, consent_at) on public.profiles to authenticated;

revoke insert, update, delete on public.reports from authenticated;
grant  insert (id, site_id, trip_id, kind, litter_type, item_count, taxon_group, species_text, note,
               user_choice, user_accepted_ai, submit_lat, submit_lng, gps_accuracy_m, manual_pin,
               user_obscure, captured_at, capture_method, photo_path, photo_hash)
  on public.reports to authenticated;

revoke insert, update, delete on public.trips from authenticated;
grant  insert (id, site_id, group_size, checkin_lat, checkin_lng, checkin_accuracy_m, checkin_device_at,
               checkin_photo, checkin_hash)
  on public.trips to authenticated;
grant  update (checkout_lat, checkout_lng, checkout_accuracy_m, checkout_device_at,
               checkout_photo, checkout_hash, left_litter)
  on public.trips to authenticated;

revoke all on public.reports_public from anon, authenticated;
grant select on public.reports_public to anon, authenticated;
grant select on public.researcher_export to authenticated;

-- ---------- profiles ----------
create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------- public reference tables ----------
create policy sites_read          on public.sites          for select to anon, authenticated using (true);
create policy sensitive_taxa_read on public.sensitive_taxa for select to anon, authenticated using (true);
create policy app_config_read     on public.app_config     for select to anon, authenticated using (true);
create policy inat_cache_read     on public.inat_cache     for select to anon, authenticated using (true);

-- ---------- reports (public reads go through reports_public) ----------
create policy reports_select_own_or_researcher on public.reports
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_researcher()));
create policy reports_insert_member on public.reports
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select public.can_contribute())
    and (photo_path is null or photo_path like (select auth.uid())::text || '/%')
    and (trip_id is null or exists (select 1 from public.trips t
                                    where t.id = trip_id and t.user_id = (select auth.uid())))
  );
-- no update or delete policy at P0 (edit within 24 h is P1)

-- ---------- report_exact: the table that protects sensitive species ----------
create policy report_exact_owner_or_researcher on public.report_exact
  for select to authenticated
  using (
    (select public.is_researcher())
    or exists (select 1 from public.reports r
               where r.id = report_exact.report_id and r.user_id = (select auth.uid()))
  );
-- no insert/update/delete policy: only the security definer trigger writes it

-- ---------- trips: never public ----------
create policy trips_select_own on public.trips
  for select to authenticated using (user_id = (select auth.uid()));
create policy trips_insert_own on public.trips
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select public.can_contribute())
              and checkin_photo like (select auth.uid())::text || '/%');
create policy trips_update_own_open on public.trips
  for update to authenticated
  using (user_id = (select auth.uid()) and result = 'open')
  with check (user_id = (select auth.uid())
              and (checkout_photo is null or checkout_photo like (select auth.uid())::text || '/%'));

-- ---------- ledger and AI: read own, never write ----------
create policy points_ledger_select_own on public.points_ledger
  for select to authenticated using (user_id = (select auth.uid()));
create policy ai_suggestions_select_own on public.ai_suggestions
  for select to authenticated using (user_id = (select auth.uid()));
