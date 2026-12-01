-- November payroll was blocked by two checks that flagged days the manager had already decided.
--
-- 1) Financial drift: a day the manager approved with explicit hours (worked on an off day, no schedule, a manual
--    shift, a closed missing punch) rebuilds to 0 hours from the raw punches, so the stored hours were reported as
--    "drift" and blocked the employee. A day now counts as explained when its stored hours equal the hours the manager
--    approved in the resolution snapshot, or when it is an approved manual shift / manual checkout. This applies to the
--    general drift count and to the delivery guard.
-- 2) V2/V3 mismatch: flexible-hours staff have days stored with the V2 label but the same hours V3 computes, and
--    manager-approved night shifts that V3 cannot pair. These are no longer counted as a mismatch when the stored hours
--    equal V3's flexible hours, or the day is manager-approved as in (1).
--
-- Guarded text replacement: each anchor must be found exactly once, otherwise nothing changes.

do $migration$
declare
  v_manager_ok constant text := $m$(
        a.resolution_status in ('approved_manual_shift', 'manual_checkout_approved')
        or abs(coalesce(a.candidate_hours, 0) - case
             when coalesce(a.resolution_snapshot->>'manager_approved_payroll_eligible_hours', '') ~ '^-?[0-9]+(\.[0-9]+)?$'
             then (a.resolution_snapshot->>'manager_approved_payroll_eligible_hours')::numeric
           end) <= 0.01
      )$m$;
  v_job record;
  v_def text;
begin
  for v_job in
    select * from (values
      ('public.attendance_resolution_financial_drift_count_v1(uuid,date,date)',
       $o$    AND a.status = 'approved'
    AND ($o$,
       $n$    AND a.status = 'approved'
    AND NOT coalesce(__MANAGER_OK__, false)
    AND ($n$),
      ('public.delivery_attendance_financial_drift_guard_v1(uuid,date,date)',
       $o$        coalesce(a.resolution_version,0) in (2,3)
        and ($o$,
       $n$        coalesce(__MANAGER_OK__, false)
        or coalesce(a.resolution_version,0) in (2,3)
        and ($n$),
      ('public.payroll_finalization_gate_v1(uuid,text)',
       $o$a.late_minutes,a.early_leave_minutes
      from public.attendance_daily_summary a$o$,
       $n$a.late_minutes,a.early_leave_minutes,a.resolution_snapshot
      from public.attendance_daily_summary a$n$),
      ('public.payroll_finalization_gate_v1(uuid,text)',
       $o$        where v2->>'resolution_status' is distinct from v3->>'resolution_status'
          and not coalesce($o$,
       $n$        where v2->>'resolution_status' is distinct from v3->>'resolution_status'
          and not coalesce(
            status = 'approved'
            and (
              (v3->>'policy_rollout_mode' = 'flexible_actual_hours'
                and v3->>'resolution_status' like 'flexible%'
                and abs(coalesce(candidate_hours, 0) - coalesce((v3->>'candidate_hours')::numeric, 0)) <= 0.10)
              or (select __MANAGER_OK__ from (select compared.resolution_status, compared.candidate_hours, compared.resolution_snapshot) a)
            ), false)
          and not coalesce($n$)
    ) t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_job.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, v_job.old_text, ''))) / length(v_job.old_text) <> 1 then
      raise exception 'manager hours migration: anchor not found exactly once in %: %', v_job.fn, left(v_job.old_text, 80);
    end if;
    v_def := replace(v_def, v_job.old_text, replace(v_job.new_text, '__MANAGER_OK__', v_manager_ok));
    execute v_def;
  end loop;
end;
$migration$;
