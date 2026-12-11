-- صفحة اعتماد الخصم أبسط وأدق (طلب صاحب الصيدلية ١١/١٢): الدليل كامل قدام المدير (كل المسلسلات وفواتير البيع، مين سجّل ومين باع)،
-- والخصم مايتسجلش على مرتب اتقفل.
create or replace function public.dawaa_cs_deduction_evidence_v1(e public.cs_purchase_doctor_errors)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_keys text[];
  v_sale_branch text;
  v_sales text[];
  v_refs text[];
  v_near timestamp := e.invoice_day + time '12:00';
begin
  if e.kind <> 'transfer' then return null; end if;
  v_keys := public.dawaa_cs_error_event_keys_v1(e);
  select (array_agg(split_part(k, '|', 2)))[1], array_agg(split_part(k, '|', 3)) into v_sale_branch, v_sales
  from unnest(v_keys) k where k like 'sale|%';
  select array_agg(distinct x.r) into v_refs from (
    select e.ref r where e.ref not like 'sale|%'
    union all
    select c.purchase_store || '|' || c.purchase_serial from public.cs_transfer_checks c
    where c.sale_branch = v_sale_branch and c.purchase_serial is not null
      and (c.sale_invoice = any (v_sales) or c.extra_sales && v_sales)) x;
  select coalesce(array_agg(distinct s), v_sales) into v_sales
  from public.cs_transfer_checks c cross join lateral unnest(array_append(c.extra_sales, c.sale_invoice)) s
  where c.purchase_store || '|' || c.purchase_serial = any (v_refs) and s is not null;
  select coalesce(min(i.invoice_at), v_near) into v_near
  from unnest(v_refs) r join public.purchase_review_invoices i on i.store = split_part(r, '|', 1) and i.serial = split_part(r, '|', 2);

  return jsonb_build_object(
    'purchases', (
      select coalesce(jsonb_agg(jsonb_build_object('serial', i.serial, 'at', i.invoice_at, 'net', i.net, 'name', i.entered_by,
               'staff_id', public.customer_request_resolve_staff_id_v1(i.entered_by),
               'items', (select coalesce(jsonb_agg(jsonb_build_object('code', btrim(l.code), 'name', l.name,
                           'qty', l.qty - coalesce(l.return_qty, 0), 'price', l.buy_price, 'total', l.buy_total, 'sell_price', l.sell_price)
                           order by l.line_no), '[]'::jsonb)
                         from public.purchase_review_invoice_lines l where l.store = i.store and l.serial = i.serial))
             order by i.invoice_at), '[]'::jsonb)
      from unnest(v_refs) r join public.purchase_review_invoices i on i.store = split_part(r, '|', 1) and i.serial = split_part(r, '|', 2)),
    'sales', (
      select coalesce(jsonb_agg(jsonb_build_object('invoice', s.invoice_number, 'at', s.sold_at, 'net', s.net, 'name', s.seller,
               'staff_id', public.customer_request_resolve_staff_id_v1(s.seller),
               'items', (select coalesce(jsonb_agg(jsonb_build_object('code', btrim(it.product_code), 'name', it.product_name,
                           'qty', it.quantity, 'price', it.unit_price, 'total', coalesce(it.line_total, 0)) order by it.line_no), '[]'::jsonb)
                         from public.sales_invoice_items_v21 it where it.invoice_id = s.id))
             order by s.sold_at), '[]'::jsonb)
      from (select distinct on (x.invoice_number) x.id, x.invoice_number, coalesce(x.net_amount, x.total_amount) net,
                   coalesce(x.normalized_seller_name, x.seller_name) seller,
                   (coalesce(x.invoice_datetime, x.invoice_date) at time zone 'UTC') sold_at
            from public.sales_invoices x
            where x.branch = v_sale_branch and x.invoice_number = any (v_sales)
              and btrim(x.customer_code) = public.dawaa_cs_transfer_customer_code_v1(public.dawaa_cs_other_branch_v1(v_sale_branch))
              and abs(extract(epoch from v_near - (coalesce(x.invoice_datetime, x.invoice_date) at time zone 'UTC'))) <= 7 * 86400
            order by x.invoice_number, abs(extract(epoch from v_near - (coalesce(x.invoice_datetime, x.invoice_date) at time zone 'UTC')))) s));
