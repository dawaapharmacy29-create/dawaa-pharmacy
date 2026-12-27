-- The owner gate also protects payments, imports, exclusions and unrelated admin tools.
-- Keep it intact. Only the explicitly listed reads accept the delegated assignment.
create or replace function public.procurement_reader_v1()
returns uuid language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare a uuid := public.dawaa_current_staff_account_id_strict();
begin
  if a is not null and exists (
    select 1 from public.staff_accounts s
    join public.staff_permission_overrides o on o.staff_account_id=s.id
    where s.id=a and s.active and s.can_login and coalesce(s.is_active,true)
      and coalesce(s.status,'active')='active'
      and o.permission_key='view_procurement_workspace' and o.allowed
      and public.get_user_permissions(a)->>'view_procurement_workspace'='true'
  ) then return a; end if;
  return public.purchase_review_actor_v1();
end $$;
revoke all on function public.procurement_reader_v1() from public,anon,authenticated;

-- Amend the guard in place to preserve each canonical reader's data logic, ACL and signature.
-- Refuse unexpected definitions instead of silently skipping or replacing a second guard.
do $migration$
declare sig text; definition text; old_guard text := 'public.purchase_review_actor_v1()';
  new_guard text := 'public.procurement_reader_v1()';
begin
  foreach sig in array array[
    'public.get_purchase_review_v1(date)',
    'public.list_purchase_review_invoices_v1(date,date,text,text)',
    'public.dawaa_inventory_workspace_header_v1(text)',
    'public.dawaa_inventory_transfer_list_v1(date,text,text,text,integer,integer)',
    'public.dawaa_inventory_expiry_control_v1(date,text)',
    'public.dawaa_inventory_action_list_v1(text,text,integer)',
    'public.list_inventory_purchase_categories_v1()',
    'public.dawaa_inventory_request_links_v1(date,text)'
  ] loop
    select pg_get_functiondef(p.oid) into strict definition from pg_proc p
      where p.oid=sig::regprocedure and p.prosecdef;
    if strpos(definition,new_guard)>0 and strpos(definition,old_guard)=0 then continue; end if;
    if array_length(string_to_array(definition,old_guard),1) is distinct from 2 then
      raise exception 'Unexpected guard in %',sig;
    end if;
    execute replace(definition,old_guard,new_guard);
  end loop;
end $migration$;

-- Stock snapshot for the shared purchase-plan classifier. Leave expiry and office stores out.
create or replace function public.procurement_stock_v1(p_day date,p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare u uuid; payload jsonb;
begin
  perform public.procurement_reader_v1();
  u := public.dawaa_inventory_current_upload_v1(false);
  if p_day is null or not exists (select 1 from public.inventory_stock_uploads
       where id=u and snapshot_day=p_day and kind='batches' and status='ready')
     or p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_changed'; end if;
  select jsonb_agg(x order by x.name,x.branch,x.code) into payload from (
    select branch,product_code as code,min(product_name) as name,
      sum(qty) as qty, coalesce(sum(qty) filter(where store_kind='doctor'),0) as warehouse,
      min(expiry) filter(where qty>0) as expiry
    from public.inventory_stock_batches where upload_id=u and store_kind in ('main','doctor')
      and (p_branch is null or branch=p_branch)
    group by branch,product_code having sum(qty)>0
  ) x;
  return jsonb_build_object('day',p_day,'rows',coalesce(payload,'[]'::jsonb));
end $$;
revoke all on function public.procurement_stock_v1(date,text) from public;
grant execute on function public.procurement_stock_v1(date,text) to anon,authenticated;

-- One calendar month, one record per actual invoice line. Returns are a quantity on
-- the source line. Never subtract their indicative cost a second time from i.net.
create or replace function public.procurement_lines_v1(p_month date,p_branch text,p_returns boolean,p_search text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare d date:=(now() at time zone 'Africa/Cairo')::date; result jsonb; q text:=lower(trim(coalesce(p_search,'')));
begin
  perform public.procurement_reader_v1();
  if p_month is null or extract(day from p_month)<>1 or p_month>d or p_offset is null or p_offset<0
     or p_returns is null or length(q)>100 or p_branch not in ('فرع شكري','فرع الشامي')
     then raise exception 'invalid_period'; end if;
  with rows as materialized (
    select i.invoice_day as day,i.store,i.serial,i.branch,i.supplier_name,i.supplier_code,i.supplier_invoice_no,
      i.net, i.payment,l.line_no,l.code,l.name,l.qty,l.bonus,l.buy_price,l.buy_total,l.expiry,l.return_qty,
      coalesce(f.excluded,false) or coalesce(t.excluded,false) as excluded
    from public.purchase_review_invoices i
      join public.purchase_review_invoice_lines l using(store,serial)
      left join public.purchase_review_invoice_flags f using(store,serial)
      left join public.purchase_review_supplier_terms t on t.supplier_code=i.supplier_code
    where i.invoice_day>=p_month and i.invoice_day<p_month+interval '1 month' and i.invoice_day<=d
      and (p_branch is null or i.branch=p_branch)
      and (not p_returns or l.return_qty>0)
      and not coalesce(f.excluded,false) and not coalesce(t.excluded,false)
      and (q='' or strpos(lower(concat_ws(' ',i.supplier_name,i.supplier_code,i.supplier_invoice_no,i.serial,l.code,l.name,i.store)),q)>0)
  )
  select jsonb_build_object('count',count(*),'invoices',count(distinct (store,serial)),
    'estimate',case when p_returns and count(buy_price)=count(*) then sum(return_qty*buy_price) end,
    'rows',coalesce((select jsonb_agg(r order by r.day desc,r.store,r.serial,r.line_no) from (
       select * from rows order by day desc,store,serial,line_no offset p_offset limit 50) r),'[]'::jsonb))
  into result from rows;
  return result;
end $$;
revoke all on function public.procurement_lines_v1(date,text,boolean,text,integer) from public;
grant execute on function public.procurement_lines_v1(date,text,boolean,text,integer) to anon,authenticated;
notify pgrst,'reload schema';
