-- صفحة المرتجعات (صاحب الصيدلية ١٠/١٢: «مكان نشوف ونراجع فيه المرتجعات وقيمتها واسم الصنف، ومتابعة ليه لحد ما يتعمل صح»).
-- ١) مرتجعات التحويلات من الناحيتين: مرتجع البيع على فاتورة التحويل (كود 170 أو 10) في الفرع اللي باع، ومرتجع المشتريات على
--    مسلسل التحويل في الفرع اللي استلم. نفس الصنف في حدود ١٠ أيام = اتعمل في الفرعين (both). ناحية واحدة بس: بنحسب الصنف
--    في الفرعين في حدود ٣ أيام بعد المرتجعات؛ لو اللي اتباع قد اللي اتشرى يبقى اتظبط (settled: التحويل اتلغى قبل ما يتسجل،
--    أو البيع اتعمل تاني)، ولو الشراء أكتر يبقى ناقص مرتجع مشتريات، ولو البيع أكتر يبقى ناقص مرتجع بيع.
-- ٢) مرتجعات المشتريات للموردين التانيين (كمية مرتجعة على سطر فاتورة شراء).
-- كل سطر ليه متابعة: «لسه» أو «اتعمل صح» بملاحظة واسم اللي سجّلها. القيمة: مرتجع البيع بنسبته من إجمالي السطر
-- (سعر سطر البيع في الملف هو إجمالي السطر)، ومرتجع الشراء بسعر الشراء.

create table if not exists public.cs_return_follow (
  key text primary key,
  status text not null default 'open' check (status in ('open', 'done')),
  note text,
  by_staff uuid,
  by_name text,
  at timestamptz not null default now()
);
alter table public.cs_return_follow enable row level security;
revoke all on public.cs_return_follow from anon, authenticated;

