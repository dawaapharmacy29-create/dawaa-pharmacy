
create table public.inventory_expiry_return_reviews_v1(
 id uuid primary key default gen_random_uuid(),store text not null,serial text not null,line_no integer not null,
 branch text not null check(branch in ('فرع شكري','فرع الشامي')),supplier text not null,invoice_day date not null,
 code text not null,source_evidence jsonb not null,decision text not null check(decision in ('expiry','other')),
 confirmed_cost numeric(16,2),return_reference text,note text not null,actor_id uuid not null,created_at timestamptz not null default now(),
 voided_at timestamptz,voided_by uuid,void_reason text,
 check((decision='expiry' and confirmed_cost>0 and return_reference is not null) or (decision='other' and confirmed_cost is null and return_reference is null))
);
create unique index inventory_expiry_return_review_active_v1 on public.inventory_expiry_return_reviews_v1(store,serial,line_no) where voided_at is null;
create table public.inventory_expiry_recovery_events_v1(
 id uuid primary key default gen_random_uuid(),review_id uuid not null references public.inventory_expiry_return_reviews_v1(id),
 branch text not null,supplier_key text not null,kind text not null check(kind in ('cash','credit','loss')),
 amount numeric(16,2) not null check(amount>0),event_day date not null,document_reference text not null,note text not null,
 actor_id uuid not null,created_at timestamptz not null default now(),voided_at timestamptz,voided_by uuid,void_reason text
);
create unique index inventory_expiry_recovery_document_once_v1 on public.inventory_expiry_recovery_events_v1(branch,supplier_key,lower(btrim(document_reference))) where voided_at is null;
create index inventory_expiry_recovery_review_idx_v1 on public.inventory_expiry_recovery_events_v1(review_id);
alter table public.inventory_expiry_return_reviews_v1 enable row level security;
alter table public.inventory_expiry_recovery_events_v1 enable row level security;
revoke all on public.inventory_expiry_return_reviews_v1,public.inventory_expiry_recovery_events_v1 from public,anon,authenticated;

create function public.inventory_expiry_invoice_line_evidence_v1(p_store text,p_serial text,p_line integer)
returns jsonb language sql stable set search_path to 'public','pg_catalog' as $$
 select jsonb_build_object('store',h.store,'serial',h.serial,'line_no',l.line_no,'branch',h.branch,'invoice_day',h.invoice_day,'supplier',h.supplier_name,'supplier_invoice_no',h.supplier_invoice_no,'code',l.code,'name',l.name,'expiry',l.expiry,'return_qty',l.return_qty,'buy_price',l.buy_price,'estimated_value',case when l.buy_price>0 then round(l.return_qty*l.buy_price,2) end)
 from public.purchase_review_invoices h join public.purchase_review_invoice_lines l using(store,serial)
 left join public.purchase_review_invoice_flags f using(store,serial)
 where h.store=p_store and h.serial=p_serial and l.line_no=p_line and l.return_qty>0 and not coalesce(f.excluded,false)
 and h.branch in ('فرع شكري','فرع الشامي') and h.invoice_day<=(now() at time zone 'Africa/Cairo')::date
$$;
revoke all on function public.inventory_expiry_invoice_line_evidence_v1(text,text,integer) from public,anon,authenticated;

create function public.review_inventory_expiry_return_v1(p_store text,p_serial text,p_line integer,p_evidence jsonb,p_decision text,p_cost numeric,p_reference text,p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); e jsonb; rid uuid; cap numeric;
begin
 if p_decision is null or p_decision not in ('expiry','other') or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'expiry_review_confirmation_required';end if;
 perform pg_advisory_xact_lock(hashtextextended('expiry_return:'||p_store||':'||p_serial||':'||p_line,0));
 e:=public.inventory_expiry_invoice_line_evidence_v1(p_store,p_serial,p_line);
 if e is null or e is distinct from p_evidence then raise exception 'expiry_return_source_changed';end if;
 if nullif(btrim(e->>'code'),'') is null or nullif(btrim(e->>'supplier'),'') is null then raise exception 'expiry_return_identity_missing';end if;
 if p_decision='expiry' then
  cap:=(e->>'estimated_value')::numeric;
  if p_cost is null or p_cost<=0 or p_cost<>round(p_cost,2) or cap is null or p_cost>cap or nullif(btrim(p_reference),'') is null or length(p_reference)>200 then raise exception 'expiry_return_cost_or_document_invalid';end if;
  if exists(select 1 from public.purchase_returns r where r.branch=e->>'branch' and lower(btrim(r.supplier_name))=lower(btrim(e->>'supplier')) and r.status is distinct from 'rejected' and nullif(btrim(r.invoice_number),'') is not null and r.invoice_number in (e->>'serial',e->>'supplier_invoice_no')) then raise exception 'possible_formal_return_duplicate_review_first';end if;
 end if;
 insert into public.inventory_expiry_return_reviews_v1(store,serial,line_no,branch,supplier,invoice_day,code,source_evidence,decision,confirmed_cost,return_reference,note,actor_id)
 values(p_store,p_serial,p_line,e->>'branch',e->>'supplier',(e->>'invoice_day')::date,e->>'code',e,p_decision,case when p_decision='expiry' then p_cost end,case when p_decision='expiry' then btrim(p_reference) end,btrim(p_note),a) returning id into rid;
 return jsonb_build_object('saved',true,'review_id',rid);
