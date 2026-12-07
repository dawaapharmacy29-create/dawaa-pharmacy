
create table public.inventory_supplier_order_lines_v1(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.purchase_order_log(id),
 branch text not null check(branch in ('فرع شكري','فرع الشامي')),
 code text not null, product_name text not null, supplier_name text not null,
 ordered_qty numeric not null check(ordered_qty>0), unit text not null,
 sent_day date not null, reference text not null, expected_day date,
 cancelled_at timestamptz, cancel_reason text,
 actor_id uuid not null, created_at timestamptz not null default now(),
 unique(order_id,code)
);
create table public.inventory_supplier_order_receipts_v1(
 id uuid primary key default gen_random_uuid(),
 line_id uuid not null references public.inventory_supplier_order_lines_v1(id),
 store text not null, serial text not null, line_no integer not null,
 qty numeric not null check(qty>0), note text not null,
 actor_id uuid not null, created_at timestamptz not null default now(),
 unique(store,serial,line_no)
);
alter table public.inventory_supplier_order_lines_v1 enable row level security;
alter table public.inventory_supplier_order_receipts_v1 enable row level security;
revoke all on public.inventory_supplier_order_lines_v1,public.inventory_supplier_order_receipts_v1 from public,anon,authenticated;
create index inventory_supplier_order_lines_scope_v1 on public.inventory_supplier_order_lines_v1(branch,code);
create index inventory_supplier_order_receipts_line_v1 on public.inventory_supplier_order_receipts_v1(line_id);

create function public.record_inventory_supplier_order_v1(p_branch text,p_supplier text,p_sent_day date,p_reference text,p_items jsonb,p_expected_day date default null)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); today date:=(now() at time zone 'Africa/Cairo')::date; oid uuid; i jsonb; c text; q numeric; u text; nm text; clean jsonb:='[]'::jsonb;
begin
 if p_branch is null or p_branch not in ('فرع شكري','فرع الشامي') or nullif(btrim(p_supplier),'') is null or length(p_supplier)>200 or nullif(btrim(p_reference),'') is null or length(p_reference)>200 or p_sent_day is null or p_sent_day>today or p_sent_day<today-90 or (p_expected_day is not null and p_expected_day<p_sent_day) then raise exception 'invalid_supplier_order';end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'invalid_supplier_items';end if;
 perform pg_advisory_xact_lock(hashtextextended('inventory_supplier_order:'||p_branch,0));
 if exists(select 1 from public.inventory_supplier_order_lines_v1 where branch=p_branch and lower(btrim(supplier_name))=lower(btrim(p_supplier)) and sent_day=p_sent_day and reference=btrim(p_reference)) then raise exception 'supplier_order_already_recorded';end if;
 for i in select value from jsonb_array_elements(p_items) loop
  c:=nullif(btrim(i->>'code'),'');u:=nullif(btrim(i->>'unit'),'');
  if jsonb_typeof(i->'qty') is distinct from 'number' then raise exception 'invalid_supplier_quantity';end if;
  q:=(i->>'qty')::numeric;
  if c is null or c in ('10','S10','72124') or u is null or length(u)>80 or q<=0 or q>100000 then raise exception 'invalid_supplier_item';end if;
  select max(name) into nm from public.products where product_code=c;
  if nm is null then select max(product_name) into nm from public.inventory_stock_batches where upload_id=public.dawaa_inventory_current_upload_v1(false) and product_code=c;end if;
  if nm is null or nm ~* '(cash *back|كا+ش *با+ك|^ملغ)' then raise exception 'invalid_supplier_product';end if;
  if exists(select 1 from jsonb_array_elements(clean) z where z->>'code'=c) then raise exception 'duplicate_order_item';end if;
  if exists(select 1 from public.inventory_supplier_order_lines_v1 l where l.branch=p_branch and l.code=c and l.cancelled_at is null and l.ordered_qty>coalesce((select sum(r.qty) from public.inventory_supplier_order_receipts_v1 r where r.line_id=l.id),0)) then raise exception 'supplier_item_already_pending';end if;
  clean:=clean||jsonb_build_array(jsonb_build_object('code',c,'name',nm,'qty',q,'unit',u));
 end loop;
 insert into public.purchase_order_log(branch,supplier_name,order_date,items,items_count,created_by_name,notes)
 values(p_branch,btrim(p_supplier),p_sent_day,clean,jsonb_array_length(clean),(select name from public.staff_accounts where id=a),'مرجع الطلب المرسل: '||btrim(p_reference)) returning id into oid;
 insert into public.inventory_supplier_order_lines_v1(order_id,branch,code,product_name,supplier_name,ordered_qty,unit,sent_day,reference,expected_day,actor_id)
 select oid,p_branch,z->>'code',z->>'name',btrim(p_supplier),(z->>'qty')::numeric,z->>'unit',p_sent_day,btrim(p_reference),p_expected_day,a from jsonb_array_elements(clean) z;
 return jsonb_build_object('saved',true,'order_id',oid,'items_count',jsonb_array_length(clean));
end $$;

