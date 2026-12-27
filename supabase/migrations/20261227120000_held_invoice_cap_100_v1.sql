-- Caps the deduction on one held invoice at 100 EGP in total.
create or replace function public.dawaa_held_invoice_decide_v1(p_id uuid, p_action text, p_staff_id uuid, p_pending integer, p_note text)
returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_actor uuid := public.purchase_review_actor_v1();
  v_account public.staff_accounts;
  v_by text;
  h public.cs_held_invoices;
  v_target public.staff;
  v_count integer;
  v_amount numeric;
  v_label constant text := 'فاتورة معلقة من غير متابعة';
begin
  select * into v_account from public.staff_accounts where id = v_actor;
  v_by := coalesce(nullif(btrim(v_account.staff_name), ''), nullif(btrim(v_account.name), ''), v_account.username);
  select * into h from public.cs_held_invoices where id = p_id for update;
  if not found then raise exception 'unknown_invoice'; end if;
  v_count := jsonb_array_length(h.marks) - h.decided_marks;
  -- اللي المدير شافه هو اللي بيتنفذ: لو العدد اتغير من وقت ما فتح الصفحة يحدّث الأول.
  if v_count <= 0 or v_count is distinct from p_pending then raise exception 'already_decided'; end if;
  if p_action is null or p_action not in ('deduct', 'dismiss') then raise exception 'invalid_outcome'; end if;

  if p_action = 'deduct' then
    select * into v_target from public.staff where id = p_staff_id and coalesce(active, false);
    if not found then raise exception 'unknown_staff'; end if;
    if exists (select 1 from public.payroll_finalized_snapshots_v2 f
               where f.staff_id = v_target.id and f.month_cycle = public.dawaa_current_points_cycle_label_v1()) then
      raise exception 'payroll_closed';
    end if;
    -- 50 ج لليوم، وأقصى حاجة 100 ج للفاتورة الواحدة (صاحب الصيدلية 27/12/2026).
    v_amount := least(50 * v_count, 100 - h.deducted_amount);
    if v_amount <= 0 then raise exception 'cap_reached'; end if;
    insert into public.employee_transactions (
      staff_id, employee_id, employee_name, type, title, reason, amount, points, points_delta,
      source, source_id, transaction_date, created_at, description, month_cycle, branch,
      status, category, employee_visible, created_by, metadata)
    values (
      v_target.id, v_target.id, v_target.name, 'penalty', v_label, v_label, v_amount, 0, 0,
      'held_sales_invoice', gen_random_uuid(), (now() at time zone 'Africa/Cairo')::date, now(),
      concat_ws(' — ', 'فاتورة ' || h.invoice_number || ' يوم ' || to_char(h.invoice_day, 'DD/MM'), h.customer_name,
                nullif(btrim(p_note), '')),
      public.dawaa_current_points_cycle_label_v1(), h.branch, 'active', 'فواتير معلقة', true, v_by,
      jsonb_build_object('held_invoice_id', h.id, 'marks', v_count));
  end if;

  update public.cs_held_invoices
     set decided_marks = jsonb_array_length(marks), deducted_amount = deducted_amount + coalesce(v_amount, 0),
         decided_by_name = v_by, decided_at = now()
   where id = p_id;
  return jsonb_build_object('ok', true, 'amount', coalesce(v_amount, 0));
end;
$function$;

-- Two marked days reach the cap, so an invoice stops coming back for a decision after that (was four days, 200 EGP).
do $do$
declare
  v_def text := pg_get_functiondef('public.dawaa_held_invoices_sync_v1(text, date, date, jsonb, jsonb)'::regprocedure);
  v_new text;
begin
  v_new := replace(v_def, 'jsonb_array_length(h.marks) < 4', 'jsonb_array_length(h.marks) < 2');
  v_new := replace(v_new, 'حد أقصى ٢٠٠ ج للفاتورة = ٤ علامات (صاحب الصيدلية 2026-12-15)', 'حد أقصى ١٠٠ ج للفاتورة = علامتين (صاحب الصيدلية 2026-12-27)');
  if v_new not like '%jsonb_array_length(h.marks) < 2%' then raise exception 'marks cap not found'; end if;
  execute v_new;
end;
$do$;
