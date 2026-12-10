-- دقة التحويلات والمشتريات وخصم الدكاترة (طلب صاحب الصيدلية ١١/١٢):
-- كل غلطة بخصم واحد، والاسم من ePlus بس، ومفيش خصم غير مؤكد، ورقم بيع غلط مايتقبلش، وتنبيه على التكرار وتغيّر سعر البيع.
-- ١) اسم اللي سجّل: Base44 القديم بيرجّع حد تاني (مسلسل متكرر من مايو، أو اللي راجع مش اللي سجّل)، فالاسم من ePlus بس.
create or replace function public.dawaa_cs_purchase_registrar_v1(p_branch text, p_serial text, p_name text)
 returns uuid
 language sql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
  select public.customer_request_resolve_staff_id_v1(p_name)
$function$;

-- رقم فاتورة المورد من Base44 لازم يكون من نفس الأيام، مش مسلسل قديم بنفس الرقم.
do $do$
declare
  r record;
  v_old constant text := 'x.system_invoice_number = i.serial order by';
  v_n int := 0;
begin
  for r in
    select p.oid, replace(pg_get_functiondef(p.oid), v_old,
      'x.system_invoice_number = i.serial and abs(x.invoice_date - i.invoice_day) <= 7 order by') def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.proname in
      ('dawaa_cs_transfer_day_v1', 'dawaa_cs_transfer_period_v1', 'dawaa_cs_purchase_invoice_json_v1')
      and position(v_old in p.prosrc) > 0
  loop
    execute r.def;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'supplier_invoice_fallback_not_found'; end if;
end $do$;

-- ٢) فاتورة البيع لازم تكون تحويل للفرع التاني وقريبة من تاريخ الشراء.
create or replace function public.dawaa_cs_transfer_sale_v1(p_sale_branch text, p_invoice text, p_near timestamp, p_days int)
 returns public.sales_invoices
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  s public.sales_invoices;
begin
  select * into s from public.sales_invoices x
  where x.branch = p_sale_branch and x.invoice_number = p_invoice
    and btrim(x.customer_code) = public.dawaa_cs_transfer_customer_code_v1(public.dawaa_cs_other_branch_v1(p_sale_branch))
    and abs(extract(epoch from p_near - (coalesce(x.invoice_datetime, x.invoice_date) at time zone 'UTC'))) <= p_days * 86400
  order by abs(extract(epoch from p_near - (coalesce(x.invoice_datetime, x.invoice_date) at time zone 'UTC'))) limit 1;
  if found then return s; end if;
  if exists (select 1 from public.sales_invoices x where x.branch = p_sale_branch and x.invoice_number = p_invoice) then
    raise exception 'not_transfer_sale';
  end if;
  raise exception 'unknown_sale';
end;
$function$;

-- ٣) كل غلطة بخصم واحد: الخطأ بيتعرف بالمسلسل وبكل فواتير البيع المربوطة بيه.
alter table public.cs_purchase_doctor_errors add column if not exists event_keys text[] not null default '{}';

create or replace function public.dawaa_cs_error_event_keys_v1(e public.cs_purchase_doctor_errors)
 returns text[]
 language sql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
  select array[e.ref] || coalesce((
    select array_agg(distinct 'sale|' || c.sale_branch || '|' || s)
    from public.cs_transfer_checks c cross join lateral unnest(array_append(c.extra_sales, c.sale_invoice)) s
    where e.kind = 'transfer' and s is not null and c.purchase_store || '|' || c.purchase_serial = e.ref
  ), '{}')
$function$;

update public.cs_purchase_doctor_errors e set event_keys = public.dawaa_cs_error_event_keys_v1(e) where e.decision = 'deducted';

