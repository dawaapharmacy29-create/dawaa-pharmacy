-- Medicines an employee takes from the branches are taken from the salary. A fifth staff-debt category on the manual
-- payroll ledger, beside the four of 20261201210000 and netted the same way (entry_kind 'deduction'):
--   medicine_withdrawal  مسحوبات أدوية
-- One entry per employee per cycle holds both branches together; the reason carries the per-branch split and the
-- employee's B-Connect code (also in metadata.bconnect_code) so the employee can check it against the system.

alter table public.staff_payroll_manual_entries_v1
  drop constraint staff_payroll_manual_entries_v1_category_check;
alter table public.staff_payroll_manual_entries_v1
  add constraint staff_payroll_manual_entries_v1_category_check check (category = any (array[
    'attendance', 'incentive', 'expiry_shortage', 'branch_general', 'individual', 'deduction', 'salary', 'other',
    'cash_advance', 'advance_installment', 'jamiya', 'debt', 'medicine_withdrawal'
  ]));

do $migration$
declare
  v_def text;
  v_old constant text := $o$                         'cash_advance','advance_installment','jamiya','debt') then$o$;
  v_new constant text := $n$                         'cash_advance','advance_installment','jamiya','debt','medicine_withdrawal') then$n$;
begin
  v_def := pg_get_functiondef('public.create_staff_payroll_manual_entry_v1(uuid,text,text,text,numeric,text,text)'::regprocedure);
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'medicine withdrawals migration: category anchor not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$migration$;
