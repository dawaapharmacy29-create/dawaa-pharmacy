-- Payroll gate: a flexible employee's day is not a V2/V3 mismatch.
--
-- The finalization gate compares each day built with V2 (schedule rules) and V3.
-- A flexible employee (staff_monthly_hour_rules.flexible_daily_hours) is built by V3 with
-- actual hours only, so V2 and V3 always disagree on his status: late / on_time against
-- flexible_present. أحمد أبو نور (delivery, flexible from 17/12) showed 22 such days and
-- his December payroll could never be finalized.
--
-- Now a day V3 builds as flexible attendance is left out of effective_status_changes and
-- candidate_changes; it is reported in flexible_days instead. Every other employee's
-- check is unchanged.

create or replace function public.dawaa_payroll_policy_validation_for_staff_v1(p_staff_id uuid, p_cycle_start date, p_cycle_end date)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_checked integer:=0;
  v_effective_changes integer:=0;
  v_candidate_changes integer:=0;
  v_enforce_days integer:=0;
  v_unresolved integer:=0;
  v_flexible_days integer:=0;
  v_v3_materialized integer:=0;
  v_v3_pending integer:=0;
begin
  if p_staff_id is null or p_cycle_start is null or p_cycle_end is null or p_cycle_end<p_cycle_start then
    raise exception 'invalid_payroll_policy_validation_input' using errcode='22023';
  end if;

  with eligible as (
    select a.staff_id,a.attendance_date
    from public.attendance_daily_summary a
    where a.staff_id=p_staff_id
      and a.attendance_date between p_cycle_start and p_cycle_end
  ), compared as (
    select e.*,
      public.dawaa_build_attendance_day_resolution_v2(e.staff_id,e.attendance_date) v2,
      public.dawaa_build_attendance_day_resolution_v3(e.staff_id,e.attendance_date) v3
    from eligible e
  ), flagged as (
    select c.*,coalesce((c.v3->>'flexible_attendance')::boolean,false) as flexible_day
    from compared c
  )
  select
    count(*)::integer,
    count(*) filter(where not flexible_day and v2->>'resolution_status' is distinct from v3->>'resolution_status')::integer,
    count(*) filter(where not flexible_day and coalesce((v3->>'policy_candidate_changed')::boolean,false))::integer,
    count(*) filter(where v3->>'policy_rollout_mode'='enforce')::integer,
    count(*) filter(where nullif(v3->>'resolved_policy_version','') is null)::integer,
    count(*) filter(where flexible_day)::integer
  into v_checked,v_effective_changes,v_candidate_changes,v_enforce_days,v_unresolved,v_flexible_days
  from flagged;

  select
    count(*) filter(where coalesce(a.resolution_version,0)>=3)::integer,
    count(*) filter(where coalesce(a.resolution_version,0)>=3 and coalesce(a.status,'')<>'approved')::integer
  into v_v3_materialized,v_v3_pending
  from public.attendance_daily_summary a
  where a.staff_id=p_staff_id
    and a.attendance_date between p_cycle_start and p_cycle_end;

  return jsonb_build_object(
    'checked_days',coalesce(v_checked,0),
    'effective_status_changes',coalesce(v_effective_changes,0),
    'candidate_changes',coalesce(v_candidate_changes,0),
    'enforce_days',coalesce(v_enforce_days,0),
    'unresolved_policy_days',coalesce(v_unresolved,0),
    'flexible_days',coalesce(v_flexible_days,0),
    'v3_materialized_days',coalesce(v_v3_materialized,0),
    'v3_pending_days',coalesce(v_v3_pending,0)
  );
end;
$function$;
