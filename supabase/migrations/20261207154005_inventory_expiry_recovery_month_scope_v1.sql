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
 select r.*,public.inventory_expiry_invoice_line_evidence_v1(r.store,r.serial,r.line_no) is not distinct from r.source_evidence current_evidence,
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
 'reviews',(select coalesce(jsonb_agg(to_jsonb(s)-'actor_id'-'voided_by' order by invoice_day desc,store,serial,line_no),'[]'::jsonb) from scoped s),
 'summary',(select jsonb_build_object('confirmed_cost',coalesce(sum(confirmed_cost) filter(where decision='expiry' and current_evidence),0),'cash',coalesce(sum(cash) filter(where decision='expiry' and current_evidence),0),'credit',coalesce(sum(credit) filter(where decision='expiry' and current_evidence),0),'loss',coalesce(sum(loss) filter(where decision='expiry' and current_evidence),0),'remaining',coalesce(sum(remaining) filter(where decision='expiry' and current_evidence),0),'changed_sources',count(*) filter(where not current_evidence)) from scoped),
 'formal_returns_count',(select count(*) from public.purchase_returns where (p_branch is null or branch=p_branch) and coalesce(return_reason,'') ~* '(expir|اكسبير|إكسبير|صلاحية|منتهي|منتهى)'))
 );
end $function$;
