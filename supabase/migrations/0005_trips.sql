create table public.trips (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  site_id             uuid references public.sites(id),
  group_size          int  not null check (group_size between 1 and 50),
  checkin_lat         double precision not null check (checkin_lat between -90 and 90),
  checkin_lng         double precision not null check (checkin_lng between -180 and 180),
  checkin_accuracy_m  real,
  checkin_device_at   timestamptz not null,
  checkin_at          timestamptz not null default now(),          -- server clock
  checkin_photo       text not null,
  checkin_hash        text not null check (checkin_hash ~ '^[0-9a-f]{64}$'),
  checkout_lat        double precision check (checkout_lat between -90 and 90),
  checkout_lng        double precision check (checkout_lng between -180 and 180),
  checkout_accuracy_m real,
  checkout_device_at  timestamptz,
  checkout_at         timestamptz,                                  -- server clock, set by trigger
  checkout_photo      text,
  checkout_hash       text check (checkout_hash ~ '^[0-9a-f]{64}$'),
  left_litter         boolean not null default false,
  result              public.trip_result not null default 'open',
  result_reasons      text[] not null default '{}',
  reviewed_by         uuid references public.profiles(id)
);
alter table public.trips enable row level security;
create unique index trips_one_open_per_user on public.trips (user_id) where result = 'open';
create index trips_site_ix on public.trips (site_id, checkout_at desc);

create or replace function public.trips_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.user_id        := coalesce(auth.uid(), new.user_id);
  if new.user_id is null then raise exception 'Sign in first'; end if;
  new.checkin_at     := now();
  new.result         := 'open';
  new.result_reasons := '{}';
  new.checkout_lat := null; new.checkout_lng := null; new.checkout_accuracy_m := null;
  new.checkout_device_at := null; new.checkout_at := null; new.checkout_photo := null; new.checkout_hash := null;
  new.reviewed_by := null;
  return new;
end $$;
create trigger trips_bi before insert on public.trips
  for each row execute function public.trips_before_insert();

-- No-trace rules (UC-29, AGY swap 1). Deterministic; the model is never asked.
create or replace function public.trips_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  cfg     jsonb;
  d_m     double precision;
  mins    double precision;
  reasons text[] := '{}';
begin
  if auth.uid() is null then          -- table editor / service role: moderator override, no recompute
    return new;
  end if;
  if old.result <> 'open' then raise exception 'This trip is already closed'; end if;
  if new.checkout_photo is null or new.checkout_hash is null
     or new.checkout_lat is null or new.checkout_lng is null then
    raise exception 'Check-out needs a live after photo and a location';
  end if;
  select value into cfg from public.app_config where key = 'notrace';
  new.checkout_at := now();
  d_m := extensions.st_distance(
           extensions.st_setsrid(extensions.st_makepoint(old.checkin_lng,  old.checkin_lat),  4326)::extensions.geography,
           extensions.st_setsrid(extensions.st_makepoint(new.checkout_lng, new.checkout_lat), 4326)::extensions.geography);
  mins := extract(epoch from (new.checkout_at - old.checkin_at)) / 60;

  if d_m > (cfg->>'max_distance_m')::numeric then
    reasons := reasons || format('Check-out was %s m from the check-in spot', round(d_m::numeric));
  end if;
  if mins < (cfg->>'min_minutes')::numeric then
    reasons := reasons || format('Trip was shorter than %s minutes', cfg->>'min_minutes');
  end if;
  if mins > (cfg->>'max_days')::numeric * 1440 then
    reasons := reasons || 'Trip was longer than the allowed days';
  end if;
  if coalesce(old.checkin_accuracy_m, 9999) > (cfg->>'max_accuracy_m')::numeric
     or coalesce(new.checkout_accuracy_m, 9999) > (cfg->>'max_accuracy_m')::numeric then
    reasons := reasons || 'GPS was not accurate enough';
  end if;
  if new.checkout_hash = old.checkin_hash then
    reasons := reasons || 'Before and after photos are the same picture';
  end if;

  if new.left_litter then
    new.result := 'fail';
    reasons := array['You said litter was left at the pitch'] || reasons;
  elsif cardinality(reasons) = 0 then
    new.result := 'pass';
  else
    new.result := 'needs_check';
  end if;
  new.result_reasons := reasons;
  return new;
end $$;
create trigger trips_bu before update on public.trips
  for each row execute function public.trips_before_update();

-- Points: only the no-trace action earns (Host: trips themselves earn nothing). Upsert so a moderator change is reflected.
create or replace function public.ledger_on_trip() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pts int;
begin
  if new.result in ('pass','fail','needs_check') and new.result is distinct from old.result then
    select (value->>'trip_pass')::int into pts from public.app_config where key = 'points';
    insert into public.points_ledger (user_id, action, delta, source_table, source_id, note)
    values (new.user_id, 'trip_checkout', case when new.result = 'pass' then pts else 0 end, 'trips', new.id,
            case new.result when 'pass' then 'No-trace check-out passed'
                            when 'fail' then 'Litter left at the pitch'
                            else 'Waiting for a person to check the photos' end)
    on conflict on constraint points_ledger_once
    do update set delta = excluded.delta, note = excluded.note;
  end if;
  return null;
end $$;
create trigger trips_au_ledger after update on public.trips
  for each row execute function public.ledger_on_trip();

revoke execute on function public.trips_before_insert(), public.trips_before_update(), public.ledger_on_trip()
  from public, anon, authenticated;