end;
$function$;
revoke all on function public.dawaa_cs_deduction_evidence_v1(public.cs_purchase_doctor_errors) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.dawaa_cs_doctor_error_decide_v5(p_id uuid, p_outcome text, p_staff_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text, p_amount numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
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
  v_block text;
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
  -- قرار خصم واحد في المرة، عشان اتنين مايعتمدوش نفس الغلطة في نفس اللحظة.
  perform pg_advisory_xact_lock(hashtextextended('cs_invoice_deduction', 0));
  v_block := public.dawaa_cs_deduction_block_v1(e);
  if v_block is not null then raise exception '%', v_block; end if;
  select * into v_target from public.staff where id = p_staff_id and coalesce(active, false);
  if not found then raise exception 'unknown_staff'; end if;
  -- مرتب الدورة اتقفل: الخصم مش هينزل فيه، فمايتسجلش كأنه اتنفذ.
  if exists (select 1 from public.payroll_finalized_snapshots_v2 f
             where f.staff_id = v_target.id and f.month_cycle = public.dawaa_current_points_cycle_label_v1()) then
    raise exception 'payroll_closed';
  end if;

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
     set decision = 'deducted', outcome = p_outcome, points = null, event_keys = public.dawaa_cs_error_event_keys_v1(e), registrar_staff_id = e.responsible_staff_id, responsible_staff_id = v_target.id,
         decided_by = v_actor, decided_by_name = v_by, decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = p_id;
  return jsonb_build_object('ok', true, 'amount', v_amount);
end;
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_doctor_errors_v5(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  report jsonb := public.dawaa_cs_doctor_errors_v4(p_from, p_to);
begin
  return jsonb_set(report, '{rows}', (
    select coalesce(jsonb_agg(r.row || jsonb_build_object('deduction_amount', t.amount, 'deduction_block', b.block, 'evidence', b.evidence) order by r.ordinality), '[]')
    from jsonb_array_elements(report->'rows') with ordinality r(row, ordinality)
    left join lateral (
      select et.amount from public.employee_transactions et
      where et.source = 'purchase_invoice_entry_review' and et.amount > 0
        and et.status in ('active', 'approved')
        and et.metadata->>'invoice_error_id' = r.row->>'id'
      order by et.created_at desc, et.id desc limit 1
    ) t on r.row->>'decision' = 'deducted'
    left join lateral (
      select public.dawaa_cs_deduction_block_v1(e) block, public.dawaa_cs_deduction_evidence_v1(e) evidence from public.cs_purchase_doctor_errors e
      where e.id = (r.row->>'id')::uuid
    ) b on r.row->>'decision' = 'pending' and r.row->'problems' ?| array['qty', 'sale_price', 'split_entry']
  ));
end;
$function$;

-- الخصم مايبقاش مؤكد لو الصنف اللي فيه فرق متسجل قريب (٧٢ ساعة) على فاتورة تانية مش مربوطة، أو على مورد غلط.
create or replace function public.dawaa_cs_deduction_block_v1(e public.cs_purchase_doctor_errors)
 returns text
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_keys text[] := public.dawaa_cs_error_event_keys_v1(e);
  v_fix jsonb;
  v_sale_branch text;
  v_branch text;
  v_sales text[];
  v_refs text[];
  v_sale_ids text[];
  v_from timestamp;
  v_to timestamp;
  v_bad text[];
  v_one_side int;
  v_sale_net numeric;
  v_buy_net numeric;
  v_sell numeric;
  v_gaps jsonb;
begin
  if exists (
    select 1 from public.cs_purchase_doctor_errors o
    where o.kind = e.kind and o.id <> e.id and o.decision = 'deducted'
      and (o.event_keys || public.dawaa_cs_error_event_keys_v1(o)) && v_keys
  ) then return 'already_deducted_event'; end if;

  if e.kind = 'purchase' then
    select c.fix into v_fix from public.cs_purchase_checks c
    where c.store = split_part(e.ref, '|', 1) and c.serial = split_part(e.ref, '|', 2);
    if ('qty' = any (e.problems) and jsonb_typeof(v_fix->'quantity_items') = 'array'
        and jsonb_array_length(v_fix->'quantity_items') > 0)
       or ('sale_price' = any (e.problems) and jsonb_typeof(v_fix->'sale_price_items') = 'array'
        and jsonb_array_length(v_fix->'sale_price_items') > 0) then
      return null;
    end if;
    return 'deduction_no_items';
  end if;

  -- التحويل: كل المسلسلات وكل فواتير البيع المربوطة ببعض.
  select (array_agg(split_part(k, '|', 2)))[1], array_agg(split_part(k, '|', 3)) into v_sale_branch, v_sales
  from unnest(v_keys) k where k like 'sale|%';
  if v_sales is null then return 'deduction_not_proven'; end if;
  v_branch := public.dawaa_cs_other_branch_v1(v_sale_branch);
  select array_agg(distinct c.purchase_store || '|' || c.purchase_serial) into v_refs
  from public.cs_transfer_checks c
  where c.sale_branch = v_sale_branch and c.purchase_serial is not null
    and (c.sale_invoice = any (v_sales) or c.extra_sales && v_sales);
  if v_refs is null then return 'deduction_not_proven'; end if;
  select array_agg(distinct s) into v_sales
  from public.cs_transfer_checks c cross join lateral unnest(array_append(c.extra_sales, c.sale_invoice)) s
  where c.purchase_store || '|' || c.purchase_serial = any (v_refs) and s is not null;
  select min(i.invoice_at), max(i.invoice_at), sum(i.net) into v_from, v_to, v_buy_net
  from public.purchase_review_invoices i join unnest(v_refs) r on i.store = split_part(r, '|', 1) and i.serial = split_part(r, '|', 2);

  select array_agg(x.id), sum(x.net) into v_sale_ids, v_sale_net
  from (select distinct on (s.invoice_number) s.id::text id, coalesce(s.net_amount, s.total_amount) net
        from public.sales_invoices s
        where s.branch = v_sale_branch and s.invoice_number = any (v_sales)
          and btrim(s.customer_code) = public.dawaa_cs_transfer_customer_code_v1(v_branch)
          and (coalesce(s.invoice_datetime, s.invoice_date) at time zone 'UTC') between v_from - interval '7 days' and v_to + interval '7 days'
        order by s.invoice_number, abs(extract(epoch from v_from - (coalesce(s.invoice_datetime, s.invoice_date) at time zone 'UTC')))) x;
  -- أي ناحية أصنافها ناقصة: مفيش حاجة تثبت الفرق.
  if coalesce(cardinality(v_sale_ids), 0) < cardinality(v_sales)
     or exists (select 1 from unnest(v_sale_ids) t(id) where not exists (
          select 1 from public.sales_invoice_items_v21 it where it.invoice_id = t.id))
     or exists (select 1 from unnest(v_refs) r where not exists (
          select 1 from public.purchase_review_invoice_lines l
          where l.store = split_part(r, '|', 1) and l.serial = split_part(r, '|', 2))) then
    return 'deduction_not_proven';
  end if;

  -- «اتدخلت على مسلسلين»: كل أصناف كل مسلسل من البيع نفسه.
  if 'split_entry' = any (e.problems) and cardinality(v_refs) > 1 and not exists (
      select 1 from unnest(v_refs) r join public.purchase_review_invoice_lines l
        on l.store = split_part(r, '|', 1) and l.serial = split_part(r, '|', 2)
      where not exists (select 1 from public.sales_invoice_items_v21 it
                        where it.invoice_id = any (v_sale_ids) and btrim(it.product_code) = btrim(l.code))) then
    return null;
  end if;
  if not ('qty' = any (e.problems)) then return 'deduction_not_proven'; end if;

  with b as (
    select btrim(l.code) code, sum(l.qty - coalesce(l.return_qty, 0)) q, max(l.sell_price) sp, sum(l.qty * l.sell_price) sv
    from unnest(v_refs) r join public.purchase_review_invoice_lines l
      on l.store = split_part(r, '|', 1) and l.serial = split_part(r, '|', 2) group by 1
  ), s as (
    select btrim(it.product_code) code, sum(it.quantity) q, sum(coalesce(nullif(it.line_total, 0), it.unit_price)) v
    from public.sales_invoice_items_v21 it where it.invoice_id = any (v_sale_ids) group by 1
  ), d as (
    select coalesce(b.code, s.code) code, b.code is null or s.code is null one_side, abs(coalesce(s.q, 0) - coalesce(b.q, 0)) gap
    from b full join s using (code)
    where b.code is null or s.code is null
       or not (abs(s.q - b.q) < 0.001
               or ((s.q <> round(s.q) or b.q <> round(b.q) or s.q > b.q) and b.sp > 0 and abs(s.v / b.sp - b.q) <= 0.015))
  )
  select (select array_agg(code) from d), (select count(*) from d where one_side), (select sum(sv) from b),
    (select jsonb_object_agg(code, gap) from d)
    into v_bad, v_one_side, v_sell, v_gaps;
  if v_bad is null then return 'deduction_not_proven'; end if;
  -- الفلوس متطابقة: فرق وحدة (شريط/علبة) مش فرق كمية.
  if v_one_side = 0 and (abs(v_buy_net - v_sale_net) <= 1 or abs(v_sell - v_sale_net) <= 1) then
    return 'deduction_not_proven';
  end if;
  -- مرتجع على صنف من اللي فيهم فرق.
  if exists (select 1 from unnest(v_refs) r join public.purchase_review_invoice_lines l
               on l.store = split_part(r, '|', 1) and l.serial = split_part(r, '|', 2)
             where btrim(l.code) = any (v_bad) and coalesce(l.return_qty, 0) > 0)
     or exists (select 1 from public.sales_invoice_items_v21 it
                where it.invoice_id = any (v_sale_ids) and btrim(it.product_code) = any (v_bad)
                  and coalesce(public.dawaa_cs_sale_line_returned_v1(it.raw_data), 0) > 0) then
    return 'deduction_not_proven';
  end if;
  -- شراء أو بيع تاني قريب لنفس الصنف ومش مربوط: الفرق ممكن يكون تبعه.
  if exists (select 1 from public.purchase_review_invoices i join public.purchase_review_invoice_lines l using (store, serial)
             where i.branch = v_branch and i.invoice_at between v_from - interval '72 hours' and v_to + interval '72 hours'
               -- تحويل مش مربوط، أو متسجل على مورد غلط بنفس الكمية الناقصة.
               and (public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name)
                    or abs(l.qty - (v_gaps->>btrim(l.code))::numeric) < 0.001)
               and btrim(l.code) = any (v_bad) and not (i.store || '|' || i.serial = any (v_refs))
               and not exists (select 1 from public.cs_transfer_checks c where c.purchase_store = i.store
                               and c.purchase_serial = i.serial and c.sale_invoice is not null and c.status = 'ok'))
     or exists (select 1 from public.sales_invoices s join public.sales_invoice_items_v21 it on it.invoice_id = s.id::text
                where s.branch = v_sale_branch and btrim(s.customer_code) = public.dawaa_cs_transfer_customer_code_v1(v_branch)
                  and s.invoice_date >= ((v_from - interval '5 days') at time zone 'UTC')
                  and s.invoice_date < ((v_to + interval '5 days') at time zone 'UTC')
                  and (coalesce(s.invoice_datetime, s.invoice_date) at time zone 'UTC')
                      between v_from - interval '72 hours' and v_to + interval '72 hours'
                  and btrim(it.product_code) = any (v_bad) and not (s.id::text = any (v_sale_ids))
                  and not exists (select 1 from public.cs_transfer_checks c where c.sale_branch = v_sale_branch
                                  and c.purchase_serial is not null
                                  and (c.sale_invoice = s.invoice_number or s.invoice_number = any (c.extra_sales)))) then
    return 'deduction_not_proven';
  end if;
  return null;
end;
$function$;

notify pgrst, 'reload schema';
