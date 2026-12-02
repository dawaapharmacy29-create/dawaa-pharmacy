-- الاعتماد التلقائي للتحويلات المطابقة.
-- ١) dawaa_transfer_match_v1: مطابقة التحويلات في فترة (نفس قواعد تقرير المشاكل اليومي) في دالة واحدة،
--    عشان التقرير والاعتماد التلقائي مايختلفوش أبدًا.
-- ٢) dawaa_cs_transfer_auto_approve_v1: يعتمد التحويل لوحده لو:
--    مطابق (نفس الأصناف والكميات، والفلوس بسعر الشراء أو البيع في حدود ٥٠ ج) على بيع واحد أو كذا بيع،
--    والبيع ده مش مربوط بشراء تاني ومش متسجل عليه أي قرار، والشراء مفيش عليه أي قرار من الفريق.
--    البيع الواحد على كذا شراء مش بيتعمد لوحده لأن الفلوس فيه مش بتتراجع.
--    الاعتماد بيتسجل باسم «تلقائي (السيستم)» وفي سجل المراجعة، والفريق يقدر يغير القرار من «عدّل القرار».
-- ٤) تقرير المشاكل اليومي بيقرا من نفس دالة المطابقة ويعد اللي اتعمد تلقائي.

create or replace function public.dawaa_transfer_match_v1(p_from timestamp, p_to timestamp)
returns table (
  store text, serial text, branch text, sale_branch text, invoice_at timestamp, net numeric, entered_by text,
  saved text, saved_by text, status text, how text, sale_invoice text, sale_invoices text[], sale_net numeric,
  sale_seller text, qty_bad bigint
)
language sql
stable
set search_path to 'public', 'pg_catalog'
as $function$
  with
  pairs as (
    select b.recv, public.dawaa_cs_other_branch_v1(b.recv) sale_branch,
           public.dawaa_cs_transfer_customer_code_v1(b.recv) cust
    from (values ('فرع شكري'), ('فرع الشامي')) b(recv)
  ),
  tp as (
    select i.store, i.serial, i.branch, i.invoice_at, i.net, i.entered_by, p.sale_branch, p.cust,
           c.status saved, c.checked_by_name saved_by,
           (select array_agg(distinct l.code) from public.purchase_review_invoice_lines l
             where l.store = i.store and l.serial = i.serial) codes,
           (select sum(l.qty * l.sell_price) from public.purchase_review_invoice_lines l
             where l.store = i.store and l.serial = i.serial) sell_value,
           (select bool_and(l.sell_price > 0) from public.purchase_review_invoice_lines l
             where l.store = i.store and l.serial = i.serial) has_sell
    from public.purchase_review_invoices i
    join pairs p on p.recv = i.branch
    left join public.cs_transfer_checks c on c.purchase_store = i.store and c.purchase_serial = i.serial
    where i.invoice_at >= p_from and i.invoice_at < p_to
      and public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name)
      and not coalesce((select f.excluded from public.purchase_review_invoice_flags f
                        where f.store = i.store and f.serial = i.serial), false)
  ),
  ts as (
    select s.id, s.branch, s.invoice_number, s.customer_code,
           (coalesce(s.invoice_datetime, s.invoice_date) at time zone 'UTC') sold_at,
           coalesce(s.net_amount, s.total_amount, 0) net,
           coalesce(s.normalized_seller_name, s.seller_name) seller,
           (select array_agg(distinct it.product_code) from public.sales_invoice_items_v21 it
             where it.invoice_id = s.id) codes
    from public.sales_invoices s
    join pairs p on p.sale_branch = s.branch and p.cust = s.customer_code
    where s.invoice_date >= ((p_from - interval '2 days')::date::timestamp at time zone 'UTC')
      and s.invoice_date < ((p_to::date + 3)::timestamp at time zone 'UTC')
  ),
  tm as (
    select p.*,
           b.id single_id, b.invoice_number single_invoice, b.net single_net, b.seller single_seller,
           b.codes single_codes, b.sold_at single_at,
           mu.ids multi_ids, mu.invoices multi_invoices, mu.codes multi_codes
    from tp p
    left join lateral (
      select s.*
      from ts s
      where s.branch = p.sale_branch and s.customer_code = p.cust and p.codes is not null
        and s.sold_at between p.invoice_at - interval '2 days' and p.invoice_at + interval '2 days'
        and s.codes && p.codes
      order by cardinality(array(select unnest(s.codes) intersect select unnest(p.codes))) desc,
               cardinality(s.codes),
               abs(extract(epoch from s.sold_at - p.invoice_at))
      limit 1
    ) b on true
    left join lateral (
      select array_agg(distinct z.id) ids, array_agg(distinct z.invoice_number) invoices,
             array_agg(distinct z.code) codes
      from (select s.id, s.invoice_number, c code
              from ts s cross join unnest(s.codes) c
             where s.branch = p.sale_branch and s.customer_code = p.cust and p.codes is not null
               and s.sold_at between p.invoice_at - interval '1 day' and p.invoice_at + interval '1 day'
               and s.codes <@ p.codes) z
    ) mu on true
  ),
  tk as (
    select m.*,
      case
        when m.single_id is not null and m.single_codes @> m.codes and m.codes @> m.single_codes then 'single'
        when cardinality(m.multi_ids) > 1 and m.multi_codes @> m.codes then 'multi'
        when m.single_id is not null and m.single_codes @> m.codes
             and (select coalesce(array_agg(distinct l2.code), '{}')
                    from public.purchase_review_invoices i2
                    join public.purchase_review_invoice_lines l2 on l2.store = i2.store and l2.serial = i2.serial
                   where i2.branch = m.branch and (i2.store, i2.serial) <> (m.store, m.serial)
                     and i2.invoice_at between m.single_at - interval '2 days' and m.single_at + interval '2 days'
                     and public.dawaa_cs_is_transfer_supplier_v1(i2.branch, i2.supplier_code, i2.supplier_name))
                 || m.codes @> m.single_codes then 'split'
      end how
    from tm m
  ),
  tq as (
    select k.*,
      case k.how when 'multi' then k.multi_ids else array[k.single_id] end sale_ids,
      case k.how when 'multi' then k.multi_invoices
                 when 'single' then array[k.single_invoice]
                 when 'split' then array[k.single_invoice] end sale_list,
      case k.how when 'multi' then (select sum(s.net) from ts s where s.id = any (k.multi_ids)) else k.single_net end s_net
    from tk k
  ),
  tq2 as (
    select q.*,
      (select count(*) from
         (select l.code, sum(l.qty) pq, max(l.sell_price) sp from public.purchase_review_invoice_lines l
           where l.store = q.store and l.serial = q.serial group by 1) a
         join (select it.product_code code, sum(it.quantity) sq,
                      sum(coalesce(it.line_total, it.unit_price)) sv
                 from public.sales_invoice_items_v21 it where it.invoice_id = any (q.sale_ids) group by 1) c
           using (code)
        where not (abs(c.sq - a.pq) < 0.001
                   or ((c.sq <> round(c.sq) or a.pq <> round(a.pq)) and a.sp > 0
                       and abs(c.sv / a.sp - a.pq) <= 0.015))) qb
    from tq q
  )
  select q.store, q.serial, q.branch, q.sale_branch, q.invoice_at, q.net, q.entered_by, q.saved, q.saved_by,
    case
      when q.saved = 'ok' then 'approved'
      when q.saved = 'problem' then 'saved_problem'
      when q.codes is null then 'no_details'
      when q.single_id is null and q.multi_ids is null then 'no_sale'
      when q.how is null then 'partial'
      when q.qb > 0 then 'qty'
      when q.how <> 'split' and q.s_net = 0 then 'sale_zero'
      when q.how <> 'split' and abs(q.net - q.s_net) > 50
           and (not coalesce(q.has_sell, false) or abs(q.sell_value - q.s_net) > 50) then 'money'
      else 'matched'
    end,
    q.how,
    coalesce(array_to_string(q.sale_list, ' + '), q.single_invoice),
    q.sale_list, q.s_net, q.single_seller, q.qb
  from tq2 q;
