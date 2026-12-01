-- Advances, installments, the staff savings circle (جمعية) and debts are taken from the salary. They were recorded
-- as a generic "other deduction" if at all, so the payroll sheet and the statement could not show them.
--
-- Four categories on the manual payroll ledger, still entry_kind 'deduction' so the engine nets them exactly like
-- every other deduction (they land in other_deduction):
--   cash_advance         سلف كاش
--   advance_installment  أقساط سلف
--   jamiya               جمعية
--   debt                 ديون
-- The page splits them into their own columns from manual_ledger.entries.
--
-- The create/reverse RPCs also authorize by the employee record (dawaa_can_manage_payroll_staff_id_v1) like the rest
-- of the engine (20261201140000/150000), so an employee who left or never had an account can still be charged.

alter table public.staff_payroll_manual_entries_v1
  drop constraint staff_payroll_manual_entries_v1_category_check;
alter table public.staff_payroll_manual_entries_v1
  add constraint staff_payroll_manual_entries_v1_category_check check (category = any (array[
    'attendance', 'incentive', 'expiry_shortage', 'branch_general', 'individual', 'deduction', 'salary', 'other',
    'cash_advance', 'advance_installment', 'jamiya', 'debt'
  ]));

do $migration$
declare
  v_job record;
  v_def text;
begin
  for v_job in
    select * from (values
      ('public.create_staff_payroll_manual_entry_v1(uuid,text,text,text,numeric,text,text)',
       $o$  if v_category not in ('attendance','incentive','expiry_shortage','branch_general','individual','deduction','salary','other') then$o$,
       $n$  if v_category not in ('attendance','incentive','expiry_shortage','branch_general','individual','deduction','salary','other',
                         'cash_advance','advance_installment','jamiya','debt') then$n$),
      ('public.create_staff_payroll_manual_entry_v1(uuid,text,text,text,numeric,text,text)',
       $o$  if v_username is null or not public.dawaa_can_manage_payroll_staff_v1(v_username) then$o$,
       $n$  if not exists(select 1 from public.staff s where s.id=p_staff_id)
     or not public.dawaa_can_manage_payroll_staff_id_v1(p_staff_id) then$n$),
      ('public.reverse_staff_payroll_manual_entry_v1(uuid,text)',
       $o$  if v_username is null or not public.dawaa_can_manage_payroll_staff_v1(v_username) then$o$,
       $n$  if not exists(select 1 from public.staff s where s.id=v_original.staff_id)
     or not public.dawaa_can_manage_payroll_staff_id_v1(v_original.staff_id) then$n$)
    ) t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_job.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, v_job.old_text, ''))) / length(v_job.old_text) <> 1 then
      raise exception 'advances migration: anchor not found exactly once in %: %', v_job.fn, left(v_job.old_text, 80);
    end if;
    execute replace(v_def, v_job.old_text, v_job.new_text);
  end loop;
end;
$migration$;
