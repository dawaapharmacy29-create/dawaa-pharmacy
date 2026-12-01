-- Follow-up of 20261201140000: two more functions under the standard payroll route still authorized through the
-- employee's login account, so an employee who never had one (احمد السايس) still failed with «not authorized».
-- They now authorize by the employee record like the rest of the engine. get_payroll_components_v17 also takes
-- the name and branch from the employee record when there is no account. Same guarded replacement as before.

do $migration$
declare
  v_def text;
  v_fn record;
begin
  for v_fn in
    select * from (values
      ('public.attendance_payroll_engine_core_v2(uuid,text)',
       $old$  if v_username is null or not public.dawaa_can_manage_payroll_staff_v1(v_username) then$old$,
       $new$  if not exists (select 1 from public.staff s where s.id = p_staff_id)
     or not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then$new$),
      ('public.get_payroll_components_v17(uuid,text)',
       $old$  if v_username is null or not public.dawaa_can_manage_payroll_staff_v1(v_username) then$old$,
       $new$  if v_username is null then
    select s.name, nullif(trim(s.branch),'') into v_staff_name, v_branch
    from public.staff s where s.id = p_staff_id;
  end if;

  if not exists (select 1 from public.staff s where s.id = p_staff_id)
     or not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then$new$)
    ) t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_fn.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, v_fn.old_text, ''))) / length(v_fn.old_text) <> 1 then
      raise exception 'payroll no-account migration: expected check not found exactly once in %', v_fn.fn;
    end if;
    execute replace(v_def, v_fn.old_text, v_fn.new_text);
  end loop;
end;
$migration$;