-- ليه الخصم ده مايتعملش (null = يتعمل).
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
    select coalesce(b.code, s.code) code, b.code is null or s.code is null one_side
    from b full join s using (code)
    where b.code is null or s.code is null
       or not (abs(s.q - b.q) < 0.001
               or ((s.q <> round(s.q) or b.q <> round(b.q) or s.q > b.q) and b.sp > 0 and abs(s.v / b.sp - b.q) <= 0.015))
  )
  select (select array_agg(code) from d), (select count(*) from d where one_side), (select sum(sv) from b)
    into v_bad, v_one_side, v_sell;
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
             where i.branch = v_branch and i.invoice_at between v_from - interval '24 hours' and v_to + interval '24 hours'
               and public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name)
               and btrim(l.code) = any (v_bad) and not (i.store || '|' || i.serial = any (v_refs))
               and not exists (select 1 from public.cs_transfer_checks c where c.purchase_store = i.store
                               and c.purchase_serial = i.serial and c.sale_invoice is not null))
     or exists (select 1 from public.sales_invoices s join public.sales_invoice_items_v21 it on it.invoice_id = s.id::text
                where s.branch = v_sale_branch and btrim(s.customer_code) = public.dawaa_cs_transfer_customer_code_v1(v_branch)
                  and s.invoice_date >= ((v_from - interval '3 days') at time zone 'UTC')
                  and s.invoice_date < ((v_to + interval '3 days') at time zone 'UTC')
                  and (coalesce(s.invoice_datetime, s.invoice_date) at time zone 'UTC')
                      between v_from - interval '24 hours' and v_to + interval '24 hours'
                  and btrim(it.product_code) = any (v_bad) and not (s.id::text = any (v_sale_ids))
                  and not exists (select 1 from public.cs_transfer_checks c where c.sale_branch = v_sale_branch
                                  and c.purchase_serial is not null
                                  and (c.sale_invoice = s.invoice_number or s.invoice_number = any (c.extra_sales)))) then
    return 'deduction_not_proven';
  end if;
  return null;
end;
$function$;

