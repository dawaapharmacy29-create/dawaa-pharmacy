-- Owner request (2026-12-30): the general manager may approve payroll versions he saved himself and hour-rate
-- requests he made himself. Every other role keeps the two-person rule. All other checks stay: the version must
-- be ready and unchanged, the rate must be in effect and the profile unchanged since the request. Who saved,
-- requested and approved is still recorded on every row.
do $mig$
declare
  v_def text;
  v_old text;
begin
  v_def := pg_get_functiondef('public.review_payroll_staged_snapshot_v2(uuid,text,text)'::regprocedure);
  v_old := 'v_snapshot.created_by is not null and v_snapshot.created_by=v_actor.id then';
  if position('v_actor.role<>''general_manager'' and v_snapshot.created_by' in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
      raise exception 'review_payroll_staged_snapshot_v2: unexpected definition';
    end if;
    execute replace(v_def, v_old,
      'v_actor.role<>''general_manager'' and v_snapshot.created_by is not null and v_snapshot.created_by=v_actor.id then');
  end if;

  -- Approve and reject already require the general_manager role a few lines above this check.
  v_def := pg_get_functiondef('public.hr_compensation_change_v1(text,uuid,uuid,jsonb)'::regprocedure);
  v_old := 'v_change.state<>''pending'' or v_change.requested_by=v_actor.id then';
  if position(v_old in v_def) > 0 then
    if position('p_action not in (''approve'',''reject'') or v_actor.role<>''general_manager''' in v_def) = 0 then
      raise exception 'hr_compensation_change_v1: unexpected definition';
    end if;
    execute replace(v_def, v_old, 'v_change.state<>''pending'' then');
  elsif position('v_change.state<>''pending'' then' in v_def) = 0 then
    raise exception 'hr_compensation_change_v1: unexpected definition';
  end if;

  -- Closing compared a version saved by the v2 preview with the v1 preview, whose payload has no preview_route:
  -- the fingerprints could never match, so no employee outside delivery could be closed.
  v_def := pg_get_functiondef('public.finalize_payroll_snapshot_v2(uuid)'::regprocedure);
  v_old := 'public.compare_payroll_final_snapshot_v1(p_snapshot_id)';
  if position(v_old in v_def) > 0 then
    execute replace(v_def, v_old, 'public.compare_payroll_final_snapshot_v2(p_snapshot_id)');
  elsif position('public.compare_payroll_final_snapshot_v2(p_snapshot_id)' in v_def) = 0 then
    raise exception 'finalize_payroll_snapshot_v2: unexpected definition';
  end if;
end
$mig$;
