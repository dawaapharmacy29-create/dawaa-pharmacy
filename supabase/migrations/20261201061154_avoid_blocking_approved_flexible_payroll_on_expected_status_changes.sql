DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.payroll_finalization_gate_v1(uuid,text)'::regprocedure);
  old_projection constant text := 'select a.staff_id,a.attendance_date';
  old_comparison constant text := 'where v2->>''resolution_status'' is distinct from v3->>''resolution_status''';
  new_comparison constant text := $patch$where v2->>'resolution_status' is distinct from v3->>'resolution_status'
          and not coalesce(
            resolution_version = 3 and status = 'approved'
            and v3->>'policy_rollout_mode' = 'flexible_actual_hours'
            and resolution_status = v3->>'resolution_status'
            and abs((v2->>'candidate_hours')::numeric - (v3->>'candidate_hours')::numeric) <= 0.10
            and (
              (resolution_status in ('flexible_present','flexible_no_activity')
                and abs(candidate_hours - (v3->>'candidate_hours')::numeric) <= 0.10)
              or (
                resolution_status = 'needs_event_review'
                and public.attendance_resolution_financial_drift_count_v1(staff_id, attendance_date, attendance_date) = 0
              )
            ), false)$patch$;
BEGIN
  IF strpos(definition, old_projection) = 0 OR strpos(definition, old_comparison) = 0 THEN
    RAISE EXCEPTION 'payroll finalization policy comparison has changed';
  END IF;
  definition := replace(definition, old_projection,
    'select a.staff_id,a.attendance_date,a.resolution_version,a.status,a.resolution_status,a.candidate_hours');
  EXECUTE replace(definition, old_comparison, new_comparison);
END;
$migration$;
