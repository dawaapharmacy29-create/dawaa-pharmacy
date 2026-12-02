-- «كشف الرواتب» opens on the stored result of every employee and computes again only the stale ones
-- (20261201120000). A stored result went stale after two hours whatever happened, so every visit after that
-- recomputed the whole sheet: 42 heavy engine calls (1.5–3 s each, up to the 15 s timeout when the database is
-- busy), minutes of waiting and «تعذر» on the ones that timed out.
--
-- A result now goes stale when something the salary reads changed after it was computed. The existing checks
-- (finalized snapshot, attendance day, manual ledger entry, transaction, time off) stay, and these are added:
--   evaluation_cycle_approvals_v1           the owner approved / changed the evaluation incentives
--   staff_evaluation_incentive_multipliers  an evaluation percentage changed
--   employee_compensation_profiles          hourly rate / base / incentive base changed
--   staff_compensation_history_v1           a dated salary change
--   delivery_payroll_staff_overrides        a delivery classification override
--   delivery_payroll_activity_snapshots_v1  the delivery app's approved orders / trips differ from the stored ones
--                                           (compared by value: the hourly sync touches the row even when unchanged)
-- The blanket age goes from 2 hours to 24 hours, only as a safety net.

do $migration$
declare
  v_def text;
  v_old constant text := $o$        c.computed_at < now() - interval '2 hours'$o$;
  v_new constant text := $n$        c.computed_at < now() - interval '24 hours'
        or exists (select 1 from public.evaluation_cycle_approvals_v1 ea
                   where ea.staff_id = c.staff_id and ea.month_cycle = c.month_cycle and ea.approved_at > c.computed_at)
        or exists (select 1 from public.staff_evaluation_incentive_multipliers em
                   where em.staff_id = c.staff_id and em.month_cycle = c.month_cycle and em.updated_at > c.computed_at)
        or exists (select 1 from public.employee_compensation_profiles cp
                   where cp.staff_id = c.staff_id::text and cp.updated_at > c.computed_at)
        or exists (select 1 from public.staff_compensation_history_v1 ch
                   where ch.staff_id = c.staff_id and ch.created_at > c.computed_at)
        or exists (select 1 from public.delivery_payroll_staff_overrides dov
                   where dov.staff_id = c.staff_id and coalesce(dov.updated_at, dov.created_at) > c.computed_at)
        or exists (select 1 from public.delivery_payroll_activity_snapshots_v1 ds
                   where ds.staff_id = c.staff_id and ds.month_cycle = c.month_cycle
                     and coalesce((c.payload->>'delivery_mode')::boolean, false)
                     and (ds.orders_x1 is distinct from (c.payload#>>'{delivery_breakdown,activity,orders_x1}')::numeric
                       or ds.orders_x1_5 is distinct from (c.payload#>>'{delivery_breakdown,activity,orders_x1_5}')::numeric
                       or ds.trip_weighted_units is distinct from (c.payload#>>'{delivery_breakdown,activity,trip_weighted_units}')::numeric
                       or ds.ready_for_final is distinct from (c.payload#>>'{delivery_breakdown,activity,ready_for_final}')::boolean))$n$;
begin
  v_def := pg_get_functiondef('public.get_dr_wael_payroll_preview_cache_v1(text)'::regprocedure);
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'payroll cache staleness migration: age anchor not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$migration$;
