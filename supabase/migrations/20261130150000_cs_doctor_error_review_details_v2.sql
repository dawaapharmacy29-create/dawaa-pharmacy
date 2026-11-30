-- Compare recorded invoice reviews and allow managers to choose the deduction points.
create or replace function public.dawaa_cs_doctor_errors_v2(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
declare
  v_actor uuid := public.purchase_review_actor_v1();
  v_to date := coalesce(p_to, (now() at time zone 'Africa/Cairo')::date);
  v_from date := coalesce(p_from, v_to - 30);
begin
  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', e.id, 'kind', e.kind, 'branch', e.branch, 'day', e.invoice_day, 'label', e.invoice_label, 'net', e.net,
               'responsible', coalesce(st.name, e.responsible_name), 'responsible_staff_id', e.responsible_staff_id,
               'problems', to_jsonb(e.problems), 'note', e.note, 'reported_by', e.reported_by_name, 'reported_at', e.reported_at,
               'review_before', case when e.kind = 'purchase' then
                 jsonb_build_object('store', split_part(e.ref, '|', 1), 'serial', split_part(e.ref, '|', 2))
                 || coalesce(original.after->'invoice', '{}'::jsonb)
               end, 'check_before', latest.before,
               'check_after', latest.after, 'check_by', latest.by_name, 'check_at', latest.at,
               'decision', e.decision, 'outcome', e.outcome, 'points', e.points, 'decided_by', e.decided_by_name,
               'decided_at', e.decided_at, 'decision_note', e.decision_note)
             order by e.invoice_day desc, e.reported_at desc), '[]'::jsonb)
      from public.cs_purchase_doctor_errors e
      left join public.staff st on st.id = e.responsible_staff_id
      left join lateral (
        select l.after from public.cs_purchase_check_log l
        where l.kind = e.kind and l.ref = e.ref and l.at <= e.reported_at and l.after ? 'invoice'
        order by l.at desc, l.id desc limit 1
      ) original on e.kind = 'purchase'
      left join lateral (
        select l.before, l.after, l.by_name, l.at from public.cs_purchase_check_log l
        where l.kind = e.kind and l.ref = e.ref and l.after ? 'status'
        order by l.at desc, l.id desc limit 1
      ) latest on true
      where e.invoice_day between v_from and v_to),
    'staff', (
      select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'branch', st.branch) order by st.name), '[]'::jsonb)
      from public.staff st where coalesce(st.active, false))
  );
end;
$$;
revoke all on function public.dawaa_cs_doctor_errors_v2(date, date) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_errors_v2(date, date) to anon, authenticated;

create or replace function public.dawaa_cs_doctor_error_decide_v2(p_id uuid, p_outcome text, p_staff_id uuid default null,
  p_note text default null, p_points numeric default null)
returns jsonb language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_actor uuid := public.purchase_review_actor_v1();
  v_account public.staff_accounts;
  v_by text;
  e public.cs_purchase_doctor_errors;
  v_target public.staff;
  v_points numeric;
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

  v_points := public.purchase_invoice_review_points_v1(p_outcome);
  if v_points is null or v_points >= 0 then raise exception 'invalid_outcome'; end if;
  if p_points is not null then
    if p_points not in (1, 2, 3, 4) then raise exception 'invalid_points'; end if;
    v_points := -p_points;
  end if;
  select * into v_target from public.staff where id = coalesce(p_staff_id, e.responsible_staff_id) and coalesce(active, false);
  if not found then raise exception 'unknown_staff'; end if;

  v_label := case p_outcome
    when 'mixup_unregistered' then 'لغبطة أو عدم تسجيل فاتورة'
    when 'negligence' then 'إهمال في إدخال فاتورة'
    when 'customer_problem' then 'خطأ إدخال فاتورة سبب مشكلة مع عميل' end;
  v_problem_labels := array_to_string(e.problems, '، ');

  insert into public.purchase_invoice_entry_reviews (staff_id, branch, invoice_reference, outcome, points,
    reviewed_by_staff_id, reviewed_by_name, notes, review_date)
  values (v_target.id, coalesce(e.branch, v_target.branch), e.invoice_label, p_outcome, v_points,
    public.dawaa_current_staff_subject_uuid_v1(), v_by,
    nullif(btrim(concat_ws(' — ', e.note, nullif(btrim(p_note), ''))), ''), coalesce(e.invoice_day, current_date))
  returning * into v_review;

  insert into public.employee_transactions (
    staff_id, employee_id, employee_name, type, title, reason, amount, points, points_delta,
    source, source_id, transaction_date, created_at, description, month_cycle, branch,
    status, category, employee_visible, created_by)
  values (
    v_target.id, v_target.id, v_target.name, 'penalty', v_label, v_label, 0, abs(v_points), v_points,
    'purchase_invoice_entry_review', v_review.id, coalesce(e.invoice_day, current_date), now(),
    concat_ws(' — ', e.invoice_label, nullif(v_problem_labels, ''), nullif(btrim(p_note), '')),
    public.dawaa_current_points_cycle_label_v1(), v_review.branch, 'active', 'دقة إدخال الفواتير', true, v_by);

  update public.cs_purchase_doctor_errors
     set decision = 'deducted', outcome = p_outcome, points = v_points, responsible_staff_id = v_target.id,
         decided_by = v_actor, decided_by_name = v_by, decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_id;
  return jsonb_build_object('ok', true, 'points', v_points);
end;
$$;
revoke all on function public.dawaa_cs_doctor_error_decide_v2(uuid, text, uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_error_decide_v2(uuid, text, uuid, text, numeric) to anon, authenticated;