revoke all on function public.dawaa_cs_transfer_sale_v1(text, text, timestamp, int) from public, anon, authenticated;
revoke all on function public.dawaa_cs_error_event_keys_v1(public.cs_purchase_doctor_errors) from public, anon, authenticated;
revoke all on function public.dawaa_cs_deduction_block_v1(public.cs_purchase_doctor_errors) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.dawaa_cs_transfer_check_save_v1(p_purchase_store text, p_purchase_serial text, p_sale_invoice text, p_status text, p_problems text[], p_note text, p_branch text DEFAULT NULL::text, p_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_name text := coalesce(nullif(btrim(a.name), ''), a.username);
  v_day date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  b record;
  v_sale_branch text;
  i public.purchase_review_invoices;
  s public.sales_invoices;
  v_sale text := nullif(btrim(p_sale_invoice), '');
  v_problems text[] := coalesce(p_problems, '{}');
  v_ref text;
  v_before jsonb;
begin
  if p_status not in ('ok', 'problem') then raise exception 'invalid_status'; end if;
  if p_status = 'ok' then v_problems := '{}'; end if;
  if p_status = 'problem' and coalesce(array_length(v_problems, 1), 0) = 0 then raise exception 'no_problem'; end if;
  if nullif(btrim(p_purchase_serial), '') is null and v_sale is null then raise exception 'unknown_invoice'; end if;

  if nullif(btrim(p_purchase_serial), '') is not null then
    select * into i from public.purchase_review_invoices where store = p_purchase_store and serial = p_purchase_serial;
    if not found or not public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name) then
      raise exception 'unknown_invoice';
    end if;
    select * into b from public.dawaa_cs_morning_branch_v1(a.id, i.branch, v_day);
    if b.branch <> i.branch then raise exception 'not_your_branch'; end if;
  else
    select * into b from public.dawaa_cs_morning_branch_v1(a.id, p_branch, v_day);
  end if;
  v_sale_branch := public.dawaa_cs_other_branch_v1(b.branch);

  if v_sale is not null then
    s := public.dawaa_cs_transfer_sale_v1(v_sale_branch, v_sale, coalesce(i.invoice_at, v_day + time '12:00'),
      case when i.serial is null then 31 else 7 end);
  end if;
  if p_status = 'ok' and (i.serial is null or s.invoice_number is null) then raise exception 'pair_required'; end if;

  if i.serial is not null then
    v_ref := i.store || '|' || i.serial;
    select to_jsonb(c) into v_before from public.cs_transfer_checks c where c.purchase_store = i.store and c.purchase_serial = i.serial;
    if v_sale is not null then
      delete from public.cs_transfer_checks
      where sale_branch = v_sale_branch and sale_invoice = v_sale
        and (purchase_serial is null or purchase_store <> i.store or purchase_serial <> i.serial);
      -- البيع اتربط بشراء: خطأ «ملهوش شراء» المفتوح عليه بيتشال، عشان مايتخصمش عليه وعلى الشراء.
      delete from public.cs_purchase_doctor_errors
      where kind = 'transfer' and ref = 'sale|' || v_sale_branch || '|' || v_sale and decision = 'pending';
    end if;
    insert into public.cs_transfer_checks as c (receiving_branch, purchase_store, purchase_serial, sale_branch, sale_invoice,
      status, problems, note, checked_by, checked_by_name, checked_at)
    values (b.branch, i.store, i.serial, v_sale_branch, v_sale, p_status, v_problems, nullif(btrim(p_note), ''), a.id, v_name, now())
    on conflict (purchase_store, purchase_serial) where purchase_serial is not null do update
      set sale_invoice = excluded.sale_invoice, extra_sales = '{}', status = excluded.status, problems = excluded.problems, note = excluded.note,
          checked_by = excluded.checked_by, checked_by_name = excluded.checked_by_name, checked_at = now();
  else
    v_ref := 'sale|' || v_sale_branch || '|' || v_sale;
    select to_jsonb(c) into v_before from public.cs_transfer_checks c where c.sale_branch = v_sale_branch and c.sale_invoice = v_sale
      order by c.purchase_serial nulls last limit 1;
    if v_before ? 'purchase_serial' and v_before->>'purchase_serial' is not null then raise exception 'sale_already_paired'; end if;
    insert into public.cs_transfer_checks as c (receiving_branch, purchase_store, purchase_serial, sale_branch, sale_invoice,
      status, problems, note, checked_by, checked_by_name, checked_at)
    values (b.branch, null, null, v_sale_branch, v_sale, p_status, v_problems, nullif(btrim(p_note), ''), a.id, v_name, now())
    on conflict (sale_branch, sale_invoice) where purchase_serial is null do update
      set status = excluded.status, problems = excluded.problems, note = excluded.note,
          checked_by = excluded.checked_by, checked_by_name = excluded.checked_by_name, checked_at = now();
  end if;

  insert into public.cs_purchase_check_log (kind, ref, before, after, by_id, by_name)
  values ('transfer', v_ref, v_before,
          jsonb_build_object('status', p_status, 'problems', to_jsonb(v_problems), 'sale_invoice', v_sale, 'note', p_note),
          a.id, v_name);

  perform public.dawaa_cs_record_doctor_error_v1('transfer', v_ref, coalesce(i.branch, v_sale_branch),
    coalesce(i.invoice_day, (s.invoice_date at time zone 'Africa/Cairo')::date),
    case when i.serial is not null
         then 'تحويل · ' || i.store || ' · مسلسل ' || i.serial || coalesce(' · بيع ' || v_sale_branch || ' ' || v_sale, '')
         else 'تحويل · بيع ' || v_sale_branch || ' ' || v_sale || ' ملهوش شراء في ' || b.branch end,
    coalesce(i.net, s.net_amount),
    case when i.serial is not null then i.entered_by else coalesce(s.normalized_seller_name, s.seller_name) end,
    case when i.serial is not null then public.dawaa_cs_purchase_registrar_v1(i.branch, i.serial, i.entered_by)
         else coalesce(case when s.staff_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then s.staff_id::uuid end,
                       public.customer_request_resolve_staff_id_v1(coalesce(s.normalized_seller_name, s.seller_name))) end,
    v_problems, p_note, a.id, v_name);
  return jsonb_build_object('ok', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_transfer_split_save_v2(p_purchases jsonb, p_sale_invoice text, p_note text DEFAULT NULL::text, p_status text DEFAULT 'ok'::text, p_problems text[] DEFAULT '{}'::text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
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
  perform public.dawaa_cs_transfer_sale_v1(v_sale_branch, v_sale, v_last.invoice_at, 7);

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
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_transfer_multi_sale_save_v1(p_purchase_store text, p_purchase_serial text, p_sales text[], p_status text DEFAULT 'ok'::text, p_problems text[] DEFAULT '{}'::text[], p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_sales text[] := array(
    select x from (select distinct on (btrim(s)) btrim(s) x, n from unnest(p_sales) with ordinality u(s, n)
                   where nullif(btrim(s), '') is not null order by btrim(s), n) d order by n);
  v_more text[];
  v_sale_branch text;
  v text;
begin
  if coalesce(cardinality(v_sales), 0) < 2 or cardinality(v_sales) > 4 then raise exception 'pair_required'; end if;
  v_more := v_sales[2:];
  perform public.dawaa_cs_transfer_check_save_v1(p_purchase_store, p_purchase_serial, v_sales[1], p_status,
    coalesce(p_problems, '{}'), p_note, null, null);
  select c.sale_branch into v_sale_branch from public.cs_transfer_checks c
  where c.purchase_store = p_purchase_store and c.purchase_serial = p_purchase_serial;
  foreach v in array v_more loop
    perform public.dawaa_cs_transfer_sale_v1(v_sale_branch, v,
      (select i.invoice_at from public.purchase_review_invoices i
       where i.store = p_purchase_store and i.serial = p_purchase_serial), 7);
  end loop;
  delete from public.cs_transfer_checks
  where sale_branch = v_sale_branch and purchase_serial is null and sale_invoice = any (v_more);
  delete from public.cs_purchase_doctor_errors
  where kind = 'transfer' and decision = 'pending'
    and ref = any (select 'sale|' || v_sale_branch || '|' || m from unnest(v_more) m);
  update public.cs_transfer_checks
  set extra_sales = array(select e from unnest(extra_sales) e where e <> all (v_sales))
  where sale_branch = v_sale_branch and extra_sales && v_sales
    and not (purchase_store = p_purchase_store and purchase_serial = p_purchase_serial);
  update public.cs_transfer_checks set extra_sales = v_more
  where purchase_store = p_purchase_store and purchase_serial = p_purchase_serial;
  return jsonb_build_object('ok', true);
end;
$function$;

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
    select coalesce(jsonb_agg(r.row || jsonb_build_object('deduction_amount', t.amount, 'deduction_block', b.block) order by r.ordinality), '[]')
    from jsonb_array_elements(report->'rows') with ordinality r(row, ordinality)
    left join lateral (
      select et.amount from public.employee_transactions et
      where et.source = 'purchase_invoice_entry_review' and et.amount > 0
        and et.status in ('active', 'approved')
        and et.metadata->>'invoice_error_id' = r.row->>'id'
      order by et.created_at desc, et.id desc limit 1
    ) t on r.row->>'decision' = 'deducted'
    left join lateral (
      select public.dawaa_cs_deduction_block_v1(e) block from public.cs_purchase_doctor_errors e
      where e.id = (r.row->>'id')::uuid
    ) b on r.row->>'decision' = 'pending' and r.row->'problems' ?| array['qty', 'sale_price', 'split_entry']
  ));
end;
$function$;

-- ٤) تنبيهات المراجعة: فاتورة شكلها متسجلة مرتين، أو سعر بيع اتغيّر عن آخر شراء.
create or replace function public.dawaa_cs_invoice_alerts_v1(p_day date default null, p_branch text default null)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_day date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  v_from timestamp := (v_day - 1) + time '09:00';
  v_to timestamp := v_day + time '09:00';
  b record;
