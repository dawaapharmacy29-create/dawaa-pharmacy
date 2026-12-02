-- تقرير مشاكل المشتريات والتحويلات اليومي.
-- السيستم بيفحص كل فاتورة دخلت من ٩ الصبح امبارح لـ ٩ الصبح النهارده بنفسه، والفريق يتعامل مع المشاكل بس.
--
-- التحويلات (شراء من الفرع التاني قصاد بيعه هناك لكود الفرع، قبلها أو بعدها بيومين):
--   * بيع واحد بنفس الأصناف، أو كذا بيع أصنافهم مع بعض هي أصناف الشراء، أو بيع واحد على كذا شراء
--     (باقي أصنافه في شراء تحويل تاني قريب) = مطابق.
--   * الكمية مظبوطة حتى لو شريط قصاد كسر علبة (قيمة البيع على سعر العلبة).
--   * الفلوس مظبوطة لو الفرق ٥٠ ج أو أقل بسعر الشراء أو بسعر البيع.
--   * مشاكل: مفيش بيع، أصناف مختلفة، كمية، فلوس، بيع بصفر، بيع من غير شراء، بيع متكرر محتمل.
--   * سعر البيع في سطور فرع شكري متسجل إجمالي السطر والإجمالي فاضي، فقيمة السطر = الإجمالي ولو فاضي السعر.
-- المشتريات العادية: شراء أغلى من البيع، سعر زاد أكتر من ١٠٪ (و٣ ج على الأقل) عن آخر شراء في ٩٠ يوم،
--   إجمالي الفاتورة مش بيساوي أصنافها، رقم فاتورة مورد متكرر، صافي بصفر أو بالسالب.
-- وكمان المشاكل اللي الفريق سجلها ولسه مفتوحة من أيام قبل كده.
-- بيقرا يوم واحد بس، فهو خفيف ومش محتاج جدول ولا job.