create function public.list_inventory_supplier_orders_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); today date:=(now() at time zone 'Africa/Cairo')::date;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 return (with lines as materialized (
 select l.*,coalesce((select sum(qty) from public.inventory_supplier_order_receipts_v1 r where r.line_id=l.id),0) received_qty
 from public.inventory_supplier_order_lines_v1 l where (p_branch is null or l.branch=p_branch)
 ), scoped as (
 select *,greatest(0,ordered_qty-received_qty) remaining_qty from lines
 where (cancelled_at is null and ordered_qty>received_qty) or sent_day>=today-60
 )
 select jsonb_build_object('complete',true,'rows',coalesce(jsonb_agg(to_jsonb(l)-'actor_id'||jsonb_build_object(
 'status',case when cancelled_at is not null then 'cancelled' when remaining_qty=0 then 'received' when received_qty>0 then 'partial' else 'pending' end,
 'receipts',coalesce((select jsonb_agg(to_jsonb(r)-'actor_id' order by r.created_at) from public.inventory_supplier_order_receipts_v1 r where r.line_id=l.id),'[]'::jsonb),
 'candidates',case when cancelled_at is null and remaining_qty>0 then coalesce((select jsonb_agg(to_jsonb(t)) from (
 select h.store,h.serial,h.invoice_day,h.supplier_name,h.supplier_invoice_no,i.line_no,i.code,i.qty,i.bonus,i.return_qty,i.expiry,
 greatest(0,coalesce(i.qty,0)+coalesce(i.bonus,0)-coalesce(i.return_qty,0)) net_qty
 from public.purchase_review_invoices h join public.purchase_review_invoice_lines i using(store,serial)
 left join public.purchase_review_invoice_flags f using(store,serial)
 where h.branch=l.branch and i.code=l.code and lower(btrim(h.supplier_name))=lower(btrim(l.supplier_name)) and h.invoice_day between l.sent_day and today
 and not coalesce(f.excluded,false) and coalesce(i.qty,0)+coalesce(i.bonus,0)-coalesce(i.return_qty,0)>0
 and not exists(select 1 from public.inventory_supplier_order_receipts_v1 r where r.store=i.store and r.serial=i.serial and r.line_no=i.line_no)
 order by h.invoice_day desc,h.store,h.serial,i.line_no limit 20)t),'[]'::jsonb) else '[]'::jsonb end
 ) order by (cancelled_at is null and remaining_qty>0) desc,sent_day desc,code),'[]'::jsonb),
 'pending_lines',count(*) filter(where cancelled_at is null and remaining_qty>0),'overdue_lines',count(*) filter(where cancelled_at is null and remaining_qty>0 and expected_day<today)) from scoped l);
end $$;

create function public.confirm_inventory_supplier_receipt_v1(p_line uuid,p_store text,p_serial text,p_line_no integer,p_qty numeric,p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); l public.inventory_supplier_order_lines_v1%rowtype; received numeric; net numeric;
begin
 if p_qty is null or p_qty<=0 or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'receipt_confirmation_required';end if;
 select * into l from public.inventory_supplier_order_lines_v1 where id=p_line for update;
 if not found or l.cancelled_at is not null then raise exception 'supplier_order_not_open';end if;
 select coalesce(sum(qty),0) into received from public.inventory_supplier_order_receipts_v1 where line_id=l.id;
 select greatest(0,coalesce(i.qty,0)+coalesce(i.bonus,0)-coalesce(i.return_qty,0)) into net
 from public.purchase_review_invoice_lines i join public.purchase_review_invoices h using(store,serial)
 left join public.purchase_review_invoice_flags f using(store,serial)
 where i.store=p_store and i.serial=p_serial and i.line_no=p_line_no and i.code=l.code and h.branch=l.branch
 and lower(btrim(h.supplier_name))=lower(btrim(l.supplier_name)) and h.invoice_day between l.sent_day and (now() at time zone 'Africa/Cairo')::date and not coalesce(f.excluded,false);
 if net is null or p_qty>net or p_qty>l.ordered_qty-received then raise exception 'receipt_quantity_or_invoice_mismatch';end if;
 insert into public.inventory_supplier_order_receipts_v1(line_id,store,serial,line_no,qty,note,actor_id) values(l.id,p_store,p_serial,p_line_no,p_qty,btrim(p_note),a);
 return jsonb_build_object('saved',true,'remaining_qty',l.ordered_qty-received-p_qty);
end $$;

create function public.cancel_inventory_supplier_order_line_v1(p_line uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1();
begin
 if nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then raise exception 'cancel_reason_required';end if;
 update public.inventory_supplier_order_lines_v1 l set cancelled_at=now(),cancel_reason=btrim(p_reason) where id=p_line and cancelled_at is null and ordered_qty>coalesce((select sum(qty) from public.inventory_supplier_order_receipts_v1 where line_id=l.id),0);
 if not found then raise exception 'supplier_order_not_open';end if;
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.record_inventory_supplier_order_v1(text,text,date,text,jsonb,date),public.list_inventory_supplier_orders_v1(text),public.confirm_inventory_supplier_receipt_v1(uuid,text,text,integer,numeric,text),public.cancel_inventory_supplier_order_line_v1(uuid,text) from public;
grant execute on function public.record_inventory_supplier_order_v1(text,text,date,text,jsonb,date),public.list_inventory_supplier_orders_v1(text),public.confirm_inventory_supplier_receipt_v1(uuid,text,text,integer,numeric,text),public.cancel_inventory_supplier_order_line_v1(uuid,text) to anon,authenticated,service_role;
