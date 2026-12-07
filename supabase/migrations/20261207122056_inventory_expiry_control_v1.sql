
create function public.dawaa_inventory_expiry_control_v1(p_expected_day date default null,p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare
 v_actor uuid:=public.purchase_review_actor_v1();
 v_up uuid:=public.dawaa_inventory_current_upload_v1(false);
 v_today date:=(now() at time zone 'Africa/Cairo')::date;
 v_month date:=date_trunc('month',v_today)::date;
 v_next date:=(date_trunc('month',v_today)+interval '1 month')::date;
 v_day date; v_kind text; v_out jsonb;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 if v_up is null then return jsonb_build_object('empty',true);end if;
 select snapshot_day,kind into v_day,v_kind from public.inventory_stock_uploads where id=v_up;
 if p_expected_day is not null and v_day is distinct from p_expected_day then raise exception 'inventory_snapshot_changed';end if;
 if v_kind<>'batches' then return jsonb_build_object('empty',true,'reason','latest_upload_not_batches','day',v_day);end if;
 with stock as materialized (
  select branch,store,store_kind,product_code code,max(product_name) name,unit,expiry,
   public.dawaa_expiry_end_v1(expiry) expiry_end,supplier,
   sum(qty) qty,
   coalesce(sum(qty*cost) filter(where cost>0),0) known_cost,
   coalesce(sum(qty) filter(where cost is null or cost<=0),0) unpriced_qty,
   count(*) source_rows
  from public.inventory_stock_batches
  where upload_id=v_up and qty>0 and branch in ('فرع شكري','فرع الشامي')
    and (p_branch is null or branch=p_branch) and store_kind in ('main','doctor','expiry')
    and (store_kind='expiry' or expiry is null or public.dawaa_expiry_end_v1(expiry)<v_next)
  group by branch,store,store_kind,product_code,unit,expiry,supplier
 ), evidence as materialized (
  select s.*,case when expiry is null then 'unknown' when expiry_end<v_today then 'overdue' when expiry_end<v_next then 'month' else 'future' end expiry_status,
    case when branch='فرع شكري' then 'اكسبير فرع شكري' else 'اكسبير فرع الشامي' end destination,
    coalesce((select sum(b.qty) from public.inventory_stock_batches b where b.upload_id=v_up and b.branch=s.branch and b.store_kind='expiry' and b.product_code=s.code and b.expiry is not distinct from s.expiry and b.unit is not distinct from s.unit and b.qty>0),0) expiry_store_qty
  from stock s
 ), summary as (
  select b.branch,
   count(*) filter(where e.store_kind in ('main','doctor') and e.expiry_status='overdue') overdue_lines,
   coalesce(sum(known_cost) filter(where e.store_kind in ('main','doctor') and e.expiry_status='overdue'),0) overdue_cost,
   count(*) filter(where e.store_kind in ('main','doctor') and e.expiry_status='month') month_lines,
   coalesce(sum(known_cost) filter(where e.store_kind in ('main','doctor') and e.expiry_status='month'),0) month_cost,
   count(*) filter(where e.store_kind='expiry') store_lines,
   coalesce(sum(known_cost) filter(where e.store_kind='expiry'),0) store_cost,
   coalesce(sum(known_cost) filter(where e.store_kind='expiry' and e.expiry_status='overdue'),0) store_overdue_cost,
   coalesce(sum(known_cost) filter(where e.store_kind='expiry' and e.expiry_status='month'),0) store_month_cost,
   count(*) filter(where e.store_kind<>'expiry' and e.expiry_status='unknown') unknown_lines,
   count(*) filter(where e.unpriced_qty>0 and (e.store_kind='expiry' or e.expiry_status in ('overdue','month'))) unpriced_lines
  from (values('فرع شكري'),('فرع الشامي')) b(branch) left join evidence e on e.branch=b.branch
  where p_branch is null or b.branch=p_branch group by b.branch
 ), returns as materialized (
  select r.id,r.return_number,r.branch,r.supplier_name,r.invoice_number,r.return_reason,r.status,r.total_returned_value,r.returned_at,r.created_at,r.items
  from public.purchase_returns r
  where r.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or r.branch=p_branch)
    and (coalesce(r.return_reason,'') ~* '(expir|اكسبير|إكسبير|صلاحية|منتهي|منتهى)')
    and (r.status<>'returned' or r.returned_at>=v_month::timestamp at time zone 'Africa/Cairo')
 ), candidates as (
  select h.branch,h.store,h.serial,h.invoice_day,h.supplier_name,h.supplier_invoice_no,l.line_no,l.code,l.name,l.expiry,l.return_qty,l.buy_price,
    case when l.buy_price>0 then l.return_qty*l.buy_price else null end line_value
  from public.purchase_review_invoices h join public.purchase_review_invoice_lines l using(store,serial)
  left join public.purchase_review_invoice_flags f using(store,serial)
  where h.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or h.branch=p_branch)
   and h.invoice_day>=v_month and h.invoice_day<=v_today and l.return_qty>0 and not coalesce(f.excluded,false)
 )
 select jsonb_build_object('complete',true,'day',v_day,'month',v_month,'today',v_today,'stale',v_day<v_today,
  'summary',(select coalesce(jsonb_agg(to_jsonb(s) order by branch),'[]'::jsonb) from summary s),
  'rows',(select coalesce(jsonb_agg(to_jsonb(e) order by branch,store_kind,expiry_end nulls last,known_cost desc,code),'[]'::jsonb) from evidence e),
  'returns',(select coalesce(jsonb_agg(to_jsonb(r) order by created_at desc),'[]'::jsonb) from returns r),
  'unclassified_invoice_returns',(select coalesce(jsonb_agg(to_jsonb(c) order by invoice_day desc,store,serial,line_no),'[]'::jsonb) from candidates c),
  'recovery_verified',false) into v_out;
 return v_out;
end $$;
revoke all on function public.dawaa_inventory_expiry_control_v1(date,text) from public;
grant execute on function public.dawaa_inventory_expiry_control_v1(date,text) to anon,authenticated,service_role;