$function$;

revoke all on function public.dawaa_transfer_match_v1(timestamp, timestamp) from public, anon, authenticated;

create or replace function public.dawaa_cs_transfer_auto_approve_v1(p_day date default null, p_dry_run boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_day date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  v_from timestamp := (v_day - 1) + time '09:00';
  v_to timestamp := v_day + time '09:00';
  v_name constant text := 'تلقائي (السيستم)';
  r record;
  v_done jsonb := '[]'::jsonb;
begin
  for r in
    with m as (select * from public.dawaa_transfer_match_v1(v_from, v_to)),
    cand as (
      select m.* from m
      where m.status = 'matched' and m.how in ('single', 'multi') and m.saved is null
        and cardinality(m.sale_invoices) >= 1
    ),
    -- بيع اختاره أكتر من شراء: مش بيتعمد لوحده.
    taken as (
      select c.sale_branch, s inv, count(*) n
      from cand c cross join unnest(c.sale_invoices) s group by 1, 2
    )
    select c.* from cand c
    where not exists (
      select 1 from unnest(c.sale_invoices) s
      where (select t.n from taken t where t.sale_branch = c.sale_branch and t.inv = s) > 1
         or exists (select 1 from public.cs_transfer_checks x
                     where x.sale_branch = c.sale_branch
                       and (x.sale_invoice = s or s = any (x.extra_sales))))
    order by c.invoice_at
  loop
    if not p_dry_run then
      insert into public.cs_transfer_checks (receiving_branch, purchase_store, purchase_serial, sale_branch,
        sale_invoice, extra_sales, status, problems, note, checked_by, checked_by_name, checked_at)
      values (r.branch, r.store, r.serial, r.sale_branch, r.sale_invoices[1], r.sale_invoices[2:], 'ok', '{}',
        'اعتماد تلقائي: نفس الأصناف والكميات والقيمة', null, v_name, now())
      on conflict (purchase_store, purchase_serial) where purchase_serial is not null do nothing;
      if found then
        insert into public.cs_purchase_check_log (kind, ref, before, after, by_id, by_name)
        values ('transfer', r.store || '|' || r.serial, null,
                jsonb_build_object('status', 'ok', 'problems', '[]'::jsonb, 'sale_invoice', r.sale_invoices[1],
                                   'extra_sales', to_jsonb(r.sale_invoices[2:]), 'note', 'اعتماد تلقائي'),
                null, v_name);
      end if;
    end if;
    v_done := v_done || jsonb_build_object('serial', r.serial, 'branch', r.branch, 'sales', to_jsonb(r.sale_invoices));
  end loop;
  return jsonb_build_object('day', v_day, 'dry_run', p_dry_run, 'approved', jsonb_array_length(v_done), 'items', v_done);
end;
$function$;

revoke all on function public.dawaa_cs_transfer_auto_approve_v1(date, boolean) from public, anon, authenticated;

-- كل ساعة: الفترة اللي بتتجمع النهارده، والتلات فترات اللي قبلها (البيع أو تفاصيل الأصناف ممكن يتأخروا).
create or replace function public.dawaa_cs_transfer_auto_approve_recent_v1()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_out jsonb := '[]'::jsonb;
  d date;
begin
  for d in select generate_series(v_today - 2, v_today + 1, interval '1 day')::date loop
    v_out := v_out || jsonb_build_array(public.dawaa_cs_transfer_auto_approve_v1(d, false) - 'items');
  end loop;
  return v_out;
end;
$function$;

revoke all on function public.dawaa_cs_transfer_auto_approve_recent_v1() from public, anon, authenticated;
