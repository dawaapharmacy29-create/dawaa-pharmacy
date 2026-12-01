-- A cash deduction for an invoice entry error (dawaa_cs_doctor_error_decide_v5, 20261130180000) is written to
-- employee_transactions as a 'penalty' in EGP. Every payroll route (standard V2, delivery V3 and its compat
-- adapter) reads deductions from the canonical ledger staff_payroll_manual_entries_v1 only, so the deduction showed
-- in «الحوافز والخصومات» but never left the salary.
--
-- Each such transaction now keeps exactly one open 'individual' deduction in the ledger, tagged with the
-- transaction id. A change of employee, amount, cycle or status (or a delete) reverses the open entry with the
-- ledger's own reversal shape and writes the new one. A salary that is already finalized is never touched.

create or replace function public.dawaa_sync_invoice_deduction_to_payroll_v1(p_transaction_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
declare
  v_tx public.employee_transactions%rowtype;
  v_open public.staff_payroll_manual_entries_v1%rowtype;
  v_has_open boolean;
  v_want boolean := false;
  v_cycle text;
  v_actor uuid := coalesce(public.dawaa_current_staff_account_id_strict(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_actor_name text;
begin
  perform pg_advisory_xact_lock(hashtextextended('invoice_deduction_payroll:' || p_transaction_id::text, 0));

  select * into v_tx from public.employee_transactions where id = p_transaction_id;
  if found then
    v_want := v_tx.source = 'purchase_invoice_entry_review' and v_tx.type = 'penalty'
      and coalesce(v_tx.status, 'active') in ('active', 'approved') and coalesce(v_tx.amount, 0) > 0
      and v_tx.staff_id is not null;
    v_cycle := case
      when coalesce(v_tx.month_cycle, '') ~ '^\d{4}-(0[1-9]|1[0-2])$' then v_tx.month_cycle
      else (select b.month_cycle from public.dawaa_pay_cycle_bounds_v1(coalesce(v_tx.transaction_date, current_date)) b)
    end;
    v_actor_name := coalesce(nullif(trim(v_tx.created_by), ''), 'خدمة العملاء');
  end if;

  select e.* into v_open
  from public.staff_payroll_manual_entries_v1 e
  where e.metadata->>'employee_transaction_id' = p_transaction_id::text
    and e.reversal_of is null and e.entry_kind = 'deduction'
    and not exists (select 1 from public.staff_payroll_manual_entries_v1 r where r.reversal_of = e.id)
  order by e.created_at desc
  limit 1;
  v_has_open := found;

  if v_has_open and v_want and v_open.staff_id = v_tx.staff_id and v_open.month_cycle = v_cycle
     and v_open.amount = round(v_tx.amount, 2) then
    return;
  end if;

  if v_has_open then
    if exists (select 1 from public.payroll_finalized_snapshots_v2 f
               where f.staff_id = v_open.staff_id and f.month_cycle = v_open.month_cycle) then
      raise notice 'invoice deduction % stays in finalized payroll %/%', p_transaction_id, v_open.staff_id, v_open.month_cycle;
      return;
    end if;
    insert into public.staff_payroll_manual_entries_v1 (
      staff_id, month_cycle, entry_kind, category, amount, signed_amount, reason, reference_note, reversal_of,
      created_by, created_by_name, metadata)
    values (
      v_open.staff_id, v_open.month_cycle, 'adjustment', v_open.category, abs(v_open.signed_amount),
      round(-v_open.signed_amount, 2), 'إلغاء خصم خطأ فاتورة بعد تعديله', 'reversal', v_open.id,
      v_actor, coalesce(v_actor_name, 'خدمة العملاء'),
      jsonb_build_object('ledger_version', 1, 'source', 'reversal', 'reversal_of', v_open.id,
        'employee_transaction_id', p_transaction_id));
  end if;

  if not v_want then
    return;
  end if;
  if exists (select 1 from public.payroll_finalized_snapshots_v2 f
             where f.staff_id = v_tx.staff_id and f.month_cycle = v_cycle) then
    raise notice 'invoice deduction % not added: payroll %/% is finalized', p_transaction_id, v_tx.staff_id, v_cycle;
    return;
  end if;

  insert into public.staff_payroll_manual_entries_v1 (
    staff_id, month_cycle, entry_kind, category, amount, signed_amount, reason, reference_note,
    created_by, created_by_name, metadata)
  values (
    v_tx.staff_id, v_cycle, 'deduction', 'individual', round(v_tx.amount, 2), round(-v_tx.amount, 2),
    coalesce(nullif(trim(v_tx.title), ''), 'خصم خطأ إدخال فاتورة'),
    nullif(trim(coalesce(v_tx.description, '')), ''),
    v_actor, v_actor_name,
    jsonb_build_object('ledger_version', 1, 'source', 'purchase_invoice_entry_review',
      'employee_transaction_id', v_tx.id, 'invoice_error_id', v_tx.metadata->>'invoice_error_id'));
end;
$function$;

revoke all on function public.dawaa_sync_invoice_deduction_to_payroll_v1(uuid) from public, anon, authenticated;

create or replace function public.dawaa_invoice_deduction_payroll_trigger_v1()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $function$
begin
  if coalesce(new.source, '') = 'purchase_invoice_entry_review' or coalesce(old.source, '') = 'purchase_invoice_entry_review' then
    perform public.dawaa_sync_invoice_deduction_to_payroll_v1(coalesce(new.id, old.id));
  end if;
  return null;
end;
$function$;

revoke all on function public.dawaa_invoice_deduction_payroll_trigger_v1() from public, anon, authenticated;

drop trigger if exists trg_invoice_deduction_payroll_v1 on public.employee_transactions;
create trigger trg_invoice_deduction_payroll_v1
after insert or update or delete on public.employee_transactions
for each row execute function public.dawaa_invoice_deduction_payroll_trigger_v1();

-- The deductions decided before this migration.
do $$
declare
  v_id uuid;
begin
  for v_id in select id from public.employee_transactions where source = 'purchase_invoice_entry_review' loop
    perform public.dawaa_sync_invoice_deduction_to_payroll_v1(v_id);
  end loop;
end;
$$;