create or replace function public.dawaa_cs_returns_v1(p_from date, p_to date, p_branch text default null)
returns jsonb
language plpgsql
stable security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_from date := greatest(p_from, p_to - 92);
begin
  if p_to < p_from then raise exception 'invalid_period'; end if;
  return (
    with sale_ret as (
      select it.branch sale_branch,
             case when it.branch = 'فرع الشامي' then 'فرع شكري' else 'فرع الشامي' end recv_branch,
             (it.invoice_date at time zone 'UTC')::date as day, it.invoice_number invoice, it.line_no,
             it.product_code code, it.product_name name, it.quantity qty,
             public.dawaa_cs_sale_line_returned_v1(it.raw_data) as returned,
             round(public.dawaa_cs_sale_line_returned_v1(it.raw_data) / nullif(it.quantity, 0)
                   * coalesce(it.line_total, it.unit_price, 0), 2) as value,
             s.seller_name seller
      from public.sales_invoice_items_v21 it
      left join public.sales_invoices s on s.id = it.invoice_id
      where btrim(coalesce(it.customer_code, '')) in ('170', '10')
        and it.branch in ('فرع شكري', 'فرع الشامي')
        and it.invoice_date >= ((v_from - 10)::timestamp at time zone 'UTC')
        and it.invoice_date < ((p_to + 1)::timestamp at time zone 'UTC')
        and coalesce(public.dawaa_cs_sale_line_returned_v1(it.raw_data), 0) > 0
    ),
    pr as (
      select i.branch, i.store, i.serial, i.invoice_day as day, i.supplier_name supplier, i.entered_by,
             public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name) transfer,
             l.line_no, l.code, l.name, l.qty, l.return_qty as returned, round(l.return_qty * coalesce(l.buy_price, 0), 2) as value
      from public.purchase_review_invoice_lines l
      join public.purchase_review_invoices i on i.store = l.store and i.serial = l.serial
      where l.return_qty > 0 and i.invoice_day between v_from - 10 and p_to
    ),
    matched as (
      select s.*, m.store p_store, m.serial p_serial, m.day p_day, m.returned p_returned, m.value p_value, m.line_no p_line
      from sale_ret s
      left join lateral (
        select p.* from pr p
        where p.transfer and p.branch = s.recv_branch and p.code = s.code and abs(p.day - s.day) <= 10
        order by abs(p.day - s.day), p.serial limit 1
      ) m on true
    ),
    tr as (
      select 'ts|' || m.sale_branch || '|' || m.invoice || '|' || m.line_no key, m.p_serial is not null both_sides,
             m.sale_branch from_branch, m.recv_branch to_branch, greatest(m.day, coalesce(m.p_day, m.day)) as day,
             m.code, m.name, m.returned qty, m.value, m.invoice sale_invoice, m.seller,
             m.p_serial purchase_serial, m.p_returned purchase_qty, m.p_value purchase_value
      from matched m
      union all
      select 'tp|' || p.store || '|' || p.serial || '|' || p.line_no, false,
             case when p.branch = 'فرع الشامي' then 'فرع شكري' else 'فرع الشامي' end, p.branch, p.day,
             p.code, p.name, p.returned, p.value, null, p.entered_by, p.serial, p.returned, p.value
      from pr p
      where p.transfer
        and not exists (select 1 from matched m where m.p_store = p.store and m.p_serial = p.serial and m.p_line = p.line_no)
    ),
    -- الصنف في الفرعين في حدود ٣ أيام من المرتجع، بعد المرتجعات: كام اتباع تحويل، وكام اتشرى (بالعدد، وبسعر البيع والشراء).
    net as (
      select t.*, sold.q sold_qty, sold.v sold_value, bought.q bought_qty, bought.sv bought_sell, bought.bv bought_buy
      from tr t
      cross join lateral (
        select coalesce(sum(it.quantity - coalesce(public.dawaa_cs_sale_line_returned_v1(it.raw_data), 0)), 0) q,
               coalesce(sum(coalesce(it.line_total, it.unit_price, 0)
                 * (it.quantity - coalesce(public.dawaa_cs_sale_line_returned_v1(it.raw_data), 0)) / nullif(it.quantity, 0)), 0) v
        from public.sales_invoice_items_v21 it
        where it.branch = t.from_branch and btrim(coalesce(it.customer_code, '')) in ('170', '10') and it.product_code = t.code
          and it.invoice_date >= ((t.day - 3)::timestamp at time zone 'UTC')
          and it.invoice_date < ((t.day + 4)::timestamp at time zone 'UTC')
      ) sold
      cross join lateral (
        select coalesce(sum(l.qty - coalesce(l.return_qty, 0)), 0) q,
               coalesce(sum((l.qty - coalesce(l.return_qty, 0)) * coalesce(l.sell_price, 0)), 0) sv,
               coalesce(sum((l.qty - coalesce(l.return_qty, 0)) * coalesce(l.buy_price, 0)), 0) bv
        from public.purchase_review_invoices i
        join public.purchase_review_invoice_lines l on l.store = i.store and l.serial = i.serial
        where i.branch = t.to_branch and l.code = t.code and abs(i.invoice_day - t.day) <= 3
          and public.dawaa_cs_is_transfer_supplier_v1(i.branch, i.supplier_code, i.supplier_name)
      ) bought
    ),
    all_rows as (
      select n.key, 'transfer' section,
             case when n.both_sides then 'both'
                  -- بعد المرتجع اللي اتباع قد اللي اتشرى (بالعدد، أو بالفلوس بسعر البيع أو الشراء): مفيش حاجة تتعمل.
                  when abs(n.sold_qty - n.bought_qty) < 0.02
                    or abs(n.sold_value - n.bought_sell) <= greatest(1, 0.02 * n.sold_value)
                    or abs(n.sold_value - n.bought_buy) <= greatest(1, 0.02 * n.sold_value) then 'settled'
                  when n.bought_qty > n.sold_qty then 'need_purchase_return'
                  else 'need_sale_return' end state,
             n.from_branch, n.to_branch, n.day, n.code, n.name, n.qty, n.value, n.sale_invoice, n.seller,
             n.purchase_serial, n.purchase_qty, n.purchase_value, null::text supplier,
             round(n.sold_qty, 2) sold_qty, round(n.bought_qty, 2) bought_qty
      from net n
      union all
      select 'sp|' || p.store || '|' || p.serial || '|' || p.line_no, 'supplier', 'supplier',
             p.branch, p.supplier, p.day, p.code, p.name, p.returned, p.value, null, p.entered_by,
             p.serial, p.returned, p.value, p.supplier, null, null
      from pr p
      where not p.transfer
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'key', r.key, 'section', r.section, 'state', r.state, 'from_branch', r.from_branch, 'to_branch', r.to_branch,
             'day', r.day, 'code', r.code, 'name', r.name, 'qty', r.qty, 'value', r.value,
             'sale_invoice', r.sale_invoice, 'by', r.seller, 'purchase_serial', r.purchase_serial,
             'purchase_qty', r.purchase_qty, 'purchase_value', r.purchase_value, 'supplier', r.supplier,
             'sold_qty', r.sold_qty, 'bought_qty', r.bought_qty,
             'follow', (select jsonb_build_object('status', f.status, 'note', f.note, 'by', f.by_name, 'at', f.at)
                        from public.cs_return_follow f where f.key = r.key))
             order by r.day desc, r.key), '[]'::jsonb)
    from all_rows r
    where r.day between v_from and p_to
      and (p_branch is null or r.from_branch = p_branch or r.to_branch = p_branch)
  );
end;
$$;

create or replace function public.dawaa_cs_return_follow_save_v1(p_key text, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_name text := coalesce(nullif(btrim(a.name), ''), a.username);
begin
  if p_status not in ('open', 'done') then raise exception 'invalid_status'; end if;
  if coalesce(p_key, '') !~ '^(ts|tp|sp)\|' then raise exception 'unknown_return'; end if;
  insert into public.cs_return_follow (key, status, note, by_staff, by_name, at)
  values (p_key, p_status, nullif(btrim(p_note), ''), a.id, v_name, now())
  on conflict (key) do update
    set status = excluded.status, note = excluded.note, by_staff = excluded.by_staff, by_name = excluded.by_name, at = now();
  return jsonb_build_object('status', p_status, 'by', v_name);
end;
$$;

revoke all on function public.dawaa_cs_returns_v1(date, date, text) from public;
revoke all on function public.dawaa_cs_return_follow_save_v1(text, text, text) from public;
grant execute on function public.dawaa_cs_returns_v1(date, date, text) to anon, authenticated;
grant execute on function public.dawaa_cs_return_follow_save_v1(text, text, text) to anon, authenticated;