create or replace function public.dawaa_purchase_problems_day_v1(p_day date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_day date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  v_from timestamp := (v_day - 1) + time '09:00';
  v_to timestamp := v_day + time '09:00';
  v_out jsonb;
begin
  perform public.purchase_review_actor_v1();

  with
  pairs as (
    select b.recv, public.dawaa_cs_other_branch_v1(b.recv) sale_branch,
           public.dawaa_cs_transfer_customer_code_v1(b.recv) cust
    from (values ('فرع شكري'), ('فرع الشامي')) b(recv)
  ),
  inv as (
    select i.*, public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name) is_transfer
    from public.purchase_review_invoices i
    where i.invoice_at >= v_from and i.invoice_at < v_to
      and not coalesce((select f.excluded from public.purchase_review_invoice_flags f
                        where f.store = i.store and f.serial = i.serial), false)
  ),
  ln as (
    select l.* from public.purchase_review_invoice_lines l
    join inv i on i.store = l.store and i.serial = l.serial
  ),

  -- ── التحويلات ──
  tp as (
    select i.store, i.serial, i.branch, i.invoice_at, i.net, i.entered_by, p.sale_branch, p.cust,
           (select c.status from public.cs_transfer_checks c
             where c.purchase_store = i.store and c.purchase_serial = i.serial) saved,
           (select array_agg(distinct l.code) from ln l where l.store = i.store and l.serial = i.serial) codes,
           (select sum(l.qty * l.sell_price) from ln l where l.store = i.store and l.serial = i.serial) sell_value,
           (select bool_and(l.sell_price > 0) from ln l where l.store = i.store and l.serial = i.serial) has_sell
    from inv i join pairs p on p.recv = i.branch
    where i.is_transfer
  ),
  -- بيع التحويل حوالين الفترة (يومين قبل وبعد).
  ts as (
    select s.id, s.branch, s.invoice_number, s.customer_code,
           (coalesce(s.invoice_datetime, s.invoice_date) at time zone 'UTC') sold_at,
           coalesce(s.net_amount, s.total_amount, 0) net,
           coalesce(s.normalized_seller_name, s.seller_name) seller,
           (select array_agg(distinct it.product_code) from public.sales_invoice_items_v21 it
             where it.invoice_id = s.id) codes
    from public.sales_invoices s
    join pairs p on p.sale_branch = s.branch and p.cust = s.customer_code
    where s.invoice_date >= ((v_from - interval '2 days')::date::timestamp at time zone 'UTC')
      and s.invoice_date < ((v_to::date + 3)::timestamp at time zone 'UTC')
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
    -- كذا بيع أصنافهم كلها من الشراء ده (شراء واحد اتباع على كذا فاتورة).
    left join lateral (
      select array_agg(distinct z.id) ids, string_agg(distinct z.invoice_number, ' + ') invoices,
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
      case k.how when 'multi' then k.multi_invoices else k.single_invoice end sale_invoice,
      case k.how when 'multi' then (select sum(s.net) from ts s where s.id = any (k.multi_ids)) else k.single_net end sale_net
    from tk k
  ),
  tq2 as (
    select q.*,
      (select count(*) from
         (select l.code, sum(l.qty) pq, max(l.sell_price) sp from ln l
           where l.store = q.store and l.serial = q.serial group by 1) a
         join (select it.product_code code, sum(it.quantity) sq,
                      sum(coalesce(it.line_total, it.unit_price)) sv
                 from public.sales_invoice_items_v21 it where it.invoice_id = any (q.sale_ids) group by 1) c
           using (code)
        where not (abs(c.sq - a.pq) < 0.001
                   or ((c.sq <> round(c.sq) or a.pq <> round(a.pq)) and a.sp > 0
                       and abs(c.sv / a.sp - a.pq) <= 0.015))) qty_bad
    from tq q
  ),
  tr as (
    select q.*,
      case
        when q.saved = 'ok' then 'approved'
        when q.saved = 'problem' then 'saved_problem'
        when q.codes is null then 'no_details'
        when q.single_id is null and q.multi_ids is null then 'no_sale'
        when q.how is null then 'partial'
        when q.qty_bad > 0 then 'qty'
        when q.how <> 'split' and q.sale_net = 0 then 'sale_zero'
        when q.how <> 'split' and abs(q.net - q.sale_net) > 50
             and (not coalesce(q.has_sell, false) or abs(q.sell_value - q.sale_net) > 50) then 'money'
        else 'matched'
      end status
    from tq2 q
  ),
  -- بيع اتعمل للفرع ده ومفيش شراء تحويل بأي صنف منه قبله أو بعده بيومين (والمشتريات اترفعت لبعد البيع).
  ts_orphan as (
    select s.*, p.recv
    from ts s join pairs p on p.sale_branch = s.branch and p.cust = s.customer_code
    where s.sold_at >= v_from and s.sold_at < v_to and s.codes is not null
      and not exists (select 1 from public.cs_transfer_checks c
                       where c.sale_branch = s.branch and c.status = 'ok'
                         and (c.sale_invoice = s.invoice_number or s.invoice_number = any (c.extra_sales)))
      and not exists (
        select 1 from public.purchase_review_invoices i2
        join public.purchase_review_invoice_lines l2 on l2.store = i2.store and l2.serial = i2.serial
        where i2.branch = p.recv
          and i2.invoice_at between s.sold_at - interval '2 days' and s.sold_at + interval '2 days'
          and l2.code = any (s.codes))
      and exists (select 1 from public.purchase_review_invoices i3
                   where i3.branch = p.recv
                     and i3.invoice_at >= least(s.sold_at + interval '2 days', v_to - interval '3 hours'))
  ),
  -- نفس أصناف وكميات بيع تاني قبله بأقل من يوم، والأصناف دي اتشرت مرات أقل من مرات البيع.
  ts_dup as (
    select s.*, p.recv, d.invoice_number dup_of
    from ts s join pairs p on p.sale_branch = s.branch and p.cust = s.customer_code
    cross join lateral (
      select d.invoice_number from ts d
      where d.branch = s.branch and d.customer_code = s.customer_code and d.id <> s.id
        and d.sold_at <= s.sold_at and d.sold_at > s.sold_at - interval '1 day'
        and (select array_agg(it.product_code || ':' || it.quantity order by it.product_code, it.quantity)
               from public.sales_invoice_items_v21 it where it.invoice_id = d.id)
          = (select array_agg(it.product_code || ':' || it.quantity order by it.product_code, it.quantity)
               from public.sales_invoice_items_v21 it where it.invoice_id = s.id)
      order by d.sold_at desc limit 1
    ) d
    where s.sold_at >= v_from and s.sold_at < v_to and s.codes is not null
      and (select count(distinct (i2.store, i2.serial))
             from public.purchase_review_invoices i2
             join public.purchase_review_invoice_lines l2 on l2.store = i2.store and l2.serial = i2.serial
            where i2.branch = p.recv and l2.code = any (s.codes)
              and i2.invoice_at between s.sold_at - interval '2 days' and s.sold_at + interval '2 days') < 2
  ),

  -- ── المشتريات العادية ──
  rl as (
    select l.store, l.serial, l.code, l.name, l.qty, l.buy_price, l.sell_price, l.buy_total, i.invoice_at,
      (select l2.buy_price
         from public.purchase_review_invoice_lines l2
         join public.purchase_review_invoices i2 on i2.store = l2.store and i2.serial = l2.serial
        where l2.code = l.code and l2.buy_price > 0
          and i2.invoice_at < i.invoice_at and i2.invoice_at > i.invoice_at - interval '90 days'
          and not public.dawaa_cs_is_transfer_supplier_v1(i2.branch, i2.supplier_code, i2.supplier_name)
        order by i2.invoice_at desc limit 1) prev_buy
    from ln l join inv i on i.store = l.store and i.serial = l.serial
    where not i.is_transfer
  ),
  rp as (
    select i.store, i.serial, i.branch, i.invoice_at, i.supplier_code, i.supplier_name, i.supplier_invoice_no,
           i.net, i.gross, i.entered_by,
           (select c.status from public.cs_purchase_checks c where c.store = i.store and c.serial = i.serial) saved,
           array_remove(array[
             case when exists (select 1 from rl where rl.store = i.store and rl.serial = i.serial
                                and rl.sell_price > 0 and rl.buy_price > rl.sell_price)
               then jsonb_build_object('kind', 'buy_over_sell', 'detail',
                 (select string_agg(rl.name || ': شراء ' || round(rl.buy_price, 2) || ' وبيع ' || round(rl.sell_price, 2), ' · ')
                    from rl where rl.store = i.store and rl.serial = i.serial
                     and rl.sell_price > 0 and rl.buy_price > rl.sell_price)) end,
             case when exists (select 1 from rl where rl.store = i.store and rl.serial = i.serial
                                and rl.prev_buy > 0 and rl.buy_price > rl.prev_buy * 1.10
                                and rl.buy_price - rl.prev_buy >= 3)
               then jsonb_build_object('kind', 'price_up', 'detail',
                 (select string_agg(rl.name || ': ' || round(rl.prev_buy, 2) || ' ← ' || round(rl.buy_price, 2)
                                    || ' (+' || round((rl.buy_price / rl.prev_buy - 1) * 100) || '٪)', ' · ')
                    from rl where rl.store = i.store and rl.serial = i.serial
                     and rl.prev_buy > 0 and rl.buy_price > rl.prev_buy * 1.10
                     and rl.buy_price - rl.prev_buy >= 3)) end,
             case when (select abs(sum(l.buy_total) - i.gross) from ln l
                         where l.store = i.store and l.serial = i.serial) > greatest(10, abs(i.gross) * 0.01)
               then jsonb_build_object('kind', 'lines_total', 'detail',
                 'إجمالي الفاتورة ' || round(i.gross, 2) || ' ومجموع الأصناف '
                 || (select round(sum(l.buy_total), 2) from ln l where l.store = i.store and l.serial = i.serial)) end,
             case when nullif(btrim(i.supplier_invoice_no), '') is not null and exists (
                         select 1 from public.purchase_review_invoices d
                          where d.supplier_code = i.supplier_code and btrim(d.supplier_invoice_no) = btrim(i.supplier_invoice_no)
                            and (d.store, d.serial) <> (i.store, i.serial)
                            and d.invoice_day > i.invoice_day - 120)
               then jsonb_build_object('kind', 'dup_supplier_no', 'detail',
                 'رقم فاتورة المورد ' || btrim(i.supplier_invoice_no) || ' متسجل كمان في مسلسل '
                 || (select string_agg(d.serial, '، ') from public.purchase_review_invoices d
                      where d.supplier_code = i.supplier_code and btrim(d.supplier_invoice_no) = btrim(i.supplier_invoice_no)
                        and (d.store, d.serial) <> (i.store, i.serial) and d.invoice_day > i.invoice_day - 120)) end,
             case when i.net <= 0
               then jsonb_build_object('kind', 'non_positive', 'detail', 'صافي الفاتورة ' || round(i.net, 2)) end
           ], null) problems
    from inv i
    where not i.is_transfer
  ),

  items as (
    select 'transfer' area, t.status kind, t.branch, t.store, t.serial, t.invoice_at at, t.net,
           t.entered_by, t.sale_invoice, t.single_seller sale_seller, t.sale_net,
           case t.status
             when 'no_sale' then 'مفيش فاتورة بيع في ' || t.sale_branch || ' فيها أصناف التحويل ده'
             when 'partial' then 'أصناف البيع مش هي أصناف الشراء (أقرب بيع ' || t.single_invoice || ')'
             when 'qty' then t.qty_bad || ' صنف كميته مختلفة عن البيع ' || t.sale_invoice
             when 'sale_zero' then 'فاتورة البيع ' || t.sale_invoice || ' في ' || t.sale_branch || ' متسجلة بصفر'
             when 'money' then 'الشراء ' || round(t.net, 2) || ' والبيع ' || t.sale_invoice || ' بـ ' || round(t.sale_net, 2)
             when 'saved_problem' then 'الفريق سجلها مشكلة'
           end detail
    from tr t where t.status in ('no_sale', 'partial', 'qty', 'sale_zero', 'money', 'saved_problem')
    union all
    select 'transfer', 'no_purchase', o.recv, null, o.invoice_number, o.sold_at, o.net, null, o.invoice_number, o.seller, o.net,
           'بيع في ' || o.branch || ' فاتورة ' || o.invoice_number || ' ومفيش شراء قصاده في ' || o.recv
    from ts_orphan o
    union all
    select 'transfer', 'dup_sale', d.recv, null, d.invoice_number, d.sold_at, d.net, null, d.invoice_number, d.seller, d.net,
           'فاتورة البيع ' || d.invoice_number || ' في ' || d.branch || ' نفس أصناف وكميات ' || d.dup_of
           || ' واتشرى مرة واحدة بس، ممكن تكون متكررة'
    from ts_dup d
    union all
    select 'purchase', pr->>'kind', r.branch, r.store, r.serial, r.invoice_at, r.net, r.entered_by, null, null, null,
           coalesce(r.supplier_name, '') || ' · ' || (pr->>'detail')
    from rp r cross join lateral unnest(r.problems) pr
    where r.saved is distinct from 'ok'
    union all
    select 'purchase', 'saved_problem', r.branch, r.store, r.serial, r.invoice_at, r.net, r.entered_by, null, null, null,
           coalesce(r.supplier_name, '') || ' · الفريق سجلها مشكلة'
    from rp r where r.saved = 'problem'
  ),
  -- مشاكل الفريق سجلها قبل اليوم ده ولسه مااتقفلتش.
  older as (
    select 'transfer' area, c.purchase_serial serial, i.branch, i.invoice_at at, i.net, c.problems, c.note,
           c.checked_by_name by_name
    from public.cs_transfer_checks c
    left join public.purchase_review_invoices i on i.store = c.purchase_store and i.serial = c.purchase_serial
    where c.status = 'problem' and coalesce(i.invoice_at, c.checked_at at time zone 'Africa/Cairo') < v_from
    union all
    select 'purchase', c.serial, i.branch, i.invoice_at, i.net, c.problems, c.note, c.checked_by_name
    from public.cs_purchase_checks c
    left join public.purchase_review_invoices i on i.store = c.store and i.serial = c.serial
    where c.status = 'problem' and i.invoice_at < v_from
  )
  select jsonb_build_object(
    'day', v_day, 'from', v_from, 'to', v_to,
    'summary', jsonb_build_object(
      'purchases', (select count(*) from inv where not is_transfer),
      'purchases_with_details', (select count(*) from inv i where not is_transfer
                                  and exists (select 1 from ln l where l.store = i.store and l.serial = i.serial)),
      'purchases_with_problems', (select count(*) from rp where cardinality(problems) > 0 and saved is distinct from 'ok'),
      'purchases_approved', (select count(*) from rp where saved = 'ok'),
      'transfers', (select count(*) from tr),
      'transfers_matched', (select count(*) from tr where status = 'matched'),
      'transfers_approved', (select count(*) from tr where status = 'approved'),
      'transfers_no_details', (select count(*) from tr where status = 'no_details'),
      'transfers_with_problems', (select count(*) from tr
                                   where status in ('no_sale', 'partial', 'qty', 'sale_zero', 'money', 'saved_problem')),
      'sales_without_purchase', (select count(*) from ts_orphan),
      'duplicate_sales', (select count(*) from ts_dup),
      'problem_money', coalesce((select sum(abs(z.net)) from (select distinct area, serial, net from items) z), 0),
      'older_open', (select count(*) from older)
    ),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
               'area', x.area, 'kind', x.kind, 'branch', x.branch, 'store', x.store, 'serial', x.serial,
               'at', x.at, 'net', round(x.net, 2), 'entered_by', x.entered_by, 'sale_invoice', x.sale_invoice,
               'sale_seller', x.sale_seller, 'sale_net', round(x.sale_net, 2), 'detail', x.detail)
             order by x.area desc, x.kind, x.branch, x.at) from items x), '[]'::jsonb),
    'older', coalesce((select jsonb_agg(jsonb_build_object(
               'area', o.area, 'serial', o.serial, 'branch', o.branch, 'at', o.at, 'net', round(o.net, 2),
               'problems', to_jsonb(o.problems), 'note', o.note, 'by', o.by_name) order by o.at)
             from older o), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$function$;

grant execute on function public.dawaa_purchase_problems_day_v1(date) to anon, authenticated;
