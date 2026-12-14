-- Run in the Supabase SQL editor. Read-only in effect: everything rolls back (the block ends in a raise).
-- Checks 0017: exact site centres hidden from the API, views still work, points refuse far-away callers.
do $$
declare
  res text := '';
  n int;
  v_uid uuid;
  v_rep uuid;
  ok boolean;
begin
  -- 1. Anonymous visitor: can list sites and the blurred view, cannot read exact centres.
  execute 'set local role anon';
  select count(*) into n from public.sites_public;            res := res || 'anon sites_public rows=' || n;
  select count(*) into n from (select id, slug from public.sites) s; res := res || ' | anon sites (no centre) rows=' || n;
  begin
    perform center from public.sites limit 1;
    res := res || ' | FAIL anon read exact centre';
  exception when insufficient_privilege then
    res := res || ' | anon exact centre BLOCKED';
  end;
  execute 'reset role';

  -- 2. A signed-in contributor far from a report cannot confirm it.
  select p.id into v_uid from public.profiles p where p.consent_at is not null order by p.created_at limit 1;
  select r.id into v_rep from public.reports r where r.user_id <> v_uid and r.status in ('new','confirmed') limit 1;
  if v_uid is not null and v_rep is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      perform public.confirm_report(v_rep, 25.20, 55.27, 10);   -- Dubai
      res := res || ' | FAIL far confirm accepted';
    exception when others then
      res := res || ' | far confirm REFUSED (' || left(sqlerrm, 40) || ')';
    end;
    begin
      perform public.checkin_event(gen_random_uuid(), 25.20, 55.27, 10);
      res := res || ' | FAIL unknown event';
    exception when others then
      res := res || ' | bad event REFUSED';
    end;
    execute 'reset role';
  else
    res := res || ' | confirm test skipped (needs a second user''s report)';
  end if;

  raise exception 'INTEGRITY CHECK (rolled back): %', res;
end $$;
