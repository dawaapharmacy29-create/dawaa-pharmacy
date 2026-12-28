-- Add current pharmacy and warehouse stock splits to the existing inventory action read model.
-- Keep the latest procurement_reader_v1 authorization guard, function signature, SECURITY DEFINER setting,
-- and the current anon/authenticated execute grants unchanged; only add response fields.
-- Add pharmacy/warehouse stock splits to existing inventory action rows for clearer stale/overstock review exports.
-- Values are taken from the same canonical latest-upload snapshot; authorization and behavior remain unchanged.
create or replace function public.dawaa_inventory_action_list_v1(
  p_list text,
  p_branch text default null,
  p_limit integer default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_actor uuid := public.procurement_reader_v1();
  v_up uuid := public.dawaa_inventory_current_upload_v1(false);
  v_bup uuid := public.dawaa_inventory_current_upload_v1(true);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_day date;
  v_since date;
  v_lim int := greatest(1, least(coalesce(p_limit, 20000), 20000));
  v_rows jsonb;
  v_tot jsonb;
  v_out jsonb := '{}'::jsonb;
begin
  if p_list is null or p_list not in ('dead', 'over', 'near_expiry', 'expiry_store', 'all') then
    raise exception 'inventory_invalid_kind';
  end if;
  if v_up is null then return jsonb_build_object('empty', true); end if;
  select snapshot_day into v_day from public.inventory_stock_uploads where id = v_up;
  select min(day) into v_since from public.inventory_sales_daily;

  -- الصنف في كل فرع من آخر ملف
  create temporary table ial_p on commit drop as
    select b.branch, b.product_code code, max(b.product_name) name, max(b.company) company,
           coalesce(sum(b.qty) filter (where b.store_kind in ('main', 'doctor')), 0) qty,
           coalesce(sum(b.qty) filter (where b.store_kind = 'main'), 0) main_qty,
           coalesce(sum(b.qty) filter (where b.store_kind = 'doctor'), 0) doctor_qty,
           coalesce(sum(b.qty) filter (where b.store_kind = 'expiry'), 0) exp_qty,
           coalesce(sum(b.qty * coalesce(b.cost, 0)) filter (where b.store_kind in ('main', 'doctor') and b.qty > 0), 0) value,
           coalesce(max(b.cost) filter (where b.qty > 0), max(c.cost)) cost,
           coalesce(max(b.price), max(c.price)) price,
           max(b.purchase_day) last_buy,
           -- آخر مورد حقيقي: «مورد جرد …» والأرقام لوحدها مش موردين (بتيجي من الجرد)
           (array_agg(b.supplier order by (b.supplier like '%جرد%'), b.purchase_day desc nulls last)
              filter (where nullif(btrim(b.supplier, ' .-_'), '') is not null
                        and btrim(b.supplier) !~ '^[0-9٠-٩ ]+$'))[1] supplier,
           (array_agg(b.location order by b.qty desc)
              filter (where nullif(btrim(b.location), '') is not null and b.store_kind in ('main', 'doctor')))[1] location
    from public.inventory_stock_batches b
    left join public.inventory_product_costs c on c.product_code = b.product_code
    where b.upload_id = v_up and b.branch in ('فرع شكري', 'فرع الشامي')
    group by 1, 2;

  -- الصلاحية من آخر ملف بالتشغيلات
  create temporary table ial_e on commit drop as
    select b.branch, b.product_code code,
           min(b.expiry) nearest_expiry,
           coalesce(sum(b.qty) filter (where b.expiry <= v_today + 180), 0) qty_6m,
           count(distinct b.expiry) batches
    from public.inventory_stock_batches b
    where b.upload_id = v_bup and b.store_kind in ('main', 'doctor') and b.qty > 0 and b.expiry is not null
      and b.branch in ('فرع شكري', 'فرع الشامي')
    group by 1, 2;

  -- البيع: آخر بيع من أول البيانات، و٣٠/٩٠ يوم للمعدل
  create temporary table ial_s on commit drop as
    select d.branch, d.code,
           max(d.day) filter (where d.qty > 0) last_sale,
           coalesce(sum(d.qty) filter (where d.day >= v_today - 30), 0) q30,
           coalesce(sum(d.qty) filter (where d.day >= v_today - 90), 0) q90,
           coalesce(sum(d.invoices) filter (where d.day >= v_today - 90), 0) n90,
           coalesce(sum(d.qty), 0) q_all
    from public.inventory_sales_daily d
    group by 1, 2;

  create temporary table ial_r on commit drop as
    select g.branch, btrim(x->>'code') code, count(distinct g.fingerprint) n
    from public.customer_request_group_log_v1 g
    cross join lateral jsonb_array_elements(case when jsonb_typeof(g.items) = 'array' then g.items else '[]'::jsonb end) x
    where g.status in ('new', 'sourcing') and g.request_day >= v_today - 60 and nullif(btrim(x->>'code'), '') is not null
    group by 1, 2;

  create temporary table ial_a on commit drop as
    select coalesce(p.branch, s.branch) branch, coalesce(p.code, s.code) code, p.name, p.company,
           coalesce(p.qty, 0) qty, coalesce(p.main_qty, 0) main_qty, coalesce(p.doctor_qty, 0) doctor_qty, coalesce(p.exp_qty, 0) exp_qty,
           coalesce(p.value, 0) value, p.cost, p.price, p.last_buy, p.supplier, p.location,
           e.nearest_expiry, coalesce(e.qty_6m, 0) qty_6m, coalesce(e.batches, 0) batches,
           s.last_sale, coalesce(s.q30, 0) q30, coalesce(s.q90, 0) q90, coalesce(s.n90, 0) n90, coalesce(s.q_all, 0) q_all,
           greatest(0, 0.6 * coalesce(s.q30, 0) / 30.0 + 0.4 * coalesce(s.q90, 0) / 90.0) rate,
           coalesce(r.n, 0) requests
    from ial_p p
    full join ial_s s on s.branch = p.branch and s.code = p.code
    left join ial_e e on e.branch = coalesce(p.branch, s.branch) and e.code = coalesce(p.code, s.code)
    left join ial_r r on r.branch = coalesce(p.branch, s.branch) and r.code = coalesce(p.code, s.code);
  create index on ial_a (code, branch);
  analyze ial_a;

  create temporary table ial_x on commit drop as
    select a.*, coalesce(o.qty, 0) other_qty, coalesce(o.main_qty, 0) other_main_qty,
           coalesce(o.doctor_qty, 0) other_doctor_qty, coalesce(o.rate, 0) other_rate, o.last_sale other_last_sale,
           coalesce(o.requests, 0) other_requests
    from ial_a a
    left join ial_a o on o.code = a.code and o.branch <> a.branch
    where p_branch is null or a.branch = p_branch;

  if p_list in ('dead', 'all') then
    select coalesce(jsonb_agg(t order by (t->>'value')::numeric desc), '[]'::jsonb) into v_rows from (
      select jsonb_build_object(
               'branch', x.branch, 'code', x.code, 'name', x.name, 'company', x.company, 'qty', x.qty,
               'main_qty', x.main_qty, 'doctor_qty', x.doctor_qty, 'value', round(x.value), 'cost', round(x.cost, 2), 'price', round(x.price, 2),
               'last_buy', x.last_buy, 'last_sale', x.last_sale, 'sold_total', round(x.q_all, 1),
               'idle_days', v_today - coalesce(x.last_sale, x.last_buy),
               'nearest_expiry', x.nearest_expiry,
               'expiry_days', x.nearest_expiry - v_today,
               'supplier', x.supplier, 'location', x.location, 'requests', x.requests,
               'other_qty', x.other_qty, 'other_main_qty', x.other_main_qty, 'other_doctor_qty', x.other_doctor_qty,
               'other_rate30', round(x.other_rate * 30, 1),
               'other_last_sale', x.other_last_sale, 'other_requests', x.other_requests) t
      from ial_x x
      where x.qty > 0 and x.q90 <= 0 and coalesce(x.last_buy, '2000-01-01') < v_day - 30
      order by x.value desc
      limit v_lim) z;
    select jsonb_build_object('count', count(*), 'value', round(coalesce(sum(value), 0))) into v_tot
    from ial_x x where x.qty > 0 and x.q90 <= 0 and coalesce(x.last_buy, '2000-01-01') < v_day - 30;

    v_out := v_out || jsonb_build_object('dead', jsonb_build_object('rows', v_rows, 'totals', v_tot));
  end if;

  if p_list in ('over', 'all') then
    select coalesce(jsonb_agg(t order by (t->>'excess_value')::numeric desc), '[]'::jsonb) into v_rows from (
      select jsonb_build_object(
               'branch', x.branch, 'code', x.code, 'name', x.name, 'company', x.company, 'qty', x.qty,
               'main_qty', x.main_qty, 'doctor_qty', x.doctor_qty,
               'rate30', round(x.rate * 30, 1), 'n90', x.n90, 'cover_days', round(x.qty / x.rate),
               'excess_qty', round(x.qty - x.rate * 60, 1),
               'excess_value', round((x.qty - x.rate * 60) * coalesce(x.cost, 0)),
               'value', round(x.value), 'cost', round(x.cost, 2), 'last_buy', x.last_buy, 'last_sale', x.last_sale,
               'nearest_expiry', x.nearest_expiry, 'expiry_days', x.nearest_expiry - v_today,
               'risk_qty', case when x.nearest_expiry is null then 0
                                else round(greatest(x.qty - x.rate * greatest(x.nearest_expiry - v_today - 30, 0), 0), 1) end,
               'risk_value', case when x.nearest_expiry is null then 0
                                  else round(greatest(x.qty - x.rate * greatest(x.nearest_expiry - v_today - 30, 0), 0) * coalesce(x.cost, 0)) end,
               'supplier', x.supplier, 'location', x.location, 'requests', x.requests,
               'other_qty', x.other_qty, 'other_main_qty', x.other_main_qty, 'other_doctor_qty', x.other_doctor_qty,
               'other_rate30', round(x.other_rate * 30, 1),
               'other_cover_days', case when x.other_rate > 0 then round(greatest(x.other_qty, 0) / x.other_rate) end) t
      from ial_x x
      where x.rate > 0 and x.qty / x.rate > 120
      order by (x.qty - x.rate * 60) * coalesce(x.cost, 0) desc
      limit v_lim) z;
    select jsonb_build_object('count', count(*), 'value', round(coalesce(sum((x.qty - x.rate * 60) * coalesce(x.cost, 0)), 0))) into v_tot
    from ial_x x where x.rate > 0 and x.qty / x.rate > 120;

    v_out := v_out || jsonb_build_object('over', jsonb_build_object('rows', v_rows, 'totals', v_tot));
  end if;

  if p_list in ('near_expiry', 'all') then
    create temporary table ial_n on commit drop as
      select b.branch, b.store, b.product_code code, b.product_name name, b.qty, b.expiry, b.cost,
             nullif(btrim(b.supplier, ' .-_'), '') supplier, b.location
      from public.inventory_stock_batches b
      where b.upload_id = v_bup and b.store_kind in ('main', 'doctor') and b.qty > 0
        and b.expiry is not null and b.expiry <= v_today + 180
        and b.branch in ('فرع شكري', 'فرع الشامي') and (p_branch is null or b.branch = p_branch);
    select coalesce(jsonb_agg(t order by (t->>'expiry'), (t->>'risk_value')::numeric desc), '[]'::jsonb) into v_rows from (
      select jsonb_build_object(
               'branch', n.branch, 'store', n.store, 'code', n.code, 'name', n.name, 'company', x.company,
               'qty', n.qty, 'expiry', n.expiry, 'days', n.expiry - v_today, 'cost', n.cost,
               'value', round(n.qty * coalesce(n.cost, 0)), 'supplier', n.supplier, 'location', n.location,
               'rate30', round(coalesce(x.rate, 0) * 30, 1), 'n90', coalesce(x.n90, 0),
               'branch_qty', coalesce(x.qty, 0), 'last_sale', x.last_sale, 'last_buy', x.last_buy,
               'risk_qty', round(greatest(n.qty - coalesce(x.rate, 0) * greatest(n.expiry - v_today - 30, 0), 0), 1),
               'risk_value', round(greatest(n.qty - coalesce(x.rate, 0) * greatest(n.expiry - v_today - 30, 0), 0) * coalesce(n.cost, 0)),
               'requests', coalesce(x.requests, 0),
               'other_qty', coalesce(x.other_qty, 0), 'other_rate30', round(coalesce(x.other_rate, 0) * 30, 1),
               'other_last_sale', x.other_last_sale) t
      from ial_n n
      left join ial_x x on x.branch = n.branch and x.code = n.code
      order by n.expiry, n.qty * coalesce(n.cost, 0) desc
      limit v_lim) z;
    select jsonb_build_object('count', count(*), 'value', round(coalesce(sum(n.qty * coalesce(n.cost, 0)), 0))) into v_tot from ial_n n;

    v_out := v_out || jsonb_build_object('near_expiry', jsonb_build_object('rows', v_rows, 'totals', v_tot));
  end if;

  if p_list in ('expiry_store', 'all') then
    create temporary table ial_es on commit drop as
      select b.branch, b.store, b.product_code code, max(b.product_name) name, sum(b.qty) qty,
             sum(b.qty * coalesce(b.cost, 0)) value, min(b.expiry) expiry, max(b.expiry) max_expiry,
             max(b.purchase_day) last_buy, string_agg(distinct nullif(btrim(b.supplier, ' .-_'), ''), '، ') supplier
      from public.inventory_stock_batches b
      where b.upload_id = v_up and b.store_kind = 'expiry' and b.qty > 0 and (p_branch is null or b.branch = p_branch)
      group by 1, 2, 3;
    select coalesce(jsonb_agg(t order by (t->>'value')::numeric desc), '[]'::jsonb) into v_rows from (
      select jsonb_build_object(
               'branch', e.branch, 'store', e.store, 'code', e.code, 'name', e.name, 'company', x.company,
               'qty', e.qty, 'value', round(e.value), 'expiry', e.expiry, 'max_expiry', e.max_expiry,
               'days', e.expiry - v_today, 'max_days', e.max_expiry - v_today,
               'supplier', coalesce(e.supplier, x.supplier), 'last_buy', e.last_buy,
               'shelf_qty', coalesce(x.qty, 0), 'rate30', round(coalesce(x.rate, 0) * 30, 1),
               'last_sale', x.last_sale, 'other_rate30', round(coalesce(x.other_rate, 0) * 30, 1)) t
      from ial_es e
      left join ial_x x on x.branch = e.branch and x.code = e.code
      order by e.value desc
      limit v_lim) z;
    select jsonb_build_object('count', count(*), 'value', round(coalesce(sum(value), 0))) into v_tot from ial_es;
    v_out := v_out || jsonb_build_object('expiry_store', jsonb_build_object('rows', v_rows, 'totals', v_tot));
  end if;

  drop table if exists ial_p, ial_e, ial_s, ial_r, ial_a, ial_x, ial_n, ial_es;
  v_out := v_out || jsonb_build_object('day', v_day, 'sales_since', v_since);
  if p_list <> 'all' then
    v_out := v_out || (v_out->p_list);
  end if;
  return v_out;
end;
$function$;

revoke all on function public.dawaa_inventory_action_list_v1(text, text, integer) from public;
grant execute on function public.dawaa_inventory_action_list_v1(text, text, integer) to anon, authenticated;
