create or replace function public.dawaa_inventory_orders_full_v1(p_branch text default null,p_budget numeric default null,p_cover_days integer default 21,p_expected_day date default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $function$
declare
 v_actor uuid := public.purchase_review_actor_v1();
 v_up uuid := public.dawaa_inventory_current_upload_v1(false);
 v_today date := (now() at time zone 'Africa/Cairo')::date;
 v_cover int := greatest(7,least(coalesce(p_cover_days,21),90));
 v_day date;
 v_out jsonb := '{}'::jsonb;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch'; end if;
 if p_budget is not null and p_budget<0 then raise exception 'inventory_invalid_budget'; end if;
 if v_up is null then return jsonb_build_object('empty',true); end if;
 select snapshot_day into v_day from public.inventory_stock_uploads where id=v_up;
 if p_expected_day is not null and v_day is distinct from p_expected_day then raise exception 'inventory_snapshot_changed'; end if;
  create temporary table full_inv_bp on commit drop as
    select b.branch, b.product_code code, max(b.product_name) name, max(b.company) company, max(b.unit) unit,
           coalesce(sum(b.qty) filter (where b.store_kind in ('main', 'doctor')), 0) qty,
           coalesce(sum(b.qty) filter (where b.store_kind = 'doctor'), 0) doctor_qty,
           coalesce(sum(b.qty) filter (where b.store_kind = 'expiry'), 0) exp_qty,
           coalesce(sum(b.qty * coalesce(b.cost, 0)) filter (where b.store_kind in ('main', 'doctor') and b.qty > 0), 0) value,
           coalesce(max(b.cost) filter (where b.qty > 0), max(c.cost)) cost,
           coalesce(max(b.price), max(c.price)) price,
           max(b.purchase_day) last_buy
    from public.inventory_stock_batches b
    left join public.inventory_product_costs c on c.product_code = b.product_code
    where b.upload_id = v_up and b.branch in ('فرع شكري', 'فرع الشامي')
    group by 1, 2;

  create temporary table full_inv_v on commit drop as
    select d.branch, d.code, max(d.name) name, sum(d.qty) q90,
           coalesce(sum(d.qty) filter (where d.day >= v_today - 30), 0) q30,
           coalesce(sum(d.value) filter (where d.day >= v_today - 14), 0) v30,
           coalesce(sum(d.value) filter (where d.day < v_today - 14 and d.day >= v_today - 28), 0) vprev30,
           sum(d.invoices) n90,
           sum(d.value) / nullif(sum(d.qty), 0) avg_price,
           0::bigint c90,
           max(d.day) last_sale
    from public.inventory_sales_daily d
    where d.day >= v_today - 90
    group by 1, 2;
  alter table full_inv_v add column rate numeric;
  update full_inv_v set rate = greatest(0, 0.6 * q30 / 30.0 + 0.4 * q90 / 90.0) where true;
  create index on full_inv_v (code, branch);
  analyze full_inv_v;
  analyze full_inv_bp;

  create temporary table full_inv_req on commit drop as
    select g.fingerprint, g.branch, g.customer_code, coalesce(g.customer_name, '') customer_name, g.customer_phone,
           g.request_day, g.status, btrim(x->>'code') code, x->>'name' item, nullif(x->>'qty', '')::numeric qty
    from public.customer_request_group_log_v1 g
    cross join lateral jsonb_array_elements(case when jsonb_typeof(g.items) = 'array' then g.items else '[]'::jsonb end) x
    where g.status in ('new', 'sourcing') and g.request_day >= v_today - 60 and nullif(btrim(x->>'code'), '') is not null;

  create temporary table full_inv_all on commit drop as
    select coalesce(s.branch, v.branch) branch, coalesce(s.code, v.code) code, coalesce(s.name, v.name) name, s.company,
           coalesce(s.qty, 0) qty, coalesce(s.doctor_qty, 0) doctor_qty, coalesce(s.exp_qty, 0) exp_qty,
           coalesce(s.value, 0) value, coalesce(s.cost, c.cost) cost, coalesce(s.price, c.price, v.avg_price) price, s.last_buy,
           coalesce(v.q90, 0) q90, coalesce(v.q30, 0) q30, coalesce(v.n90, 0) n90, coalesce(v.c90, 0) c90,
           coalesce(v.rate, 0) rate, v.last_sale, coalesce(v.v30, 0) v30, coalesce(v.vprev30, 0) vprev30,
           0::int requests
    from full_inv_bp s
    full join full_inv_v v on v.branch = s.branch and v.code = s.code
    left join public.inventory_product_costs c on c.product_code = coalesce(s.code, v.code);
  create index on full_inv_all (code, branch);
  update full_inv_all a set requests = r.n
    from (select branch, code, count(distinct fingerprint) n from full_inv_req group by 1, 2) r
   where r.branch = a.branch and r.code = a.code;
  analyze full_inv_all;


  create temporary table full_inv_order on commit drop as
    select a.branch, a.code, a.name, a.company, a.qty, a.rate, a.n90, a.requests, coalesce(a.cost, a.price * 0.8, 0) cost,
           ceil(greatest(a.rate * v_cover - greatest(a.qty, 0), 0)) need,
           greatest(floor(coalesce(o.qty, 0) - coalesce(o.rate, 0) * v_cover * 1.5), 0) other_spare,
           a.last_sale,a.last_buy,a.q30,a.q90,a.doctor_qty,a.exp_qty,coalesce(o.qty,0) other_qty,coalesce(o.doctor_qty,0) other_doctor_qty,coalesce(o.rate,0) other_rate,
           case when a.cost is not null and a.cost>0 then 'stock_cost' when a.cost is null and a.price>0 then 'estimated_from_price' else 'unavailable' end cost_source
    from full_inv_all a
    left join full_inv_all o on o.code = a.code and o.branch <> a.branch
    where (a.rate > 0 and a.n90 >= 2 or a.requests > 0)
      and (p_branch is null or a.branch = p_branch);
  update full_inv_order set need = greatest(need, 1) where requests > 0 and qty <= 0;
  delete from full_inv_order where need <= 0;
  alter table full_inv_order add column transfer_qty numeric, add column buy_qty numeric, add column buy_cost numeric,
    add column priority numeric, add column running numeric;
  update full_inv_order set transfer_qty = least(need, other_spare), buy_qty = need - least(need, other_spare) where true;
  update full_inv_order set buy_cost = round(buy_qty * cost, 2),
    priority = (case when qty <= 0 then 1000 else 0 end) + requests * 200 + n90 * 3 + least(rate * 30, 100) where true;
  update full_inv_order x set running = r.run from (
    select branch, code, sum(buy_cost) over (partition by branch order by priority desc, code) run from full_inv_order) r
   where r.branch = x.branch and r.code = x.code;

  v_out := v_out || jsonb_build_object(
    'order_totals', (select coalesce(jsonb_agg(jsonb_build_object('branch', branch, 'lines', n, 'cost', round(coalesce(c, 0)),
                       'in_budget_cost', round(coalesce(cb, 0)), 'in_budget_lines', nb, 'transfer_lines', nt) order by branch), '[]'::jsonb)
                     from (select branch, count(*) filter (where buy_qty > 0) n, sum(buy_cost) c,
                                  sum(buy_cost) filter (where p_budget is null or running <= p_budget) cb,
                                  count(*) filter (where buy_qty > 0 and (p_budget is null or running <= p_budget)) nb,
                                  count(*) filter (where transfer_qty > 0) nt
                           from full_inv_order group by branch) t),
    'orders', (select coalesce(jsonb_agg(jsonb_build_object('branch', branch, 'code', code, 'name', name, 'company', company,
                 'qty', qty, 'rate30', round(rate * 30, 1), 'n90', n90, 'requests', requests, 'need', need,
                 'transfer_qty', transfer_qty, 'buy_qty', buy_qty, 'cost', round(cost, 2), 'buy_cost', round(buy_cost),
                 'in_budget', p_budget is null or running <= p_budget, 'out', qty <= 0,
                 'q30',q30,'q90',q90,'doctor_qty',doctor_qty,'main_qty',qty-doctor_qty,'expiry_qty',exp_qty,'other_qty',other_qty,'other_doctor_qty',other_doctor_qty,'other_main_qty',other_qty-other_doctor_qty,'other_spare',other_spare,'other_rate30',round(other_rate*30,1),'days_cover',case when rate>0 then round(greatest(qty,0)/rate,1) end,'last_sale',last_sale,'last_buy',last_buy,'cost_source',cost_source,'buy_cost_exact',buy_cost) order by priority desc, code, branch), '[]'::jsonb)
               from (select * from full_inv_order order by priority desc, code, branch) t));


 return v_out || jsonb_build_object('day',v_day,'upload_id',v_up,'cover_days',v_cover,'budget',p_budget,'complete',true);
end;
$function$;
revoke all on function public.dawaa_inventory_orders_full_v1(text,numeric,integer,date) from public,anon;
grant execute on function public.dawaa_inventory_orders_full_v1(text,numeric,integer,date) to authenticated,service_role;
