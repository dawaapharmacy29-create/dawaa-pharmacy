-- Flexible (joker / part-time) days: a long shift that ends after 05:00.
--
-- A flexible day runs 05:00 -> 05:00. A shift such as 27/11 18:34 -> 28/11 09:19 ends
-- after 05:00, so once 27/11 is paired to 09:19 the 28/11 day still started at 09:19
-- and counted that checkout a second time (09:19 -> 23:27 = 14.13 h instead of
-- 21:02 -> 23:27 = 2.42 h).
--
-- Now a flexible day starts after the previous day's checkout when that checkout falls
-- inside it. Nothing changes when the previous day ends before 05:00 (the usual case).

CREATE OR REPLACE FUNCTION public.dawaa_build_attendance_day_resolution_v3(p_staff_id uuid, p_attendance_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_base jsonb;
  v_policy jsonb;
  v_rollout jsonb;
  v_mode text;
  v_current text;
  v_candidate text;
  v_late integer;
  v_early integer;
  v_late_grace integer;
  v_very_late integer;
  v_early_grace integer;
  v_permission boolean;
  v_system boolean;

  v_flexible boolean:=false;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_first_raw timestamptz;
  v_last_raw timestamptz;
  v_raw_count integer:=0;
  v_actual_hours numeric:=0;
  v_base_first timestamptz;
  v_base_last timestamptz;
  v_base_hours numeric:=0;
  v_flex_status text;
  v_flex_reason text;
  v_prev_out timestamptz;
begin
  v_base:=public.dawaa_build_attendance_day_resolution_v2(p_staff_id,p_attendance_date);
  v_flexible:=public.dawaa_staff_flexible_attendance_v1(p_staff_id);

  if v_flexible then
    -- Flexible employees are anchored to a 05:00 -> 05:00 operational day.
    -- This keeps after-midnight checkout with the prior workday without mixing it
    -- into the following daytime attendance.
    v_day_start:=((p_attendance_date::timestamp + time '05:00') at time zone 'Africa/Cairo');
    v_day_end:=(((p_attendance_date+1)::timestamp + time '05:00') at time zone 'Africa/Cairo');

    -- A long shift can end after 05:00 (in 18:34, out 09:19 next morning). Its checkout
    -- belongs to the day before: start this day after it, so it is not counted twice.
    select a.last_out into v_prev_out
    from public.attendance_daily_summary a
    where a.staff_id=p_staff_id and a.attendance_date=p_attendance_date-1
      and a.last_out>=v_day_start and a.last_out<v_day_end
    order by a.updated_at desc nulls last
    limit 1;
    if v_prev_out is not null then
      v_day_start:=v_prev_out+interval '1 second';
    end if;

    v_base_first:=nullif(v_base->>'first_in','')::timestamptz;
    v_base_last:=nullif(v_base->>'last_out','')::timestamptz;
    v_base_hours:=coalesce(nullif(v_base->>'candidate_hours','')::numeric,0);

    -- Prefer an already coherent in/out pair from the semantic layer. The schedule
    -- may have classified the day as late/early, but its paired timestamps are still valid.
    if v_base_first is not null and v_base_last is not null
       and v_base_last>v_base_first and v_base_hours>=0.50 and v_base_hours<=18
       and v_base_first>=v_day_start then
      v_first_raw:=v_base_first;
      v_last_raw:=v_base_last;
      v_actual_hours:=v_base_hours;
      v_raw_count:=greatest(2,coalesce(nullif(v_base->>'accepted_events','')::integer,2));
    else
      select count(*)::integer,min(b.punch_time),max(b.punch_time)
        into v_raw_count,v_first_raw,v_last_raw
      from public.biometric_attendance_logs b
      where b.staff_id=p_staff_id
        and b.punch_time>=v_day_start
        and b.punch_time<v_day_end;

      if v_raw_count>=2 and v_first_raw is not null and v_last_raw is not null
         and v_last_raw>v_first_raw then
        v_actual_hours:=round((extract(epoch from (v_last_raw-v_first_raw))/3600.0)::numeric,2);
      else
        v_actual_hours:=0;
      end if;
    end if;

    if coalesce(v_base->>'resolution_status','')='approved_time_off' and v_raw_count=0 then
      return v_base || jsonb_build_object(
        'late_minutes',0,'early_leave_minutes',0,'resolution_version',3,
        'policy_rollout_mode','flexible_actual_hours',
        'resolved_policy_version','flexible_actual_hours_v1',
        'policy_candidate_status','approved_time_off',
        'policy_candidate_changed',false,'policy_enforced',true,
        'policy_base_status','approved_time_off','flexible_attendance',true
      );
    end if;

    if v_raw_count=0 then
      v_flex_status:='flexible_no_activity';
      v_flex_reason:='flexible_schedule_no_punches_no_absence_assumption';
      v_system:=true;
    elsif v_actual_hours>18 then
      v_flex_status:='invalid_duration';
      v_flex_reason:='flexible_actual_duration_over_18h';
      v_system:=false;
    elsif v_raw_count<2 or v_actual_hours<0.50 then
      v_flex_status:='needs_event_review';
      v_flex_reason:='flexible_schedule_needs_two_distinct_punches';
      v_system:=false;
    else
      v_flex_status:='flexible_present';
      v_flex_reason:='flexible_schedule_actual_time_only';
      v_system:=true;
    end if;

    return v_base || jsonb_build_object(
      'first_in',case when v_raw_count>0 then v_first_raw else null end,
      'last_out',case when v_raw_count>=2 and v_actual_hours>=0.50 then v_last_raw else null end,
      'candidate_hours',case when v_system and v_flex_status='flexible_present' then v_actual_hours else 0 end,
      'late_minutes',0,'early_leave_minutes',0,
      'scheduled_start_at',null,'scheduled_end_at',null,
      'resolution_status',v_flex_status,
      'system_resolvable',v_system,'review_required',not v_system,'finalizable',true,
      'reason',v_flex_reason,'resolution_version',3,
      'policy_rollout_mode','flexible_actual_hours',
      'resolved_policy_version','flexible_actual_hours_v1',
      'resolved_late_grace_minutes',0,'resolved_very_late_minutes',0,'resolved_early_leave_grace_minutes',0,
      'policy_candidate_status',v_flex_status,'policy_candidate_changed',true,'policy_enforced',true,
      'policy_base_status',v_base->>'resolution_status','flexible_attendance',true,
      'raw_biometric_events',v_raw_count,
      'day_starts_after_previous_checkout',v_prev_out
    );
  end if;

  v_policy:=public.dawaa_resolve_attendance_policy_internal_v1(p_staff_id,p_attendance_date);
  v_rollout:=public.dawaa_resolve_policy_rollout_internal_v1(p_staff_id,p_attendance_date);
  v_mode:=coalesce(v_rollout->>'mode','shadow');
  v_current:=v_base->>'resolution_status';
  v_late:=coalesce((v_base->>'late_minutes')::integer,0);
  v_early:=coalesce((v_base->>'early_leave_minutes')::integer,0);
  v_permission:=coalesce((v_base->>'permission_attached')::boolean,false);
  v_late_grace:=coalesce(nullif(v_policy->>'late_grace_minutes','')::integer,nullif(v_base->>'late_grace_minutes','')::integer,15);
  v_very_late:=greatest(v_late_grace,coalesce(nullif(v_policy->>'very_late_minutes','')::integer,nullif(v_base->>'very_late_minutes','')::integer,30));
  v_early_grace:=greatest(0,coalesce(nullif(v_policy->>'early_leave_grace_minutes','')::integer,0));

  v_candidate:=case
    when v_current not in ('on_time','on_time_with_permission','late','very_late','early_leave_review') then v_current
    when v_early>v_early_grace and not v_permission then 'early_leave_review'
    when v_late>v_very_late then 'very_late'
    when v_late>v_late_grace then 'late'
    else case when v_permission then 'on_time_with_permission' else 'on_time' end
  end;

  if v_mode='enforce' and v_candidate is distinct from v_current then
    v_system:=v_candidate in ('on_time','on_time_with_permission','late','very_late');
    v_base:=v_base || jsonb_build_object(
      'resolution_status',v_candidate,'system_resolvable',v_system,'review_required',not v_system,
      'reason','policy_v3_enforced','resolution_version',3
    );
  else
    v_base:=v_base || jsonb_build_object('resolution_version',3);
  end if;

  return v_base || jsonb_build_object(
    'policy_rollout_mode',v_mode,
    'policy_rollout_assignment_id',v_rollout->>'assignment_id',
    'resolved_policy_version',v_policy->>'policy_code',
    'resolved_late_grace_minutes',v_late_grace,
    'resolved_very_late_minutes',v_very_late,
    'resolved_early_leave_grace_minutes',v_early_grace,
    'policy_candidate_status',v_candidate,
    'policy_candidate_changed',v_candidate is distinct from v_current,
    'policy_enforced',v_mode='enforce',
    'policy_base_status',v_current,
    'flexible_attendance',false
  );
end;
$function$;