end $$;

create function public.record_inventory_expiry_recovery_v1(p_review uuid,p_kind text,p_amount numeric,p_day date,p_reference text,p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); r public.inventory_expiry_return_reviews_v1%rowtype; used numeric; eid uuid;
begin
 if p_kind is null or p_kind not in ('cash','credit','loss') or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_day is null or p_day>(now() at time zone 'Africa/Cairo')::date or nullif(btrim(p_reference),'') is null or length(p_reference)>200 or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'expiry_recovery_confirmation_required';end if;
 select * into r from public.inventory_expiry_return_reviews_v1 where id=p_review for update;
 if not found or r.voided_at is not null or r.decision<>'expiry' then raise exception 'expiry_review_not_active';end if;
 if p_day<r.invoice_day or public.inventory_expiry_invoice_line_evidence_v1(r.store,r.serial,r.line_no) is distinct from r.source_evidence then raise exception 'expiry_return_source_changed';end if;
 select coalesce(sum(amount),0) into used from public.inventory_expiry_recovery_events_v1 where review_id=r.id and voided_at is null;
 if used+p_amount>r.confirmed_cost then raise exception 'expiry_recovery_exceeds_confirmed_cost';end if;
 insert into public.inventory_expiry_recovery_events_v1(review_id,branch,supplier_key,kind,amount,event_day,document_reference,note,actor_id) values(r.id,r.branch,lower(btrim(r.supplier)),p_kind,p_amount,p_day,btrim(p_reference),btrim(p_note),a) returning id into eid;
 return jsonb_build_object('saved',true,'event_id',eid,'remaining',r.confirmed_cost-used-p_amount);
end $$;

create function public.void_inventory_expiry_recovery_v1(p_event uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); rid uuid;
begin
 if nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then raise exception 'expiry_void_reason_required';end if;
 select review_id into rid from public.inventory_expiry_recovery_events_v1 where id=p_event and voided_at is null;
 if not found then raise exception 'expiry_recovery_not_active';end if;
 perform 1 from public.inventory_expiry_return_reviews_v1 where id=rid for update;
 update public.inventory_expiry_recovery_events_v1 set voided_at=now(),voided_by=a,void_reason=btrim(p_reason) where id=p_event and voided_at is null;
 if not found then raise exception 'expiry_recovery_not_active';end if;
 return jsonb_build_object('saved',true);
end $$;

create function public.void_inventory_expiry_review_v1(p_review uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); r public.inventory_expiry_return_reviews_v1%rowtype;
begin
 if nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then raise exception 'expiry_void_reason_required';end if;
 select * into r from public.inventory_expiry_return_reviews_v1 where id=p_review for update;
 if not found or r.voided_at is not null then raise exception 'expiry_review_not_active';end if;
 if exists(select 1 from public.inventory_expiry_recovery_events_v1 where review_id=r.id and voided_at is null) then raise exception 'reverse_recovery_before_review';end if;
 update public.inventory_expiry_return_reviews_v1 set voided_at=now(),voided_by=a,void_reason=btrim(p_reason) where id=p_review;
 return jsonb_build_object('saved',true);
end $$;

