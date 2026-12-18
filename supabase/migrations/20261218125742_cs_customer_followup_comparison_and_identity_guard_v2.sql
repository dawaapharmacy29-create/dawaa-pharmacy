-- Read model: equal-duration purchase comparison after first recorded lead outreach
-- in the current operational cycle (26th to 25th). A same-day sale is never credited.
-- The last available completed invoice day is the minimum across the verified scope.
CREATE OR REPLACE FUNCTION internal.cs_followup_purchase_comparison_v2(p_code text,p_branches text[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO pg_catalog,public AS $$
 WITH today AS (
   SELECT (now() AT TIME ZONE 'Africa/Cairo')::date AS d
 ), cycle AS (
   SELECT CASE WHEN extract(day from d)>=26 THEN (date_trunc('month',d)::date+25)
      ELSE (date_trunc('month',d)-interval '1 month')::date+25 END AS start_day,d FROM today
 ), anchor AS MATERIALIZED (
   SELECT (f.created_at AT TIME ZONE 'Africa/Cairo')::date AS contact_day, f.created_at, f.reach, f.outcome, f.staff_name
   FROM public.cs_lead_followups_v1 f CROSS JOIN cycle c
   WHERE f.code=p_code AND f.branch=ANY(p_branches)
     AND f.created_at>=c.start_day::timestamp AT TIME ZONE 'Africa/Cairo' AND f.created_at<=now()
   ORDER BY f.created_at,f.id LIMIT 1
 ), coverage AS (
   SELECT CASE WHEN count(v.last_day)=cardinality(p_branches) THEN min(v.last_day) END AS cutoff
   FROM unnest(p_branches) b(branch)
   LEFT JOIN LATERAL (
      SELECT (i.invoice_date AT TIME ZONE 'Africa/Cairo')::date AS last_day
      FROM public.dawaa_sales_invoices_dashboard_v1 i CROSS JOIN today t
      WHERE i.branch=b.branch AND i.invoice_date < t.d::timestamp AT TIME ZONE 'Africa/Cairo'
      ORDER BY i.invoice_date DESC LIMIT 1
   ) v ON true
 ), observation AS (
   SELECT a.*,c.cutoff,
      CASE WHEN c.cutoff IS NOT NULL THEN greatest(0,least(60,c.cutoff-a.contact_day))::integer END AS observed_days
   FROM anchor a CROSS JOIN coverage c
 ), daily AS MATERIALIZED (
   SELECT (i.invoice_date AT TIME ZONE 'Africa/Cairo')::date AS purchase_day,
      sum(coalesce(i.net_amount,i.total_amount,0)) AS net,
      count(*) FILTER(WHERE coalesce(i.net_amount,i.total_amount,0)>0) AS invoices,
      bool_or(coalesce(i.net_amount,i.total_amount,0)>0) AS bought
   FROM public.dawaa_sales_invoices_dashboard_v1 i CROSS JOIN observation w
   WHERE nullif(btrim(i.customer_code),'')=p_code AND i.branch=ANY(p_branches)
      AND i.invoice_date>=(w.contact_day-60)::timestamp AT TIME ZONE 'Africa/Cairo'
      AND i.invoice_date<=(now()) 
      AND i.invoice_date<((greatest(w.contact_day,least(w.contact_day+60,w.cutoff))+1)::timestamp AT TIME ZONE 'Africa/Cairo')
   GROUP BY 1
 ), result AS (
   SELECT w.*,
     coalesce(sum(d.net) FILTER(WHERE d.purchase_day BETWEEN w.contact_day-60 AND w.contact_day-31),0) AS prior_30,
     coalesce(sum(d.net) FILTER(WHERE d.purchase_day BETWEEN w.contact_day-30 AND w.contact_day-1),0) AS last_30,
     coalesce(sum(d.net) FILTER(WHERE d.purchase_day=w.contact_day),0) AS same_day,
     CASE WHEN w.cutoff IS NOT NULL AND w.observed_days>0 THEN coalesce(sum(d.net) FILTER(WHERE d.purchase_day BETWEEN w.contact_day-w.observed_days AND w.contact_day-1),0) END AS matched_before,
     CASE WHEN w.cutoff IS NOT NULL AND w.observed_days>0 THEN coalesce(sum(d.net) FILTER(WHERE d.purchase_day BETWEEN w.contact_day+1 AND w.contact_day+w.observed_days),0) END AS after_net,
     CASE WHEN w.cutoff IS NOT NULL AND w.observed_days>0 THEN count(*) FILTER(WHERE d.bought AND d.purchase_day BETWEEN w.contact_day+1 AND w.contact_day+w.observed_days) END AS after_purchase_days,
     CASE WHEN w.cutoff IS NOT NULL AND w.observed_days>0 THEN coalesce(sum(d.invoices) FILTER(WHERE d.purchase_day BETWEEN w.contact_day+1 AND w.contact_day+w.observed_days),0) END AS after_invoices
   FROM observation w LEFT JOIN daily d ON true
   GROUP BY w.contact_day,w.created_at,w.reach,w.outcome,w.staff_name,w.cutoff,w.observed_days
 ) SELECT to_jsonb(r)||jsonb_build_object('change_pct',CASE WHEN matched_before>0 AND after_net IS NOT NULL THEN round((after_net/matched_before-1)*100,1) END,'target_60_day',contact_day+60) FROM result r
$$;
REVOKE ALL ON FUNCTION internal.cs_followup_purchase_comparison_v2(text,text[]) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_file_v1(p_branch text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_code text := btrim(coalesce(p_code, ''));
  v_from timestamptz := (((now() at time zone 'Africa/Cairo')::date-364)::timestamp at time zone 'Africa/Cairo');
  v_branches text[];
  v_metrics jsonb;
begin
  if v_code = '' then raise exception 'مفيش كود عميل'; end if;
  v_branches := internal.cs_customer_scope_v2(p_branch,v_code);
  v_metrics := internal.cs_purchase_metrics_v2(v_code,v_branches);
  return jsonb_build_object(
    'branches', v_branches,
    'identity_review', exists(select 1 from public.cs_customer_profile_v1 p where p.code=v_code and p.branch<>p_branch) and cardinality(v_branches)=1,
    'points_branch',p_branch,
    'profile', (select jsonb_build_object('name', p.name, 'phone', p.phone, 'first_day', p.first_day, 'last_day', p.last_day,
                  'visits_365', p.visits_365, 'spend_365', round(p.spend_365), 'spend_30', round(p.spend_30), 'med_gap', round(p.med_gap),
                  'expected_next', p.expected_next, 'stage', p.stage, 'tier', p.tier, 'last_contact_day', p.last_contact_day)
                || v_metrics || jsonb_build_object('stage',internal.cs_purchase_stage_v2(p.first_day,(v_metrics->>'last_day')::date,(v_metrics->>'visits_365')::int,(v_metrics->>'med_gap')::numeric,(v_metrics->>'spend_365')::numeric,(v_metrics->>'spend_30')::numeric,(v_metrics->>'avg_month_prev')::numeric,(v_metrics->>'visits_30')::int,(v_metrics->>'visits_month_prev')::numeric))
                from internal.cs_profiles_for_codes_v2(p_branch,array[v_code]) p),
    'state', (select to_jsonb(s) - 'computed_at' from public.cs_customer_state_v1 s where s.branch = any(v_branches) and s.code = v_code order by s.priority,(s.branch=p_branch) desc limit 1),
    'items', coalesce((select jsonb_agg(x order by x.n desc, x.last desc) from (
                select max(i.product_name) as name, count(*) as n, max(i.invoice_date)::date as last
                from public.sales_invoice_items_v21 i
                where i.customer_code = v_code and i.invoice_date > v_from and i.branch = any(v_branches) and i.product_name !~ '(توصيل|خدمة|delivery)'
                group by upper(btrim(i.product_name)) order by count(*) desc, max(i.invoice_date) desc limit 8) x), '[]'::jsonb),
    'doctors', coalesce((select jsonb_agg(x order by x.n desc) from (
                select coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) as name, count(*) as n, max(v.invoice_date)::date as last
                from public.dawaa_sales_invoices_dashboard_v1 v
                where v.customer_code = v_code and v.branch = any(v_branches) and v.invoice_date > v_from
                  and coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) is not null
                group by 1 order by 2 desc limit 3) x), '[]'::jsonb),
    'purchase_analysis',v_metrics,
    'followup_comparison',internal.cs_followup_purchase_comparison_v2(v_code,v_branches),
    'contacts', coalesce((select jsonb_agg(x order by x.queue_date desc) from (
                select q.queue_date, q.source, q.reach, q.result, public.dawaa_cs_task_result_label_v1(q.result) as result_label,
                       nullif(btrim(coalesce(q.result_note, '')), '') as note,
                       (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id) as staff
                from public.customer_service_daily_queue_items q
                where q.branch = any(v_branches) and q.customer_key = 'c:' || v_code and q.result is not null
                order by q.queue_date desc limit 15) x), '[]'::jsonb),
    'contacts_total', (select count(*) from public.customer_service_daily_queue_items q
                       where q.branch = any(v_branches) and q.customer_key = 'c:' || v_code and q.result is not null),
    'groups', coalesce((select jsonb_agg(x order by x.request_day desc) from (
                select g.request_day, g.sender as doctor, g.kind, g.body
                from public.cs_group_followups g where g.branch = any(v_branches) and btrim(g.customer_code) = v_code
                order by g.request_day desc limit 10) x), '[]'::jsonb),
    'lead_followups', coalesce((select jsonb_agg(to_jsonb(f) - 'staff_account_id' order by f.created_at desc)
                from public.cs_lead_followups_v1 f where f.branch = any(v_branches) and f.code = v_code), '[]'::jsonb),
    'voice', coalesce((select jsonb_agg(to_jsonb(v) order by v.created_at desc) from public.cs_customer_voice_v1 v
                       where v.branch = any(v_branches) and v.customer_code = v_code), '[]'::jsonb),
    'points', (select jsonb_build_object(
                 'balance', round(coalesce(sum(case when l.transaction_type = 'debit' then -l.points_amount else l.points_amount end), 0)),
                 'last_credit', max(l.created_at) filter (where l.transaction_type <> 'debit'))
               from public.customer_points_ledger l where l.branch = p_branch and l.customer_code = v_code)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_tag_set_v1(p_code text, p_tag text, p_on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_tag text := public.dawaa_cs_clean_tag_v1(p_tag);
begin
  if v_code is null or v_tag is null then
    raise exception 'اكتبي التاج';
  end if;
  if (select count(*) from internal.cs_display_profile_v2 p where p.code=v_code)>1 then
    raise exception 'الكود محتاج مراجعة الهوية قبل تغيير تاج عام للعميل';
  end if;
  if coalesce(p_on, true) then
    insert into public.cs_customer_tags_v1 (code, tag, created_by) values (v_code, v_tag, coalesce(a.name, a.username))
    on conflict do nothing;
  else
    delete from public.cs_customer_tags_v1 where code = v_code and tag = v_tag;
  end if;
  return coalesce((select jsonb_agg(t.tag order by t.created_at) from public.cs_customer_tags_v1 t where t.code = v_code), '[]'::jsonb);
end $function$
;

