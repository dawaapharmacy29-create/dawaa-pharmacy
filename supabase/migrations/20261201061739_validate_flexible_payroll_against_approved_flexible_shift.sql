DO $migration$
DECLARE
  ddl text := pg_get_functiondef('public.payroll_finalization_gate_v1(uuid,text)'::regprocedure);
  projection constant text := 'a.status,a.resolution_status,a.candidate_hours';
  parity constant text := 'and abs((v2->>''candidate_hours'')::numeric - (v3->>''candidate_hours'')::numeric) <= 0.10';
BEGIN
  IF strpos(ddl, projection) = 0 OR strpos(ddl, parity) = 0 THEN
    RAISE EXCEPTION 'payroll flexible policy comparison has changed';
  END IF;
  ddl := replace(ddl, projection, projection || ',a.first_in,a.last_out,a.late_minutes,a.early_leave_minutes');
  EXECUTE replace(ddl, parity, $rule$and (
              abs((v2->>'candidate_hours')::numeric - (v3->>'candidate_hours')::numeric) <= 0.10
              or (
                resolution_status = 'flexible_present'
                and first_in = (v3->>'first_in')::timestamptz
                and last_out = (v3->>'last_out')::timestamptz
                and last_out > first_in
                and abs(candidate_hours - (v3->>'candidate_hours')::numeric) <= 0.01
                and late_minutes = (v3->>'late_minutes')::int
                and early_leave_minutes = (v3->>'early_leave_minutes')::int
              )
            )$rule$);
END;
$migration$;
