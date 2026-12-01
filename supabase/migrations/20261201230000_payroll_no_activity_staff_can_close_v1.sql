-- Someone who left before the cycle but still owes a debt or the savings circle (20261201210000) is on the payroll
-- sheet with a negative net and nothing else. The checks still asked for what only a working month has, so that
-- line could never close:
--   * attendance eligibility wanted scheduled workdays, and counted the shifts still on the schedule after they
--     left as unresolved days («جاهزية الحضور للمرتب غير مكتملة»);
--   * delivery wanted the delivery-app mapping and snapshot, a final classification and the monthly evaluation.
--
-- "No activity in the cycle" = no punch, no attendance day with hours or a punch, no day waiting for review, and no
-- delivery orders or trips. For such an employee those checks no longer block; the line closes on its manual
-- entries alone. Anyone who worked even one day is checked exactly as before.

do $migration$
declare
  v_job record;
  v_def text;
  v_activity constant text := $a$(
      exists(select 1 from public.attendance_daily_summary a
        where a.staff_id=p_staff_id and a.attendance_date between v_start and v_end
          and (coalesce(a.candidate_hours,0)>0 or a.first_in is not null or a.last_out is not null
               or a.status='pending_review' or coalesce(a.review_required,false)))
      or exists(select 1 from public.staff_attendance_logs l
        where l.staff_id=p_staff_id and l.shift_date between v_start and v_end and coalesce(l.status,'')<>'rejected')
    )$a$;
begin
  for v_job in
    select * from (values
      -- attendance eligibility
      ('public.get_payroll_attendance_eligibility_v1(uuid,text)',
       $o$  v_unresolved_dates jsonb:='[]'::jsonb;$o$,
       $n$  v_unresolved_dates jsonb:='[]'::jsonb; v_no_activity boolean:=false;$n$),
      ('public.get_payroll_attendance_eligibility_v1(uuid,text)',
       $o$  v_cycle_closed:=((now() at time zone 'Africa/Cairo')::date>v_end);
$o$,
       $n$  v_cycle_closed:=((now() at time zone 'Africa/Cairo')::date>v_end);
  v_no_activity:=not __ACTIVITY__;
$n$),
      ('public.get_payroll_attendance_eligibility_v1(uuid,text)',
       $o$  if v_scheduled_days=0 then v_reasons:=v_reasons||jsonb_build_array('no_scheduled_workdays'); end if;$o$,
       $n$  if v_scheduled_days=0 and not v_no_activity then v_reasons:=v_reasons||jsonb_build_array('no_scheduled_workdays'); end if;$n$),
      ('public.get_payroll_attendance_eligibility_v1(uuid,text)',
       $o$and v_scheduled_days>0 and v_unresolved=0;$o$,
       $n$and (v_scheduled_days>0 or v_no_activity) and v_unresolved=0;$n$),
      ('public.get_payroll_attendance_eligibility_v1(uuid,text)',
       $o$    when v_scheduled_days=0 then 'no_scheduled_workdays'$o$,
       $n$    when v_scheduled_days=0 and not v_no_activity then 'no_scheduled_workdays'$n$),
      -- scheduled days with no attendance at all are unpaid absences of a leaver, not days to resolve
      ('public.get_payroll_attendance_eligibility_v1(uuid,text)',
       $o$  v_unresolved:=greatest(0,coalesce(v_scheduled_days,0)-coalesce(v_approved_days,0));
$o$,
       $n$  v_unresolved:=greatest(0,coalesce(v_scheduled_days,0)-coalesce(v_approved_days,0));
  -- No attendance at all in the cycle (a leaver): the scheduled days are unpaid absences, not days to resolve.
  if v_no_activity then v_unresolved:=0; end if;
$n$),
      -- delivery preview
      ('public.dawaa_delivery_financial_preview_v1(uuid,text)',
       $o$  if not v_cycle_closed then
    v_blockers:=v_blockers||jsonb_build_array(jsonb_build_object('code','cycle_not_closed','cycle_end',v_end));
  end if;$o$,
       $n$  if not __ACTIVITY__
     and coalesce(v_snap.orders_total,0)=0 and coalesce(v_snap.trips_total,0)=0 then
    select coalesce(jsonb_agg(b),'[]'::jsonb) into v_blockers
    from jsonb_array_elements(v_blockers) b
    where b->>'code' not in ('delivery_identity_mapping_missing','delivery_activity_snapshot_missing',
                             'delivery_snapshot_not_post_cycle','delivery_classification_not_final',
                             'delivery_monthly_evaluation_missing');
    v_warnings:=v_warnings||jsonb_build_array(jsonb_build_object('code','no_activity_in_cycle',
      'label','مالوش حضور ولا أوردرات في الدورة؛ المرتب بيتقفل على الخصومات والتسويات بس'));
  end if;

  if not v_cycle_closed then
    v_blockers:=v_blockers||jsonb_build_array(jsonb_build_object('code','cycle_not_closed','cycle_end',v_end));
  end if;$n$)
    ) t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_job.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, v_job.old_text, ''))) / length(v_job.old_text) <> 1 then
      raise exception 'no-activity migration: anchor not found exactly once in %: %', v_job.fn, left(v_job.old_text, 80);
    end if;
    execute replace(v_def, v_job.old_text, replace(v_job.new_text, '__ACTIVITY__', v_activity));
  end loop;
end;
$migration$;
