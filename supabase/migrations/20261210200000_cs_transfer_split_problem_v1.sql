-- تبسيط مراجعة التحويلات (صاحب الصيدلية ١٠/١٢):
--   * بيع واحد متدخل شراء على أكتر من مسلسل بقى كارت واحد. البنت بتعتمده «مطابق» أو بتسجّل عليه مشكلة مرة واحدة
--     (dawaa_cs_transfer_split_save_v2). النسخة v1 كانت بتحفظ «مطابق» بس.
--   * المشكلة بتتسجل خطأ واحد على آخر مسلسل اتدخل، لأنه هو الدخلة الزيادة.
--   * «الفاتورة اتدخلت شراء على مرتين» (split_entry) عليها خصم زي الكمية وسعر البيع.

create or replace function public.dawaa_cs_transfer_split_save_v2(p_purchases jsonb, p_sale_invoice text,
  p_note text default null, p_status text default 'ok', p_problems text[] default '{}')
returns jsonb language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_name text := coalesce(nullif(btrim(a.name), ''), a.username);
  v_day date := (now() at time zone 'Africa/Cairo')::date;
  v_sale text := nullif(btrim(p_sale_invoice), '');
  v_problems text[] := case when p_status = 'ok' then '{}' else coalesce(p_problems, '{}') end;
  v_branch text;
  v_sale_branch text;
  b record;
  x jsonb;
  i public.purchase_review_invoices;
  v_last public.purchase_review_invoices;
  v_keys text[] := '{}';
  v_serials text[] := '{}';
  v_net numeric := 0;
  v_ref text;
  v_before jsonb;
begin
  if p_status not in ('ok', 'problem') then raise exception 'invalid_status'; end if;
  if p_status = 'problem' and coalesce(array_length(v_problems, 1), 0) = 0 then raise exception 'no_problem'; end if;
  if v_sale is null or jsonb_typeof(p_purchases) <> 'array' or jsonb_array_length(p_purchases) < 2
     or jsonb_array_length(p_purchases) > 4 then
    raise exception 'pair_required';
  end if;
  for x in select * from jsonb_array_elements(p_purchases) loop
    select * into i from public.purchase_review_invoices where store = x->>'store' and serial = x->>'serial';
    if not found or not public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name) then
      raise exception 'unknown_invoice';
    end if;
    if v_branch is null then
      select * into b from public.dawaa_cs_morning_branch_v1(a.id, i.branch, v_day);
      v_branch := b.branch;
    end if;
    if i.branch <> v_branch then raise exception 'not_your_branch'; end if;
    v_keys := v_keys || (i.store || '|' || i.serial);
    v_serials := v_serials || i.serial;
    v_net := v_net + coalesce(i.net, 0);
    if v_last.serial is null or i.invoice_at > v_last.invoice_at then v_last := i; end if;
  end loop;
  v_sale_branch := public.dawaa_cs_other_branch_v1(v_branch);
  if not exists (select 1 from public.sales_invoices where branch = v_sale_branch and invoice_number = v_sale) then
    raise exception 'unknown_sale';
  end if;

  -- البيع ده كان متسجل لوحده أو مع فواتير شراء تانية: يتفك من هناك.
  delete from public.cs_transfer_checks
  where sale_branch = v_sale_branch and sale_invoice = v_sale
    and (purchase_serial is null or not ((purchase_store || '|' || purchase_serial) = any (v_keys)));
  delete from public.cs_purchase_doctor_errors
  where kind = 'transfer' and ref = 'sale|' || v_sale_branch || '|' || v_sale and decision = 'pending';

  for x in select * from jsonb_array_elements(p_purchases) loop
    select * into i from public.purchase_review_invoices where store = x->>'store' and serial = x->>'serial';
    v_ref := i.store || '|' || i.serial;
    select to_jsonb(c) into v_before from public.cs_transfer_checks c where c.purchase_store = i.store and c.purchase_serial = i.serial;
    insert into public.cs_transfer_checks as c (receiving_branch, purchase_store, purchase_serial, sale_branch, sale_invoice,
      status, problems, note, checked_by, checked_by_name, checked_at)
    values (v_branch, i.store, i.serial, v_sale_branch, v_sale, p_status, v_problems, nullif(btrim(p_note), ''), a.id, v_name, now())
    on conflict (purchase_store, purchase_serial) where purchase_serial is not null do update
      set sale_invoice = excluded.sale_invoice, extra_sales = '{}', status = excluded.status, problems = excluded.problems,
          note = excluded.note, checked_by = excluded.checked_by, checked_by_name = excluded.checked_by_name, checked_at = now();
    insert into public.cs_purchase_check_log (kind, ref, before, after, by_id, by_name)
    values ('transfer', v_ref, v_before,
            jsonb_build_object('status', p_status, 'problems', to_jsonb(v_problems), 'sale_invoice', v_sale, 'note', p_note,
                               'split_with', to_jsonb(v_keys)),
            a.id, v_name);
    -- الخطأ بيتسجل مرة واحدة على آخر مسلسل، فأي خطأ مفتوح على الباقيين يتشال.
    if i.serial <> v_last.serial or v_last.store <> i.store then
      delete from public.cs_purchase_doctor_errors where kind = 'transfer' and ref = v_ref and decision = 'pending';
    end if;
  end loop;

  perform public.dawaa_cs_record_doctor_error_v1('transfer', v_last.store || '|' || v_last.serial, v_branch,
    v_last.invoice_day,
    'تحويل · بيع ' || v_sale_branch || ' ' || v_sale || ' · متدخل شراء على المسلسلات ' || array_to_string(v_serials, ' و'),
    v_net, v_last.entered_by, public.dawaa_cs_purchase_registrar_v1(v_last.branch, v_last.serial, v_last.entered_by),
    v_problems, p_note, a.id, v_name);
  return jsonb_build_object('ok', true, 'saved', array_length(v_keys, 1));