create function public.list_inventory_expiry_recovery_v1(p_branch text default null,p_month date default null)
returns jsonb language plpgsql stable security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); today date:=(now() at time zone 'Africa/Cairo')::date; m date:=date_trunc('month',coalesce(p_month,(now() at time zone 'Africa/Cairo')::date))::date;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 if m>today or m<date_trunc('month',today-interval '24 months')::date then raise exception 'expiry_month_invalid';end if;
 return (with reviews as materialized (
 select r.*,public.inventory_expiry_invoice_line_evidence_v1(r.store,r.serial,r.line_no) is not distinct from r.source_evidence current_evidence,
 coalesce((select sum(amount) from public.inventory_expiry_recovery_events_v1 e where e.review_id=r.id and e.voided_at is null and e.kind='cash'),0) cash,
 coalesce((select sum(amount) from public.inventory_expiry_recovery_events_v1 e where e.review_id=r.id and e.voided_at is null and e.kind='credit'),0) credit,
 coalesce((select sum(amount) from public.inventory_expiry_recovery_events_v1 e where e.review_id=r.id and e.voided_at is null and e.kind='loss'),0) loss,
 coalesce((select jsonb_agg(to_jsonb(e)-'actor_id'-'voided_by' order by e.created_at desc) from public.inventory_expiry_recovery_events_v1 e where e.review_id=r.id),'[]'::jsonb) events
 from public.inventory_expiry_return_reviews_v1 r where r.voided_at is null and (p_branch is null or r.branch=p_branch)
 ), scoped as materialized(
 select *,case when decision='expiry' then confirmed_cost-cash-credit-loss end remaining from reviews
 where (invoice_day>=m and invoice_day<m+interval '1 month') or (decision='expiry' and confirmed_cost>cash+credit+loss)
 ), candidates as materialized(
 select public.inventory_expiry_invoice_line_evidence_v1(h.store,h.serial,l.line_no) evidence
 from public.purchase_review_invoices h join public.purchase_review_invoice_lines l using(store,serial)
 left join public.purchase_review_invoice_flags f using(store,serial)
 where h.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or h.branch=p_branch) and h.invoice_day>=m and h.invoice_day<m+interval '1 month' and h.invoice_day<=today and l.return_qty>0 and not coalesce(f.excluded,false)
 and not exists(select 1 from reviews r where r.store=h.store and r.serial=h.serial and r.line_no=l.line_no)
 )
 select jsonb_build_object('complete',true,'month',m,
 'candidates',(select coalesce(jsonb_agg(evidence order by evidence->>'invoice_day' desc,evidence->>'store',evidence->>'serial',evidence->>'line_no'),'[]'::jsonb) from candidates),
 'reviews',(select coalesce(jsonb_agg(to_jsonb(s)-'actor_id'-'voided_by' order by invoice_day desc,store,serial,line_no),'[]'::jsonb) from scoped s),
 'summary',(select jsonb_build_object('confirmed_cost',coalesce(sum(confirmed_cost) filter(where decision='expiry' and current_evidence),0),'cash',coalesce(sum(cash) filter(where decision='expiry' and current_evidence),0),'credit',coalesce(sum(credit) filter(where decision='expiry' and current_evidence),0),'loss',coalesce(sum(loss) filter(where decision='expiry' and current_evidence),0),'remaining',coalesce(sum(remaining) filter(where decision='expiry' and current_evidence),0),'changed_sources',count(*) filter(where not current_evidence)) from scoped),
 'formal_returns_count',(select count(*) from public.purchase_returns where (p_branch is null or branch=p_branch) and coalesce(return_reason,'') ~* '(expir|اكسبير|إكسبير|صلاحية|منتهي|منتهى)'))
 );
end $$;
revoke all on function public.review_inventory_expiry_return_v1(text,text,integer,jsonb,text,numeric,text,text),public.record_inventory_expiry_recovery_v1(uuid,text,numeric,date,text,text),public.void_inventory_expiry_recovery_v1(uuid,text),public.void_inventory_expiry_review_v1(uuid,text),public.list_inventory_expiry_recovery_v1(text,date) from public;
grant execute on function public.review_inventory_expiry_return_v1(text,text,integer,jsonb,text,numeric,text,text),public.record_inventory_expiry_recovery_v1(uuid,text,numeric,date,text,text),public.void_inventory_expiry_recovery_v1(uuid,text),public.void_inventory_expiry_review_v1(uuid,text),public.list_inventory_expiry_recovery_v1(text,date) to anon,authenticated,service_role;
