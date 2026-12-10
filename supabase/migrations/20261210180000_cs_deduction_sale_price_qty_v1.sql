-- قاعدة الخصم الجديدة على أخطاء تسجيل الفواتير (قرار صاحب الصيدلية ١٠/١٢):
--   * الخصم على حاجتين بس: فرق الكمية (qty، ومنها الفاتورة اللي اتدخلت على مرتين) وسعر البيع اللي ماتراجعش
--     على الفاتورة (sale_price، مشكلة جديدة في مراجعة الصبح).
--   * المبلغ ثابت ٥٠ ج على كل خطأ. p_amount فاضل في التوقيع عشان النسخة القديمة من الواجهة تفضل شغالة، بس مابقاش بيتقري.
--   * المسلسل والإجمالي وباقي المشاكل بتتسجل للمتابعة وتتجاهل، ومالهاش خصم.
-- نفس الدالة ونفس التوقيع، فمفيش أي تغيير في الصلاحيات أو في ربط الخصم بالمرتبات (20261201120100).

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

  if not (e.problems && array['qty', 'sale_price']) then raise exception 'quantity_or_sale_price_only'; end if;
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