begin
  select * into b from public.dawaa_cs_morning_branch_v1(a.id, p_branch, v_day);
  return (
    with w as materialized (
      select i.*, public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name) transfer
      from public.purchase_review_invoices i
      where i.branch = b.branch and i.invoice_at >= v_from - interval '72 hours' and i.invoice_at < v_to + interval '72 hours'
    ), g as materialized (
      select w.*, x.sig, x.n, c.sale_invoice from w
      join lateral (
        select string_agg(l.code || ':' || l.qty, ',' order by l.code, l.qty) sig, count(*) n,
               bool_and(coalesce(l.return_qty, 0) >= l.qty) returned
        from public.purchase_review_invoice_lines l where l.store = w.store and l.serial = w.serial) x on x.n > 0 and not x.returned
      left join public.cs_transfer_checks c on c.purchase_store = w.store and c.purchase_serial = w.serial
      where w.net > 0
    ), dup as (
      select i.store, i.serial, 'duplicate' kind, 'شكلها متسجلة مرتين: نفس الأصناف والكميات في مسلسل '
             || string_agg(o.serial || coalesce(' (' || o.entered_by || ')', ''), ' و' order by o.invoice_at) msg
      from g i join g o on o.supplier_code = i.supplier_code and o.sig = i.sig and (o.store, o.serial) <> (i.store, i.serial)
        and abs(extract(epoch from o.invoice_at - i.invoice_at)) <= case when i.n > 1 then 72 else 24 end * 3600
        -- كل تحويل متربط ببيع لوحده، أو صنف واحد برقمين مورد مختلفين: فاتورتين فعلًا.
        and not (i.transfer and i.sale_invoice <> o.sale_invoice and i.sale_invoice is not null and o.sale_invoice is not null)
        and not (i.n = 1 and nullif(btrim(i.supplier_invoice_no), '') is not null and nullif(btrim(o.supplier_invoice_no), '') is not null
                 and btrim(i.supplier_invoice_no) <> btrim(o.supplier_invoice_no))
      where i.invoice_at >= v_from and i.invoice_at < v_to
      group by 1, 2
    ), price as (
      select w.store, w.serial, 'sale_price' kind, 'سعر بيع ' || l.name || case when l.sell_price < p.sell_price then ' نزل' else ' زاد' end
             || ' من ' || p.sell_price::float8 || ' إلى ' || l.sell_price::float8 || ': راجعي السعر على الفاتورة' msg
      from w join public.purchase_review_invoice_lines l on l.store = w.store and l.serial = w.serial
      join lateral (
        select l2.sell_price from public.purchase_review_invoice_lines l2
        join public.purchase_review_invoices j on j.store = l2.store and j.serial = l2.serial
        where l2.code = l.code and l2.sell_price > 0 and j.invoice_at < w.invoice_at
          and j.invoice_at > w.invoice_at - interval '120 days'
        order by j.invoice_at desc limit 1) p on true
      where not w.transfer and w.invoice_at >= v_from and w.invoice_at < v_to and l.sell_price > 0
        and (l.sell_price < p.sell_price * 0.97 or l.sell_price > p.sell_price * 1.3)
    )
    select coalesce(jsonb_agg(jsonb_build_object('store', t.store, 'serial', t.serial, 'kind', t.kind, 'text', t.msg)), '[]'::jsonb)
    from (select * from dup union all select * from price) t
  );
end;
$function$;

revoke all on function public.dawaa_cs_invoice_alerts_v1(date, text) from public;
grant execute on function public.dawaa_cs_invoice_alerts_v1(date, text) to anon, authenticated;

-- النسخ القديمة مابتطبقش القواعد دي ومحدش بينده عليها من التطبيق.
do $do$
declare r record;
begin
  for r in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('dawaa_cs_doctor_error_decide_v1', 'dawaa_cs_doctor_error_decide_v2',
      'dawaa_cs_doctor_error_decide_v3', 'dawaa_cs_doctor_error_decide_v4', 'dawaa_cs_transfer_split_save_v1')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $do$;

-- الأسماء المقترحة الغلط على الأخطاء المفتوحة (زي 13143 و13146).
update public.cs_purchase_doctor_errors e
set responsible_staff_id = public.customer_request_resolve_staff_id_v1(e.responsible_name)
where e.decision = 'pending' and e.ref not like 'sale|%'
  and e.responsible_staff_id is distinct from public.customer_request_resolve_staff_id_v1(e.responsible_name);

notify pgrst, 'reload schema';
