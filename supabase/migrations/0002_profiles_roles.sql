create table public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  display_name    text not null default 'Visitor' check (char_length(display_name) between 1 and 30),
  role            public.app_role not null default 'member',
  lang            text not null default 'en' check (lang in ('en','ar')),
  consent_version text,
  consent_at      timestamptz,
  banned          boolean not null default false,
  created_at      timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- One profile per auth user, including anonymous ones. Name comes from signInAnonymously({options:{data:{display_name}}}).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), 'Visitor'), 30));
  return new;
end $$;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

-- Role checks read the table live (revocation works at once), never a client-kept JWT claim.
create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and not p.banned
$$;

create or replace function public.is_researcher() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.role in ('researcher','moderator','admin')
                   from public.profiles p where p.id = auth.uid() and not p.banned), false)
     and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
$$;

create or replace function public.can_contribute() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p
                 where p.id = auth.uid() and not p.banned and p.consent_at is not null)
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.my_role(), public.is_researcher(), public.can_contribute() from public;
grant  execute on function public.my_role(), public.is_researcher(), public.can_contribute() to anon, authenticated;
