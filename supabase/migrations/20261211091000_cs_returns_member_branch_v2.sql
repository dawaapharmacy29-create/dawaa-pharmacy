-- المرتجعات: كل واحدة في الفريق بتشوف فرعها بس (هبه الشامي، هاجر شكري) عشان ماتتابعوش نفس السطر.
-- المسئولة والإدارة يختاروا الفرع أو الفرعين زي ما هو.
create or replace function public.dawaa_cs_returns_v2(p_from date, p_to date, p_branch text default null)
returns jsonb
language plpgsql
stable security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  b record;
  v_branch text;
begin
  select * into b from public.dawaa_cs_morning_branch_v1(a.id, p_branch, (now() at time zone 'Africa/Cairo')::date);
  v_branch := case when b.can_pick then nullif(p_branch, '') else b.branch end;
  return jsonb_build_object(
    'branch', v_branch,
    'can_pick', b.can_pick,
    'rows', public.dawaa_cs_returns_v1(p_from, p_to, v_branch)
  );
end;
$$;

revoke all on function public.dawaa_cs_returns_v2(date, date, text) from public;
grant execute on function public.dawaa_cs_returns_v2(date, date, text) to anon, authenticated;
