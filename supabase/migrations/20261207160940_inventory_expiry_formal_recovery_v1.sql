
alter table public.inventory_expiry_return_reviews_v1 add column formal_return_id uuid;
create unique index inventory_expiry_formal_review_once_v1 on public.inventory_expiry_return_reviews_v1(formal_return_id) where voided_at is null and formal_return_id is not null;

create function public.inventory_expiry_formal_evidence_v1(p_return uuid)
returns jsonb language sql stable set search_path to 'public','pg_catalog' as $$
 select jsonb_build_object('source_kind','formal','formal_return_id',r.id,'store','مستند مرتجع رسمي','serial',coalesce(r.invoice_number,r.return_number,r.id::text),'line_no',0,'branch',r.branch,'invoice_day',(r.returned_at at time zone 'Africa/Cairo')::date,'supplier',r.supplier_name,'supplier_invoice_no',i.supplier_invoice_number,'system_invoice_no',i.system_invoice_number,'code','FORMAL','name','مرتجع رسمي '||coalesce(r.return_number,r.id::text),'expiry',null,'return_qty',null,'buy_price',null,'estimated_value',r.total_returned_value,'return_number',r.return_number,'items',r.items,'return_reason',r.return_reason,'returned_at',r.returned_at,'purchase_invoice_id',r.purchase_invoice_id)
 from public.purchase_returns r left join public.purchase_invoices i on i.id=r.purchase_invoice_id
 where r.id=p_return and r.status='returned' and r.returned_at is not null and (r.returned_at at time zone 'Africa/Cairo')::date<=(now() at time zone 'Africa/Cairo')::date
 and r.branch in ('فرع شكري','فرع الشامي') and coalesce(r.return_reason,'') ~* '(expir|اكسبير|إكسبير|صلاحية|منتهي|منتهى)' and r.total_returned_value>0
 and nullif(btrim(r.supplier_name),'') is not null
$$;
revoke all on function public.inventory_expiry_formal_evidence_v1(uuid) from public,anon,authenticated;

create function public.inventory_expiry_review_source_v1(r public.inventory_expiry_return_reviews_v1)
returns jsonb language sql stable set search_path to 'public','pg_catalog' as $$
 select case when r.formal_return_id is not null then public.inventory_expiry_formal_evidence_v1(r.formal_return_id) else public.inventory_expiry_invoice_line_evidence_v1(r.store,r.serial,r.line_no) end
$$;
revoke all on function public.inventory_expiry_review_source_v1(public.inventory_expiry_return_reviews_v1) from public,anon,authenticated;

create function public.review_inventory_expiry_formal_v1(p_return uuid,p_evidence jsonb,p_cost numeric,p_reference text,p_note text)
returns jsonb language plpgsql security definer set search_path to 'public','pg_catalog' as $$
declare a uuid:=public.purchase_review_actor_v1(); e jsonb; rid uuid;
begin
 if p_cost is null or p_cost<=0 or p_cost<>round(p_cost,2) or nullif(btrim(p_reference),'') is null or length(p_reference)>200 or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'expiry_review_confirmation_required';end if;
 perform 1 from public.purchase_returns where id=p_return for update;
 e:=public.inventory_expiry_formal_evidence_v1(p_return);
 if e is null or e is distinct from p_evidence or p_cost>(e->>'estimated_value')::numeric then raise exception 'formal_return_source_or_value_changed';end if;
 perform pg_advisory_xact_lock(hashtextextended('expiry_supplier:'||(e->>'branch')||':'||lower(btrim(e->>'supplier')),0));
 -- Block same supplier invoice overlap; unresolved identifier mismatch requires manual verification, not auto merge.
 if exists(select 1 from public.inventory_expiry_return_reviews_v1 r where r.voided_at is null and r.decision='expiry' and r.formal_return_id is null and r.branch=e->>'branch' and lower(btrim(r.supplier))=lower(btrim(e->>'supplier')) and (r.serial in (e->>'serial',e->>'supplier_invoice_no',e->>'system_invoice_no') or r.source_evidence->>'supplier_invoice_no' in (e->>'serial',e->>'supplier_invoice_no',e->>'system_invoice_no'))) then raise exception 'possible_invoice_return_duplicate_review_first';end if;
 insert into public.inventory_expiry_return_reviews_v1(store,serial,line_no,branch,supplier,invoice_day,code,source_evidence,decision,confirmed_cost,return_reference,note,actor_id,formal_return_id)
 values('formal_return',p_return::text,0,e->>'branch',e->>'supplier',(e->>'invoice_day')::date,'FORMAL',e,'expiry',p_cost,btrim(p_reference),btrim(p_note),a,p_return) returning id into rid;
 return jsonb_build_object('saved',true,'review_id',rid);
