CREATE OR REPLACE FUNCTION public.dawaa_reconcile_attendance_system_review_backlog_v1(p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_cycle record;
  v_q record;
  v_result jsonb;
  v_action text;
  v_selected integer:=0;
  v_processed integer:=0;
  v_waiting integer:=0;
  v_errors integer:=0;
begin
  select * into v_cycle from public.dawaa_pay_cycle_bounds_v1(null);

  for v_q in
    select a.id,a.staff_id,a.attendance_date,p.preview
    from public.attendance_daily_summary a
    join public.staff s on s.id=a.staff_id
    cross join lateral (
      select public.dawaa_build_attendance_day_resolution_current_v1(a.staff_id,a.attendance_date) as preview
    ) p
    where a.attendance_date between v_cycle.cycle_start and v_cycle.cycle_end
      and a.status='pending_review'
      and not exists (
        select 1 from public.attendance_inline_review_holds_v1 h
        where h.staff_id=a.staff_id and h.attendance_date=a.attendance_date
      )
      and public.dawaa_attendance_staff_branch_v1(s.id) in ('فرع الشامي','فرع شكري','المخزن')
      and coalesce((p.preview->>'finalizable')::boolean,false)=true
      and coalesce((p.preview->>'system_resolvable')::boolean,false)=true
    order by a.attendance_date,a.updated_at nulls first,a.id
    limit greatest(1,least(coalesce(p_limit,10),50))
    for update of a skip locked
  loop
    v_selected:=v_selected+1;
    begin
      v_result:=public.dawaa_reconcile_attendance_dirty_day_current_v1(v_q.staff_id,v_q.attendance_date);
      v_action:=coalesce(v_result->>'action','unknown');
      if v_action='waiting_not_finalizable' then
        v_waiting:=v_waiting+1;
      else
        v_processed:=v_processed+1;
      end if;
    exception when others then
      v_errors:=v_errors+1;
    end;
  end loop;

  return jsonb_build_object(
    'schema','attendance_system_review_backlog_v1',
    'month_cycle',v_cycle.month_cycle,
    'selected',v_selected,
    'processed',v_processed,
    'waiting',v_waiting,
    'errors',v_errors,
    'limit',p_limit,
    'generated_at',now()
  );
end;
$function$;

create or replace function public.get_dr_wael_weekly_decisions_v1()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog
as $function$
declare
  v_end date := date_trunc('week', timezone('Africa/Cairo', now()) + interval '1 day')::date - 1;
  v_start date := v_end - 7;
begin
  perform public.dr_wael_fingerprints_actor_v1();
  return (
    with decisions as (
      select distinct on (a.staff_id,a.attendance_date)
        a.staff_id, s.name, a.attendance_date,
        case when a.action='manager_approved' then 'manager' else 'system' end as decided_by,
        a.created_at, d.status
      from public.attendance_resolution_audit a
      join public.staff s on s.id=a.staff_id
      join public.attendance_daily_summary d on d.staff_id=a.staff_id and d.attendance_date=a.attendance_date
      where a.created_at >= (v_start::timestamp at time zone 'Africa/Cairo')
        and a.created_at < (v_end::timestamp at time zone 'Africa/Cairo')
        and a.action in ('manager_approved','system_resolved','system_resolved_v3')
        and d.branch in ('فرع الشامي','فرع شكري','المخزن')
      order by a.staff_id,a.attendance_date,a.created_at desc,a.id desc
    )
    select jsonb_build_object(
      'start',v_start,'end',v_end-1,
      'system',count(*) filter(where decided_by='system'),
      'manager',count(*) filter(where decided_by='manager'),
      'recent',coalesce((select jsonb_agg(to_jsonb(recent) order by recent.created_at desc)
        from (select * from decisions order by created_at desc,staff_id,attendance_date limit 20) recent),'[]'::jsonb)
    )
    from decisions
  );
end;
$function$;

revoke all on function public.get_dr_wael_weekly_decisions_v1() from public;
grant execute on function public.get_dr_wael_weekly_decisions_v1() to anon,authenticated;
