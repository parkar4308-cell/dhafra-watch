-- 0019_leaderboard.sql (tester feedback, Dec 15, 2026: "add a leaderboard to compete with other people")
-- Weekly top 10 by points. Nicknames only: no IDs, no locations. People can opt out.
-- Points already need presence checks and daily caps (0017, 0018), so the board cannot be farmed from home.

alter table public.profiles add column if not exists leaderboard_opt_out boolean not null default false;
grant update (leaderboard_opt_out) on public.profiles to authenticated;

-- Week runs Monday 00:00 to Sunday 23:59 UAE time.
create or replace function public.leaderboard_week()
returns table (rank int, display_name text, points int, actions int, is_me boolean)
language sql stable security definer set search_path = '' as $$
  with wk as (
    select (date_trunc('week', now() at time zone 'Asia/Dubai')) at time zone 'Asia/Dubai' as starts
  ),
  totals as (
    select l.user_id, sum(l.delta)::int as points, count(*) filter (where l.delta > 0)::int as actions
    from public.points_ledger l, wk
    where l.created_at >= wk.starts
    group by l.user_id
    having sum(l.delta) > 0
  ),
  ranked as (
    select t.user_id, p.display_name, t.points, t.actions,
           dense_rank() over (order by t.points desc)::int as rank
    from totals t
    join public.profiles p on p.id = t.user_id
    where not p.banned and not p.leaderboard_opt_out and p.consent_at is not null
  )
  select r.rank, r.display_name, r.points, r.actions, (r.user_id = auth.uid()) as is_me
  from ranked r
  where r.rank <= 10 or r.user_id = auth.uid()
  order by r.rank, r.display_name
$$;
revoke execute on function public.leaderboard_week() from public;
grant  execute on function public.leaderboard_week() to anon, authenticated;
