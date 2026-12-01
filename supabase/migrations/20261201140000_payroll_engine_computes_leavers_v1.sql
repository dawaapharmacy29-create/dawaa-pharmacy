-- The salary of an employee who left is still paid: at once when they leave, or at month end with the payroll.
-- The engine refused it. Three of its functions authorized the caller through the employee's login account
-- (get_payroll_incentive_truth_v2 even required that account to be open), so a closed account, or an employee
-- who never had one, failed with «not authorized».
--
-- They now authorize by the employee record, the way the delivery route (employee_payroll_financial_composition_v3)
-- and the current entrypoint already do: dawaa_can_manage_payroll_staff_id_v1 (manage_payroll, and a branch manager
-- only for their own branch). Who may compute a salary is unchanged; only whose salary can be computed widens.
--
-- Each change is a guarded text replacement of the live function body, so nothing else in it moves.

do $migration$
declare
  v_def text;
  v_new text;
  v_fn record;
begin
  for v_fn in
    select * from (values
      ('public.get_payroll_incentive_truth_v2(uuid,text)',
       $old$  if v_username is null or not public.dawaa_can_manage_payroll_staff_v1(v_username) then$old$,
       $new$  if not exists (select 1 from public.staff s where s.id = p_staff_id)
     or not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then$new$),
      ('public.employee_payroll_financial_composition_v2(uuid,text)',
       $old$  if v_username is null
     or not public.dawaa_current_actor_can(array['manage_payroll'])
     or not public.dawaa_can_manage_payroll_staff_v1(v_username) then$old$,
       $new$  if not exists (select 1 from public.staff s where s.id = p_staff_id)
     or not public.dawaa_current_actor_can(array['manage_payroll'])
     or not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then$new$),
      ('public.payroll_finalization_gate_v1(uuid,text)',
       $old$  if v_username is null
     or not public.dawaa_current_actor_can(array['manage_payroll'])
     or not public.dawaa_can_manage_payroll_staff_v1(v_username) then$old$,
       $new$  if not exists (select 1 from public.staff s where s.id = p_staff_id)
     or not public.dawaa_current_actor_can(array['manage_payroll'])
     or not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then$new$)
    ) t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_fn.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, v_fn.old_text, ''))) / length(v_fn.old_text) <> 1 then
      raise exception 'payroll leavers migration: expected check not found exactly once in %', v_fn.fn;
    end if;
    v_new := replace(v_def, v_fn.old_text, v_fn.new_text);
    execute v_new;
  end loop;
end;
$migration$;
