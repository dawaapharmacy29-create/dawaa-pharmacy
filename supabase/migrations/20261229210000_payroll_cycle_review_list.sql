-- The latest saved payroll version of every employee in a cycle, for the reviewer's one-page approval list.
-- Read-only: each approval still goes through review_payroll_staged_snapshot_v2 and its checks.
create or replace function public.payroll_cycle_review_list_v1(p_month_cycle text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_actor uuid := public.dawaa_current_staff_account_id_strict();
begin
  if coalesce(trim(p_month_cycle),'') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_payroll_cycle' using errcode='22023';
  end if;
  if v_actor is null or not coalesce(public.dawaa_current_actor_can(array['manage_payroll']),false) then
    raise exception 'not_authorized_for_payroll_review_list' using errcode='42501';
  end if;
  return (
    with latest as (
      select distinct on (g.staff_id) g.id,g.staff_id,g.staff_name,g.branch,g.finalization_ready,g.created_at,g.created_by,
        (g.payload->'financial_composition'->>'display_net_salary')::numeric as net
      from public.payroll_final_snapshot_staging g
      where g.month_cycle=p_month_cycle
      order by g.staff_id,g.created_at desc,g.id desc
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'snapshot_id',l.id,'staff_id',l.staff_id,'staff_name',trim(l.staff_name),'branch',l.branch,
      'net',l.net,'ready',coalesce(l.finalization_ready,false),'saved_at',l.created_at,
      'saved_by_me',l.created_by is not null and l.created_by=v_actor,
      'decision',r.decision,'reviewer_name',r.reviewer_name,'reviewed_at',r.created_at,
      'finalized',exists(select 1 from public.payroll_finalized_snapshots_v2 f
                         where f.staff_id=l.staff_id and f.month_cycle=p_month_cycle)
    ) order by l.branch,trim(l.staff_name)),'[]'::jsonb)
    from latest l
    left join lateral (
      select v.decision,v.reviewer_name,v.created_at from public.payroll_snapshot_reviews v
      where v.snapshot_id=l.id order by v.created_at desc,v.id desc limit 1
    ) r on true
    where public.dawaa_can_manage_payroll_staff_id_v1(l.staff_id)
  );
end;
$function$;
revoke all on function public.payroll_cycle_review_list_v1(text) from public;
grant execute on function public.payroll_cycle_review_list_v1(text) to anon, authenticated, service_role;
