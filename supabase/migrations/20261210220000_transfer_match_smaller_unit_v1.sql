-- الاعتماد التلقائي للتحويلات (dawaa_transfer_match_v1) بقى يفهم البيع بالوحدة الأصغر حتى لو الرقمين صحاح:
-- ٢٠ قرص بـ ١٠٠ ج قصاد علبة بسعر بيع ١٠٠ ج نفس الكمية (قيمة البيع ÷ سعر بيع العلبة = كمية الشراء).
-- قبل كده التحويل ده كان بيتحسب «كمية مختلفة» لأن الاتنين أرقام صحيحة. عدد أقل من الشراء بأرقام صحيحة لسه كمية مختلفة.
-- نفس التعريف الحي بالظبط، والتغيير الوحيد في شرط الوحدة.

CREATE OR REPLACE FUNCTION public.dawaa_transfer_match_v1(p_from timestamp without time zone, p_to timestamp without time zone)
 RETURNS TABLE(store text, serial text, branch text, sale_branch text, invoice_at timestamp without time zone, net numeric, entered_by text, saved text, saved_by text, status text, how text, sale_invoice text, sale_invoices text[], sale_net numeric, sale_seller text, qty_bad bigint)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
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
                   or ((c.sq <> round(c.sq) or a.pq <> round(a.pq) or c.sq > a.pq) and a.sp > 0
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
      when q.how in ('single', 'multi') and exists (
             select 1 from tq2 o
             where (o.store, o.serial) <> (q.store, q.serial) and o.sale_branch = q.sale_branch
               and o.how in ('single', 'multi') and o.sale_list && q.sale_list) then 'dup_purchase'
      else 'matched'
    end,
    q.how,
    coalesce(array_to_string(q.sale_list, ' + '), q.single_invoice),
    q.sale_list, q.s_net, q.single_seller, q.qb
  from tq2 q;
$function$
;
