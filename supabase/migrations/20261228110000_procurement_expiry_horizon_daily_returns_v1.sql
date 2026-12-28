-- Extend expiry review to all already-expired lots and the next four calendar months.
create or replace function public.dawaa_inventory_expiry_control_v1(p_expected_day date default null,p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare
 v_actor uuid:=public.procurement_reader_v1();
 v_up uuid:=public.dawaa_inventory_current_upload_v1(false);
 v_today date:=(now() at time zone 'Africa/Cairo')::date;
 v_month date:=date_trunc('month',v_today)::date;
 v_next date:=(date_trunc('month',v_today)+interval '1 month')::date;
 v_horizon_end date:=((date_trunc('month',v_today)+interval '5 months')::date-1);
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
    and (store_kind='expiry' or expiry is null or public.dawaa_expiry_end_v1(expiry)<=v_horizon_end)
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
   count(*) filter(where e.unpriced_qty>0 and (e.store_kind='expiry' or e.expiry_status in ('overdue','month'))) unpriced_lines,
   count(*) filter(where e.store_kind<>'expiry' and e.expiry_status='future' and e.expiry_end<=v_horizon_end) upcoming_lines,
   coalesce(sum(known_cost) filter(where e.store_kind<>'expiry' and e.expiry_status='future' and e.expiry_end<=v_horizon_end),0) upcoming_cost,
   count(*) filter(where e.store_kind='expiry' and e.expiry_status='future' and e.expiry_end<=v_horizon_end) store_upcoming_lines,
   coalesce(sum(known_cost) filter(where e.store_kind='expiry' and e.expiry_status='future' and e.expiry_end<=v_horizon_end),0) store_upcoming_cost,
   count(*) filter(where e.expiry_status<>'unknown' and e.expiry_end<=v_horizon_end) supplier_return_lines,
   coalesce(sum(known_cost) filter(where e.expiry_status<>'unknown' and e.expiry_end<=v_horizon_end),0) supplier_return_cost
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
 select jsonb_build_object('complete',true,'day',v_day,'month',v_month,'today',v_today,'horizon_end',v_horizon_end,'stale',v_day<v_today,
  'summary',(select coalesce(jsonb_agg(to_jsonb(s) order by branch),'[]'::jsonb) from summary s),
  'rows',(select coalesce(jsonb_agg(to_jsonb(e) order by branch,store_kind,expiry_end nulls last,known_cost desc,code),'[]'::jsonb) from evidence e),
  'returns',(select coalesce(jsonb_agg(to_jsonb(r) order by created_at desc),'[]'::jsonb) from returns r),
  'unclassified_invoice_returns',(select coalesce(jsonb_agg(to_jsonb(c) order by invoice_day desc,store,serial,line_no),'[]'::jsonb) from candidates c),
  'recovery_verified',false) into v_out;
 return v_out;
end $$;

-- A dedicated audit trail for daily supplier and warehouse delivery mismatches.
create table public.procurement_daily_return_cases_v1(
 id uuid primary key default gen_random_uuid(),
 branch text not null check(branch in ('فرع شكري','فرع الشامي')),
 source_kind text not null check(source_kind in ('supplier','warehouse')),
 source_name text not null check(length(btrim(source_name)) between 1 and 200),
 document_reference text not null check(length(btrim(document_reference)) between 1 and 200),
 occurred_on date not null,
 issue_kind text not null check(issue_kind in ('wrong_item','quantity_mismatch')),
 expected_code text,
 expected_name text not null check(length(btrim(expected_name)) between 1 and 200),
 expected_quantity numeric(12,3) not null check(expected_quantity>=0),
 received_code text,
 received_name text not null check(length(btrim(received_name)) between 1 and 200),
 received_quantity numeric(12,3) not null check(received_quantity>=0),
 unit_cost numeric(16,2) not null check(unit_cost>0),
 status text not null default 'open' check(status in ('open','sent','replacement_received','credit_received','cash_received','rejected','closed')),
 note text not null check(length(btrim(note)) between 1 and 1000),
 resolution_reference text,
 status_note text not null default '',
 created_by uuid not null,
 updated_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(expected_quantity>0 or received_quantity>0),
 check(issue_kind<>'quantity_mismatch' or expected_quantity<>received_quantity),
 check(issue_kind<>'wrong_item' or lower(btrim(expected_name))<>lower(btrim(received_name)) or coalesce(lower(btrim(expected_code)),'')<>coalesce(lower(btrim(received_code)),''))
);
create index procurement_daily_return_cases_status_idx_v1 on public.procurement_daily_return_cases_v1(branch,status,created_at desc);
create table public.procurement_daily_return_events_v1(
 id uuid primary key default gen_random_uuid(),
 case_id uuid not null references public.procurement_daily_return_cases_v1(id),
 from_status text,
 to_status text not null check(to_status in ('open','sent','replacement_received','credit_received','cash_received','rejected','closed')),
 document_reference text,
 note text not null,
 actor_id uuid not null,
 created_at timestamptz not null default now()
);
create index procurement_daily_return_events_case_idx_v1 on public.procurement_daily_return_events_v1(case_id,created_at desc);
alter table public.procurement_daily_return_cases_v1 enable row level security;
alter table public.procurement_daily_return_events_v1 enable row level security;
revoke all on public.procurement_daily_return_cases_v1,public.procurement_daily_return_events_v1 from public,anon,authenticated;

create or replace function public.record_procurement_daily_return_v1(
 p_branch text,p_source_kind text,p_source_name text,p_document_reference text,p_day date,p_issue_kind text,
 p_expected_code text,p_expected_name text,p_expected_quantity numeric,
 p_received_code text,p_received_name text,p_received_quantity numeric,p_unit_cost numeric,p_note text
) returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.procurement_operator_v1(); rid uuid;
begin
 if a is null then raise exception 'procurement_permission_required';end if;
 if p_branch is null or p_branch not in ('فرع شكري','فرع الشامي') or p_source_kind is null or p_source_kind not in ('supplier','warehouse')
   or nullif(btrim(p_source_name),'') is null or length(p_source_name)>200
   or nullif(btrim(p_document_reference),'') is null or length(p_document_reference)>200
   or p_day is null or p_day>(now() at time zone 'Africa/Cairo')::date
   or p_issue_kind is null or p_issue_kind not in ('wrong_item','quantity_mismatch')
   or nullif(btrim(p_expected_name),'') is null or length(p_expected_name)>200
   or nullif(btrim(p_received_name),'') is null or length(p_received_name)>200
   or p_expected_quantity is null or p_received_quantity is null or p_expected_quantity<0 or p_received_quantity<0
   or p_unit_cost is null or p_unit_cost<=0 or p_unit_cost<>round(p_unit_cost,2)
   or (p_expected_code is not null and length(p_expected_code)>80) or (p_received_code is not null and length(p_received_code)>80)
   or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'procurement_daily_return_invalid';end if;
 if p_expected_quantity=0 and p_received_quantity=0 then raise exception 'procurement_daily_return_empty_quantity';end if;
 if p_issue_kind='quantity_mismatch' and p_expected_quantity=p_received_quantity then raise exception 'procurement_daily_return_no_quantity_difference';end if;
 if p_issue_kind='quantity_mismatch' and (
   (nullif(btrim(p_expected_code),'') is not null and nullif(btrim(p_received_code),'') is not null and lower(btrim(p_expected_code))<>lower(btrim(p_received_code)))
   or ((nullif(btrim(p_expected_code),'') is null or nullif(btrim(p_received_code),'') is null) and lower(btrim(p_expected_name))<>lower(btrim(p_received_name)))
 ) then raise exception 'procurement_daily_return_product_mismatch';end if;
 if p_issue_kind='wrong_item' and lower(btrim(p_expected_name))=lower(btrim(p_received_name))
   and coalesce(lower(btrim(p_expected_code)),'')=coalesce(lower(btrim(p_received_code)),'') then raise exception 'procurement_daily_return_same_item';end if;
 insert into public.procurement_daily_return_cases_v1(
  branch,source_kind,source_name,document_reference,occurred_on,issue_kind,expected_code,expected_name,expected_quantity,
  received_code,received_name,received_quantity,unit_cost,note,created_by,updated_by
 ) values(
  p_branch,p_source_kind,btrim(p_source_name),btrim(p_document_reference),p_day,p_issue_kind,nullif(btrim(p_expected_code),''),btrim(p_expected_name),p_expected_quantity,
  nullif(btrim(p_received_code),''),btrim(p_received_name),p_received_quantity,p_unit_cost,btrim(p_note),a,a
 ) returning id into rid;
 insert into public.procurement_daily_return_events_v1(case_id,from_status,to_status,document_reference,note,actor_id)
 values(rid,null,'open',btrim(p_document_reference),btrim(p_note),a);
 return jsonb_build_object('saved',true,'id',rid);
end $$;

create or replace function public.update_procurement_daily_return_v1(p_id uuid,p_status text,p_reference text,p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.procurement_operator_v1(); r public.procurement_daily_return_cases_v1%rowtype;
begin
 if a is null then raise exception 'procurement_permission_required';end if;
 if p_id is null or p_status is null or p_status not in ('sent','replacement_received','credit_received','cash_received','rejected','closed')
   or nullif(btrim(p_note),'') is null or length(p_note)>1000
   or (p_reference is not null and length(p_reference)>200)
   or (p_status in ('sent','replacement_received','credit_received','cash_received') and nullif(btrim(p_reference),'') is null)
   then raise exception 'procurement_daily_return_action_invalid';end if;
 select * into r from public.procurement_daily_return_cases_v1 where id=p_id for update;
 if not found then raise exception 'procurement_daily_return_missing';end if;
 if (r.status='open' and p_status not in ('sent','rejected'))
   or (r.status='sent' and p_status not in ('replacement_received','credit_received','cash_received','rejected'))
   or (r.status in ('replacement_received','credit_received','cash_received') and p_status<>'closed')
   then raise exception 'procurement_daily_return_transition_invalid';end if;
 if r.status in ('closed','rejected') then raise exception 'procurement_daily_return_terminal';end if;
 update public.procurement_daily_return_cases_v1 set status=p_status,
   resolution_reference=coalesce(nullif(btrim(p_reference),''),resolution_reference),status_note=btrim(p_note),updated_by=a,updated_at=now()
 where id=p_id;
 insert into public.procurement_daily_return_events_v1(case_id,from_status,to_status,document_reference,note,actor_id)
 values(p_id,r.status,p_status,nullif(btrim(p_reference),''),btrim(p_note),a);
 return jsonb_build_object('saved',true);
end $$;

create or replace function public.list_procurement_daily_returns_v1(p_branch text default null,p_status text default 'all',p_search text default '',p_limit integer default 50,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare q text:=lower(trim(coalesce(p_search,''))); result jsonb;
begin
 perform public.procurement_reader_v1();
 if (p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي'))
   or p_status is null or p_status not in ('all','open','sent','replacement_received','credit_received','cash_received','rejected','closed')
   or length(q)>100 or p_limit is null or p_limit<1 or p_limit>100 or p_offset is null or p_offset<0 or p_offset>100000
   then raise exception 'procurement_daily_return_query_invalid';end if;
 with all_rows as materialized (
  select r.*,
   case when issue_kind='wrong_item' then received_quantity else abs(expected_quantity-received_quantity) end difference_quantity,
   (case when issue_kind='wrong_item' then received_quantity else abs(expected_quantity-received_quantity) end)*unit_cost estimated_value
  from public.procurement_daily_return_cases_v1 r
  where (p_branch is null or r.branch=p_branch)
 ), filtered as materialized (
  select * from all_rows r where (p_status='all' or r.status=p_status)
   and (q='' or strpos(lower(concat_ws(' ',r.branch,r.source_name,r.document_reference,r.expected_name,r.expected_code,r.received_name,r.received_code,r.note,r.status)),q)>0)
 ), page_rows as (
  select f.*,
   coalesce((select jsonb_agg(to_jsonb(e)-'actor_id' order by e.created_at desc) from public.procurement_daily_return_events_v1 e where e.case_id=f.id),'[]'::jsonb) events
  from filtered f order by f.created_at desc,f.id limit p_limit offset p_offset
 )
 select jsonb_build_object(
  'complete',true,
  'total',(select count(*) from filtered),
  'rows',coalesce((select jsonb_agg((to_jsonb(p)-'created_by'-'updated_by') order by p.created_at desc,p.id) from page_rows p),'[]'::jsonb),
  'summary',(select jsonb_build_object(
   'open_count',count(*) filter(where status='open'),
   'active_count',count(*) filter(where status not in ('closed','rejected')),
   'active_value',coalesce(sum(estimated_value) filter(where status not in ('closed','rejected')),0),
   'awaiting_resolution',count(*) filter(where status='sent')
  ) from all_rows)
 ) into result;
 return result;
end $$;

revoke all on function public.record_procurement_daily_return_v1(text,text,text,text,date,text,text,text,numeric,text,text,numeric,numeric,text) from public,anon,authenticated;
revoke all on function public.update_procurement_daily_return_v1(uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.list_procurement_daily_returns_v1(text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.record_procurement_daily_return_v1(text,text,text,text,date,text,text,text,numeric,text,text,numeric,numeric,text) to anon,authenticated,service_role;
grant execute on function public.update_procurement_daily_return_v1(uuid,text,text,text) to anon,authenticated,service_role;
grant execute on function public.list_procurement_daily_returns_v1(text,text,text,integer,integer) to anon,authenticated,service_role;
notify pgrst,'reload schema';
