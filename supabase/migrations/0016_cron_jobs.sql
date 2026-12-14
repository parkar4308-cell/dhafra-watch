-- 0016_cron_jobs.sql (renumbered from a duplicate 0013 on Dec 14, 2026)
-- Enables pg_cron + pg_net, seeds idempotent Vault entries (no hardcoded secrets),
-- adds service-role cron helpers, and schedules daily Event Scout + trip expiry jobs.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'project_url') then
    perform vault.create_secret(
      'https://vazlhipnolbkbuaykqzi.supabase.co',
      'project_url',
      'Supabase project URL for pg_cron HTTP triggers'
    );
  end if;

  if not exists (select 1 from vault.secrets where name = 'publishable_key') then
    perform vault.create_secret(
      'sb_publishable_082Y8GEj-ihrA7L3yFUaBg_GVU4pWyr',
      'publishable_key',
      'Public Supabase publishable key for pg_net headers'
    );
  end if;

  if not exists (select 1 from vault.secrets where name = 'scout_cron_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'scout_cron_secret',
      'Shared CSPRNG secret verified by event-scout scan mode'
    );
  end if;
end $$;

create or replace function public.verify_cron_secret(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    length(p_secret) >= 16
    and p_secret = (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'scout_cron_secret'
      limit 1
    ),
    false
  );
$$;

revoke all on function public.verify_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_cron_secret(text) to service_role;

create or replace function public.expire_stale_trips()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max_days integer;
  v_updated integer;
begin
  select coalesce((value->>'max_days')::integer, 7)
  into v_max_days
  from public.app_config
  where key = 'notrace'
  limit 1;

  v_max_days := coalesce(v_max_days, 7);

  update public.trips
  set
    result = 'expired'::public.trip_result,
    result_reasons = array_append(coalesce(result_reasons, '{}'::text[]), 'expired_after_max_days')
  where result = 'open'::public.trip_result
    and checkin_at < now() - make_interval(days => v_max_days);

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.expire_stale_trips() from public, anon, authenticated;
grant execute on function public.expire_stale_trips() to service_role;

do $$
declare
  v_jobid bigint;
begin
  for v_jobid in
    select jobid
    from cron.job
    where jobname in ('dhafra-event-scout-daily', 'dhafra-expire-stale-trips')
  loop
    perform cron.unschedule(v_jobid);
  end loop;
end $$;

select cron.schedule(
  'dhafra-event-scout-daily',
  '0 2 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url' limit 1) || '/functions/v1/event-scout',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'publishable_key' limit 1),
      'x-scout-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'scout_cron_secret' limit 1)
    ),
    body := '{"mode":"scan"}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

select cron.schedule(
  'dhafra-expire-stale-trips',
  '0 3 * * *',
  $$select public.expire_stale_trips();$$
);
