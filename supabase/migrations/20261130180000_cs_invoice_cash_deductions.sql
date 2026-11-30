create or replace function public.dawaa_cs_doctor_error_decide_v5(p_id uuid, p_outcome text, p_staff_id uuid default null,
  p_note text default null, p_amount numeric default null)
returns jsonb language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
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

  if not ('qty' = any(e.problems)) then raise exception 'quantity_deduction_only'; end if;
  if p_amount is null or p_amount not in (25, 50, 100) then raise exception 'invalid_amount'; end if;
  if p_outcome is null or p_outcome not in ('mixup_unregistered', 'negligence', 'customer_problem') then
    raise exception 'invalid_outcome';
  end if;
  select * into v_target from public.staff where id = p_staff_id and coalesce(active, false);
  if not found then raise exception 'unknown_staff'; end if;

  v_label := case p_outcome
    when 'mixup_unregistered' then 'لغبطة أو عدم تسجيل فاتورة'
    when 'negligence' then 'إهمال في إدخال فاتورة'
    when 'customer_problem' then 'خطأ إدخال فاتورة سبب مشكلة مع عميل' end;
  v_problem_labels := array_to_string(e.problems, '، ');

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
    v_target.id, v_target.id, v_target.name, 'penalty', v_label, v_label, p_amount, 0, 0,
    'purchase_invoice_entry_review', v_review.id, coalesce(e.invoice_day, current_date), now(),
    concat_ws(' — ', e.invoice_label, nullif(v_problem_labels, ''), nullif(btrim(p_note), '')),
    public.dawaa_current_points_cycle_label_v1(), v_review.branch, 'active', 'دقة إدخال الفواتير', true, v_by, jsonb_build_object('invoice_error_id', e.id));

  update public.cs_purchase_doctor_errors
     set decision = 'deducted', outcome = p_outcome, points = null, registrar_staff_id = e.responsible_staff_id, responsible_staff_id = v_target.id,
         decided_by = v_actor, decided_by_name = v_by, decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_id;
  return jsonb_build_object('ok', true, 'amount', p_amount);
end;
$$;
revoke all on function public.dawaa_cs_doctor_error_decide_v5(uuid, text, uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_error_decide_v5(uuid, text, uuid, text, numeric) to anon, authenticated;

create or replace function public.dawaa_cs_doctor_errors_v5(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog as $$
declare
  report jsonb := public.dawaa_cs_doctor_errors_v4(p_from, p_to);
begin
  return jsonb_set(report, '{rows}', (
    select coalesce(jsonb_agg(r.row || jsonb_build_object('deduction_amount', t.amount) order by r.ordinality), '[]')
    from jsonb_array_elements(report->'rows') with ordinality r(row, ordinality)
    left join lateral (
      select et.amount from public.employee_transactions et
      where et.source = 'purchase_invoice_entry_review' and et.amount > 0
        and et.status in ('active', 'approved')
        and et.metadata->>'invoice_error_id' = r.row->>'id'
      order by et.created_at desc, et.id desc limit 1
    ) t on r.row->>'decision' = 'deducted'
  ));
end;
$$;
revoke all on function public.dawaa_cs_doctor_errors_v5(date, date) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_errors_v5(date, date) to anon, authenticated;