end $$;
revoke all on function public.review_inventory_expiry_formal_v1(uuid,jsonb,numeric,text,text) from public;
grant execute on function public.review_inventory_expiry_formal_v1(uuid,jsonb,numeric,text,text) to anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.record_inventory_expiry_recovery_v1(p_review uuid, p_kind text, p_amount numeric, p_day date, p_reference text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a uuid:=public.purchase_review_actor_v1(); r public.inventory_expiry_return_reviews_v1%rowtype; used numeric; eid uuid;
begin
 if p_kind is null or p_kind not in ('cash','credit','loss') or p_amount is null or p_amount<=0 or p_amount<>round(p_amount,2) or p_day is null or p_day>(now() at time zone 'Africa/Cairo')::date or nullif(btrim(p_reference),'') is null or length(p_reference)>200 or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'expiry_recovery_confirmation_required';end if;
 select * into r from public.inventory_expiry_return_reviews_v1 where id=p_review for update;
 if not found or r.voided_at is not null or r.decision<>'expiry' then raise exception 'expiry_review_not_active';end if;
 if p_day<r.invoice_day or public.inventory_expiry_review_source_v1(r) is distinct from r.source_evidence then raise exception 'expiry_return_source_changed';end if;
 select coalesce(sum(amount),0) into used from public.inventory_expiry_recovery_events_v1 where review_id=r.id and voided_at is null;
 if used+p_amount>r.confirmed_cost then raise exception 'expiry_recovery_exceeds_confirmed_cost';end if;
 insert into public.inventory_expiry_recovery_events_v1(review_id,branch,supplier_key,kind,amount,event_day,document_reference,note,actor_id) values(r.id,r.branch,lower(btrim(r.supplier)),p_kind,p_amount,p_day,btrim(p_reference),btrim(p_note),a) returning id into eid;
 return jsonb_build_object('saved',true,'event_id',eid,'remaining',r.confirmed_cost-used-p_amount);
end $function$;
CREATE OR REPLACE FUNCTION public.list_inventory_expiry_recovery_v1(p_branch text DEFAULT NULL::text, p_month date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a uuid:=public.purchase_review_actor_v1(); today date:=(now() at time zone 'Africa/Cairo')::date; m date:=date_trunc('month',coalesce(p_month,(now() at time zone 'Africa/Cairo')::date))::date;
begin
 if p_branch is not null and p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'inventory_invalid_branch';end if;
 if m>today or m<date_trunc('month',today-interval '24 months')::date then raise exception 'expiry_month_invalid';end if;
 return (with reviews as materialized (
 select r.*,public.inventory_expiry_review_source_v1(r) is not distinct from r.source_evidence current_evidence,
 coalesce((select sum(amount) from public.inventory_expiry_recovery_events_v1 e where e.review_id=r.id and e.voided_at is null and e.kind='cash'),0) cash,
 coalesce((select sum(amount) from public.inventory_expiry_recovery_events_v1 e where e.review_id=r.id and e.voided_at is null and e.kind='credit'),0) credit,
 coalesce((select sum(amount) from public.inventory_expiry_recovery_events_v1 e where e.review_id=r.id and e.voided_at is null and e.kind='loss'),0) loss,
 coalesce((select jsonb_agg(to_jsonb(e)-'actor_id'-'voided_by' order by e.created_at desc) from public.inventory_expiry_recovery_events_v1 e where e.review_id=r.id),'[]'::jsonb) events
 from public.inventory_expiry_return_reviews_v1 r where r.voided_at is null and (p_branch is null or r.branch=p_branch)
 ), scoped as materialized(
 select *,case when decision='expiry' then confirmed_cost-cash-credit-loss end remaining from reviews
 where (invoice_day>=m and invoice_day<m+interval '1 month') or (invoice_day<m and decision='expiry' and confirmed_cost>cash+credit+loss)
 ), candidates as materialized(
 select public.inventory_expiry_invoice_line_evidence_v1(h.store,h.serial,l.line_no) evidence
 from public.purchase_review_invoices h join public.purchase_review_invoice_lines l using(store,serial)
 left join public.purchase_review_invoice_flags f using(store,serial)
 where h.branch in ('فرع شكري','فرع الشامي') and (p_branch is null or h.branch=p_branch) and h.invoice_day>=m and h.invoice_day<m+interval '1 month' and h.invoice_day<=today and l.return_qty>0 and not coalesce(f.excluded,false)
 and not exists(select 1 from reviews r where r.store=h.store and r.serial=h.serial and r.line_no=l.line_no)
 )
 select jsonb_build_object('complete',true,'month',m,
 'candidates',(select coalesce(jsonb_agg(evidence order by evidence->>'invoice_day' desc,evidence->>'store',evidence->>'serial',evidence->>'line_no'),'[]'::jsonb) from candidates),
 'formal_candidates',(select coalesce(jsonb_agg(e order by e->>'invoice_day' desc),'[]'::jsonb) from (select public.inventory_expiry_formal_evidence_v1(r.id) e from public.purchase_returns r where (p_branch is null or r.branch=p_branch) and r.status='returned' and (r.returned_at at time zone 'Africa/Cairo')::date<m+interval '1 month' and not exists(select 1 from reviews x where x.formal_return_id=r.id)) z where e is not null),
 'reviews',(select coalesce(jsonb_agg(to_jsonb(s)-'actor_id'-'voided_by' order by invoice_day desc,store,serial,line_no),'[]'::jsonb) from scoped s),
 'summary',(select jsonb_build_object('confirmed_cost',coalesce(sum(confirmed_cost) filter(where decision='expiry' and current_evidence),0),'cash',coalesce(sum(cash) filter(where decision='expiry' and current_evidence),0),'credit',coalesce(sum(credit) filter(where decision='expiry' and current_evidence),0),'loss',coalesce(sum(loss) filter(where decision='expiry' and current_evidence),0),'remaining',coalesce(sum(remaining) filter(where decision='expiry' and current_evidence),0),'changed_sources',count(*) filter(where not current_evidence)) from scoped),
 'formal_returns_count',(select count(*) from public.purchase_returns where (p_branch is null or branch=p_branch) and coalesce(return_reason,'') ~* '(expir|اكسبير|إكسبير|صلاحية|منتهي|منتهى)'))
 );
end $function$;
CREATE OR REPLACE FUNCTION public.review_inventory_expiry_return_v1(p_store text, p_serial text, p_line integer, p_evidence jsonb, p_decision text, p_cost numeric, p_reference text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a uuid:=public.purchase_review_actor_v1(); e jsonb; rid uuid; cap numeric;
begin
 if p_decision is null or p_decision not in ('expiry','other') or nullif(btrim(p_note),'') is null or length(p_note)>1000 then raise exception 'expiry_review_confirmation_required';end if;
 perform pg_advisory_xact_lock(hashtextextended('expiry_return:'||p_store||':'||p_serial||':'||p_line,0));
 e:=public.inventory_expiry_invoice_line_evidence_v1(p_store,p_serial,p_line);
 if e is null or e is distinct from p_evidence then raise exception 'expiry_return_source_changed';end if;
 if nullif(btrim(e->>'code'),'') is null or nullif(btrim(e->>'supplier'),'') is null then raise exception 'expiry_return_identity_missing';end if;
 perform pg_advisory_xact_lock(hashtextextended('expiry_supplier:'||(e->>'branch')||':'||lower(btrim(e->>'supplier')),0));
 if p_decision='expiry' then
  cap:=(e->>'estimated_value')::numeric;
  if p_cost is null or p_cost<=0 or p_cost<>round(p_cost,2) or cap is null or p_cost>cap or nullif(btrim(p_reference),'') is null or length(p_reference)>200 then raise exception 'expiry_return_cost_or_document_invalid';end if;
  if exists(select 1 from public.purchase_returns r where r.branch=e->>'branch' and lower(btrim(r.supplier_name))=lower(btrim(e->>'supplier')) and r.status is distinct from 'rejected' and nullif(btrim(r.invoice_number),'') is not null and (r.invoice_number in (e->>'serial',e->>'supplier_invoice_no') or exists(select 1 from public.purchase_invoices pi where pi.id=r.purchase_invoice_id and (pi.system_invoice_number in (e->>'serial',e->>'supplier_invoice_no') or pi.supplier_invoice_number in (e->>'serial',e->>'supplier_invoice_no'))))) then raise exception 'possible_formal_return_duplicate_review_first';end if;
 end if;
 insert into public.inventory_expiry_return_reviews_v1(store,serial,line_no,branch,supplier,invoice_day,code,source_evidence,decision,confirmed_cost,return_reference,note,actor_id)
 values(p_store,p_serial,p_line,e->>'branch',e->>'supplier',(e->>'invoice_day')::date,e->>'code',e,p_decision,case when p_decision='expiry' then p_cost end,case when p_decision='expiry' then btrim(p_reference) end,btrim(p_note),a) returning id into rid;
 return jsonb_build_object('saved',true,'review_id',rid);
end $function$;
CREATE OR REPLACE FUNCTION public.update_purchase_return_status_v1(p_return_id uuid, p_new_status text, p_note text DEFAULT NULL::text)
 RETURNS purchase_returns
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_account public.staff_accounts%rowtype;
  v_row public.purchase_returns%rowtype;
begin
  select * into v_account from public.staff_accounts
  where id = public.dawaa_current_staff_account_id_strict()
    and coalesce(active,false) and coalesce(can_login,false);
  if not found then raise exception using errcode='42501', message='active staff actor required'; end if;

  if not (public.dawaa_actor_is_top_management_v1() or public.dawaa_current_actor_can(array['manage_purchases'])) then
    raise exception using errcode='42501', message='not authorized to change return status';
  end if;

  if p_new_status not in ('pending','under_review','approved','returned','rejected') then
    raise exception using errcode='22023', message='invalid return status';
  end if;

  select * into v_row from public.purchase_returns where id=p_return_id for update;
  if not found then raise exception using errcode='22023', message='return not found'; end if;
  if v_row.status='returned' then
    if p_new_status='returned' then return v_row; end if;
    raise exception 'returned_document_requires_accounting_reversal';
  end if;
  update public.purchase_returns set
    status = p_new_status,
    status_history = status_history || jsonb_build_array(jsonb_build_object('status', p_new_status, 'changed_by', v_account.name, 'changed_at', now(), 'note', p_note)),
    reviewed_by_staff_id = case when p_new_status = 'under_review' then public.dawaa_current_staff_subject_uuid_v1() else reviewed_by_staff_id end,
    reviewed_by_name = case when p_new_status = 'under_review' then v_account.name else reviewed_by_name end,
    approved_by_staff_id = case when p_new_status = 'approved' then public.dawaa_current_staff_subject_uuid_v1() else approved_by_staff_id end,
    approved_by_name = case when p_new_status = 'approved' then v_account.name else approved_by_name end,
    returned_at = case when p_new_status = 'returned' then now() else returned_at end,
    updated_at = now()
  where id = p_return_id
  returning * into v_row;

  if v_row.id is null then raise exception using errcode='22023', message='return not found'; end if;

  -- لما يتأكد إن المرتجع رجع فعليًا للمورد، حدّث قيمة المرتجع على الفاتورة
  -- الأصلية عشان صافي المشتريات في التقارير يبقى صحيح تلقائيًا.
  if p_new_status = 'returned' and v_row.purchase_invoice_id is not null then
    update public.purchase_invoices
    set returned_value = coalesce(returned_value, 0) + v_row.total_returned_value
    where id = v_row.purchase_invoice_id;
  end if;

  return v_row;
end;
$function$;