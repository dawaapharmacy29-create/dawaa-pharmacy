-- «جاهزية البصمة للرواتب» for flexible (joker / part-time) staff.
--
-- The readiness card paired raw check_in -> check_out punches. A flexible staff member's
-- punches are never typed in/out (they sit in manual_review), so the card always showed
-- 0 hours, 0 shifts and every punch "needs review" (د احمد حافظ: 0.00 h, 17 punches),
-- although his days resolve fine as 05:00 -> 05:00 flexible days.
--
-- For flexible staff the card now reads the resolved days of the cycle instead:
--   paired_shifts          = days with a first and last punch and hours (flexible_present)
--   candidate_worked_hours = their hours
--   manual_review_punches  = raw punches on days still pending review
-- Everyone else is unchanged. The card stays informational: pay still comes from the
-- approved days through the payroll engine.

CREATE OR REPLACE FUNCTION public.get_attendance_payroll_readiness_v1(p_staff_id uuid, p_month_cycle text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_cycle text:=coalesce(nullif(trim(coalesce(p_month_cycle,'')),''),public.dawaa_current_points_cycle_label_v1());
  v_start date;
  v_end date;
  v_username text;
  v_name text;
  v_raw_count integer:=0;
  v_accepted integer:=0;
  v_manual integer:=0;
  v_rejected integer:=0;
  v_pairs integer:=0;
  v_unpaired integer:=0;
  v_hours numeric:=0;
  v_ready boolean:=false;
  v_status text;
  v_reasons jsonb:='[]'::jsonb;
  v_pending_days integer:=0;
begin
  select sa.username,coalesce(sa.staff_name,sa.name,sa.username)
    into v_username,v_name
  from public.staff_accounts sa
  where trim(coalesce(sa.staff_id,''))=p_staff_id::text or sa.id=p_staff_id
  order by (trim(coalesce(sa.staff_id,''))=p_staff_id::text) desc,coalesce(sa.active,true) desc
  limit 1;
  if v_username is null then raise exception 'attendance_payroll_staff_identity_missing'; end if;
  if not public.dawaa_can_manage_payroll_staff_v1(v_username) then raise exception 'not_authorized_for_payroll_staff' using errcode='42501'; end if;

  v_start:=public.dawaa_points_cycle_start_for_label_v1(v_cycle);
  v_end:=public.dawaa_points_cycle_end_for_label_v1(v_cycle);

  select count(*)::integer into v_raw_count
  from public.biometric_attendance_logs b
  where b.staff_id=p_staff_id
    and b.punch_time >= (v_start::timestamp at time zone 'Africa/Cairo')
    and b.punch_time < (((v_end+1)::timestamp + interval '18 hours') at time zone 'Africa/Cairo');

  -- Flexible staff: the cycle's resolved 05:00 -> 05:00 days.
  if public.dawaa_staff_flexible_attendance_v1(p_staff_id) then
    select
      count(*) filter(where a.first_in is not null and a.last_out is not null and coalesce(a.candidate_hours,0)>0)::integer,
      coalesce(round(sum(a.candidate_hours) filter(where a.first_in is not null and a.last_out is not null and coalesce(a.candidate_hours,0)>0),2),0),
      count(*) filter(where a.status='pending_review')::integer
    into v_pairs,v_hours,v_pending_days
    from public.attendance_daily_summary a
    where a.staff_id=p_staff_id
      and a.attendance_date between v_start and least(v_end,(now() at time zone 'Africa/Cairo')::date);

    select count(*)::integer into v_manual
    from public.attendance_daily_summary a
    join public.biometric_attendance_logs b
      on b.staff_id=a.staff_id
     and b.punch_time >= ((a.attendance_date::timestamp + interval '5 hours') at time zone 'Africa/Cairo')
     and b.punch_time <  (((a.attendance_date+1)::timestamp + interval '5 hours') at time zone 'Africa/Cairo')
    where a.staff_id=p_staff_id
      and a.status='pending_review'
      and a.attendance_date between v_start and least(v_end,(now() at time zone 'Africa/Cairo')::date);

    if v_raw_count=0 then v_reasons:=v_reasons||jsonb_build_array('no_biometric_events'); end if;
    if v_pending_days>0 then v_reasons:=v_reasons||jsonb_build_array('flexible_days_pending_review'); end if;

    v_ready:=v_raw_count>0 and v_pairs>0 and v_pending_days=0;
    v_status:=case when v_raw_count=0 then 'no_data' when v_ready then 'ready' else 'needs_review' end;

    return jsonb_build_object(
      'staff_id',p_staff_id,'staff_name',v_name,'month_cycle',v_cycle,'cycle_start',v_start,'cycle_end',v_end,
      'raw_biometric_events',v_raw_count,'accepted_punches',greatest(v_raw_count-v_manual,0),'manual_review_punches',v_manual,
      'rejected_punches',0,'paired_shifts',v_pairs,'unpaired_accepted_punches',0,
      'candidate_worked_hours',v_hours,'ready_for_payroll',v_ready,'status',v_status,'reasons',v_reasons,
      'flexible',true,'pending_review_days',v_pending_days,
      'pairing_policy','flexible day 05:00 -> 05:00, first punch to last punch, from the resolved attendance days',
      'generated_at',now()
    );
  end if;

  select
    count(*) filter(where a.status='accepted')::integer,
    count(*) filter(where a.status='manual_review')::integer,
    count(*) filter(where a.status='rejected')::integer
  into v_accepted,v_manual,v_rejected
  from public.staff_attendance_logs a
  where a.staff_id=p_staff_id
    and a.biometric_source_log_id is not null
    and coalesce(a.biometric_verified,false)=true
    and a.biometric_method='fingerprint_terminal'
    and a.recorded_at >= (v_start::timestamp at time zone 'Africa/Cairo')
    and a.recorded_at < (((v_end+1)::timestamp + interval '18 hours') at time zone 'Africa/Cairo');

  with ordered as (
    select a.id,a.attendance_type,a.recorded_at,
           lead(a.attendance_type) over(order by a.recorded_at,a.id) next_type,
           lead(a.recorded_at) over(order by a.recorded_at,a.id) next_time
    from public.staff_attendance_logs a
    where a.staff_id=p_staff_id
      and a.biometric_source_log_id is not null
      and coalesce(a.biometric_verified,false)=true
      and a.biometric_method='fingerprint_terminal'
      and a.status='accepted'
      and a.recorded_at >= (v_start::timestamp at time zone 'Africa/Cairo')
      and a.recorded_at < (((v_end+1)::timestamp + interval '18 hours') at time zone 'Africa/Cairo')
  ), pairs as (
    select * from ordered
    where attendance_type='check_in' and next_type='check_out'
      and next_time>recorded_at and next_time<=recorded_at+interval '18 hours'
      and (recorded_at at time zone 'Africa/Cairo')::date between v_start and v_end
  )
  select count(*)::integer,coalesce(round(sum(extract(epoch from (next_time-recorded_at))/3600.0)::numeric,2),0)
  into v_pairs,v_hours from pairs;

  v_unpaired:=greatest(0,coalesce(v_accepted,0)-(coalesce(v_pairs,0)*2));
  if v_raw_count=0 then v_reasons:=v_reasons||jsonb_build_array('no_biometric_events'); end if;
  if coalesce(v_manual,0)>0 then v_reasons:=v_reasons||jsonb_build_array('manual_review_events'); end if;
  if coalesce(v_rejected,0)>0 then v_reasons:=v_reasons||jsonb_build_array('rejected_events'); end if;
  if coalesce(v_pairs,0)=0 and v_raw_count>0 then v_reasons:=v_reasons||jsonb_build_array('no_complete_checkin_checkout_pairs'); end if;
  if v_unpaired>0 then v_reasons:=v_reasons||jsonb_build_array('unpaired_accepted_punches'); end if;

  v_ready:=v_raw_count>0 and v_pairs>0 and coalesce(v_manual,0)=0 and coalesce(v_rejected,0)=0 and v_unpaired=0;
  v_status:=case when v_raw_count=0 then 'no_data' when v_ready then 'ready' else 'needs_review' end;

  return jsonb_build_object(
    'staff_id',p_staff_id,'staff_name',v_name,'month_cycle',v_cycle,'cycle_start',v_start,'cycle_end',v_end,
    'raw_biometric_events',v_raw_count,'accepted_punches',coalesce(v_accepted,0),'manual_review_punches',coalesce(v_manual,0),
    'rejected_punches',coalesce(v_rejected,0),'paired_shifts',coalesce(v_pairs,0),'unpaired_accepted_punches',v_unpaired,
    'candidate_worked_hours',v_hours,'ready_for_payroll',v_ready,'status',v_status,'reasons',v_reasons,
    'pairing_policy','adjacent check_in -> check_out, max 18h, check-in date inside 26→25 cycle',
    'generated_at',now()
  );
end;
$function$;