end;
$$;
revoke all on function public.dawaa_cs_transfer_split_save_v2(jsonb, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.dawaa_cs_transfer_split_save_v2(jsonb, text, text, text, text[]) to anon, authenticated;

-- الخصم: الكمية وسعر البيع والدخول على مرتين (نفس دالة 20261210180000 بالمشكلة الزيادة).
create or replace function public.dawaa_cs_doctor_error_decide_v5(p_id uuid, p_outcome text, p_staff_id uuid default null,
  p_note text default null, p_amount numeric default null)
returns jsonb language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_amount constant numeric := 50;
  v_actor uuid := public.purchase_review_actor_v1();
  v_account public.staff_accounts;
  v_by text;
  e public.cs_purchase_doctor_errors;
  v_target public.staff;
  v_label text;
  v_review public.purchase_invoice_entry_reviews;
  v_problem_labels text;
begin
  select * into v_account from public.staff_accounts where id = v_actor;
  v_by := coalesce(nullif(btrim(v_account.staff_name), ''), nullif(btrim(v_account.name), ''), v_account.username);
  select * into e from public.cs_purchase_doctor_errors where id = p_id for update;
  if not found then raise exception 'unknown_invoice'; end if;
  if e.decision <> 'pending' then raise exception 'already_decided'; end if;

  if p_outcome = 'dismissed' then
    update public.cs_purchase_doctor_errors
       set decision = 'dismissed', outcome = 'dismissed', decided_by = v_actor, decided_by_name = v_by, decided_at = now(),
           decision_note = nullif(btrim(p_note), '')
     where id = p_id;
    return jsonb_build_object('ok', true);
  end if;

  if not (e.problems && array['qty', 'sale_price', 'split_entry']) then raise exception 'quantity_or_sale_price_only'; end if;
  if p_outcome is null or p_outcome not in ('mixup_unregistered', 'negligence', 'customer_problem') then
    raise exception 'invalid_outcome';
  end if;
  select * into v_target from public.staff where id = p_staff_id and coalesce(active, false);
  if not found then raise exception 'unknown_staff'; end if;

  v_label := case p_outcome
    when 'mixup_unregistered' then 'لغبطة أو عدم تسجيل فاتورة'
    when 'negligence' then 'إهمال في إدخال فاتورة'
    when 'customer_problem' then 'خطأ إدخال فاتورة سبب مشكلة مع عميل' end;
  select string_agg(case k
      when 'qty' then 'فرق كمية'
      when 'sale_price' then 'سعر البيع مش متراجع'
      when 'split_entry' then 'اتدخلت شراء على مرتين'
      when 'price' then 'سعر الشراء'
      when 'serial' then 'المسلسل'
      when 'value' then 'الإجمالي'
      else k end, '، ')
    into v_problem_labels
    from unnest(e.problems) k;

  insert into public.purchase_invoice_entry_reviews (staff_id, branch, invoice_reference, outcome, points,
    reviewed_by_staff_id, reviewed_by_name, notes, review_date)
  values (v_target.id, coalesce(e.branch, v_target.branch), e.invoice_label, p_outcome, 0,
    public.dawaa_current_staff_subject_uuid_v1(), v_by,
    nullif(btrim(concat_ws(' — ', e.note, nullif(btrim(p_note), ''))), ''), coalesce(e.invoice_day, current_date))
  returning * into v_review;

  insert into public.employee_transactions (
    staff_id, employee_id, employee_name, type, title, reason, amount, points, points_delta,
    source, source_id, transaction_date, created_at, description, month_cycle, branch,
    status, category, employee_visible, created_by, metadata)
  values (
    v_target.id, v_target.id, v_target.name, 'penalty', v_label, v_label, v_amount, 0, 0,
    'purchase_invoice_entry_review', v_review.id, coalesce(e.invoice_day, current_date), now(),
    concat_ws(' — ', e.invoice_label, nullif(v_problem_labels, ''), nullif(btrim(p_note), '')),
    public.dawaa_current_points_cycle_label_v1(), v_review.branch, 'active', 'دقة إدخال الفواتير', true, v_by, jsonb_build_object('invoice_error_id', e.id));

  update public.cs_purchase_doctor_errors
     set decision = 'deducted', outcome = p_outcome, points = null, registrar_staff_id = e.responsible_staff_id, responsible_staff_id = v_target.id,
         decided_by = v_actor, decided_by_name = v_by, decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_id;
  return jsonb_build_object('ok', true, 'amount', v_amount);
end;
$$;
revoke all on function public.dawaa_cs_doctor_error_decide_v5(uuid, text, uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_error_decide_v5(uuid, text, uuid, text, numeric) to anon, authenticated;
