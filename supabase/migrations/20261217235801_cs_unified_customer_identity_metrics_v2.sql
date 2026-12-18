-- Unified, identity-checked customer-service projection.
-- Raw invoices, branch profiles, contacts, points and tags are never rewritten.
CREATE OR REPLACE FUNCTION internal.cs_identity_name_v2(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog, public AS $$
  SELECT nullif(regexp_replace(public.dawaa_ar_fold_v1(
    regexp_replace(regexp_replace(regexp_replace(coalesce(p_name,''),'(?i)\(?[[:space:]]*(points|disc|p)[[:space:]]*\(?[[:space:]]*[0-9]*[[:space:]]*\)?',' ','g'),
      '[0-9٠-٩]+',' ','g'),'(^|[[:space:]])ش([[:space:]]|$)',' ','g')),'[^ء-ي]','','g'),'')
$$;
REVOKE ALL ON FUNCTION internal.cs_identity_name_v2(text) FROM PUBLIC,anon,authenticated;

CREATE TABLE IF NOT EXISTS internal.cs_unified_customer_profile_v2 (
  LIKE public.cs_customer_profile_v1 INCLUDING DEFAULTS,
  source_branches text[] NOT NULL,
  PRIMARY KEY (code),
  CHECK (cardinality(source_branches)>1)
);
REVOKE ALL ON TABLE internal.cs_unified_customer_profile_v2 FROM PUBLIC,anon,authenticated;
ALTER TABLE internal.cs_unified_customer_profile_v2 ENABLE ROW LEVEL SECURITY;

-- One actual purchase day even if a customer buys in both branches on that day.
-- Include net returns in spend, but return-only days do not reset purchase recency.
CREATE OR REPLACE FUNCTION internal.cs_purchase_metrics_v2(p_code text,p_branches text[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO pg_catalog, public AS $$
  WITH bounds AS (
    SELECT (now() AT TIME ZONE 'Africa/Cairo')::date AS d
  ), inv AS MATERIALIZED (
    SELECT (v.invoice_date AT TIME ZONE 'Africa/Cairo')::date AS purchase_day,
           v.branch, coalesce(v.net_amount,v.total_amount,0) AS net
    FROM public.dawaa_sales_invoices_dashboard_v1 v CROSS JOIN bounds b
    WHERE nullif(btrim(v.customer_code),'')=p_code
      AND v.branch=ANY(p_branches)
      AND v.invoice_date >= ((b.d-364)::timestamp AT TIME ZONE 'Africa/Cairo')
      AND v.invoice_date <= now()
  ), daily AS (
    SELECT purchase_day, sum(net) AS net, bool_or(net>0) AS purchased,
      count(*) FILTER(WHERE net>0)::integer AS invoice_count
    FROM inv GROUP BY purchase_day
  ), gaps AS (
    SELECT purchase_day,purchase_day-lag(purchase_day) OVER(ORDER BY purchase_day) AS gap
    FROM daily WHERE purchased
  ), stats AS (
    SELECT max(purchase_day) FILTER(WHERE purchased) AS last_day,
           count(*) FILTER(WHERE purchased)::integer AS visits_365,
           coalesce(sum(net),0) AS spend_365,
           coalesce(sum(invoice_count),0)::integer AS invoices_365,
           coalesce(sum(net) FILTER(WHERE purchase_day>=b.d-29),0) AS spend_30,
           coalesce(sum(net) FILTER(WHERE purchase_day BETWEEN b.d-59 AND b.d-30),0) AS spend_prev_30,
           coalesce(sum(net) FILTER(WHERE purchase_day>=b.d-59),0) AS spend_60,
           coalesce(sum(net) FILTER(WHERE purchase_day>=b.d-89),0) AS spend_90,
           count(*) FILTER(WHERE purchased AND purchase_day>=b.d-29)::integer AS visits_30,
           count(*) FILTER(WHERE purchased AND purchase_day BETWEEN b.d-59 AND b.d-30)::integer AS visits_prev_30,
           round((count(*) FILTER(WHERE purchased AND purchase_day BETWEEN b.d-119 AND b.d-30))/3.0,1) AS visits_month_prev,
           round(coalesce(sum(net) FILTER(WHERE purchase_day BETWEEN b.d-179 AND b.d-30),0)/5.0,2) AS avg_month_prev,
           (SELECT CASE WHEN count(*)>=3 THEN percentile_cont(0.5) WITHIN GROUP(ORDER BY gap) END FROM gaps) AS med_gap
    FROM bounds b LEFT JOIN daily ON true GROUP BY b.d
  )
  SELECT to_jsonb(s) || jsonb_build_object(
    'since', b.d - s.last_day,
    'expected_next', CASE WHEN s.med_gap IS NOT NULL THEN s.last_day+round(s.med_gap)::integer END,
    'average_invoice', CASE WHEN s.invoices_365>0 THEN round(s.spend_365/s.invoices_365,2) END,
    'change_30_pct', CASE WHEN s.spend_prev_30>0 THEN round((s.spend_30/s.spend_prev_30-1)*100,1) END,
    'as_of',b.d,
    'branch_breakdown', coalesce((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.spend_365 DESC,x.branch)
      FROM (SELECT branch, count(*) FILTER(WHERE net>0) AS invoices_365,
        count(DISTINCT purchase_day) FILTER(WHERE net>0) AS visits_365,
        max(purchase_day) FILTER(WHERE net>0) AS last_day, sum(net) AS spend_365,
        sum(net) FILTER(WHERE purchase_day>=b.d-29) AS spend_30 FROM inv GROUP BY branch) x
    ),'[]'::jsonb)
  ) FROM stats s CROSS JOIN bounds b
$$;
REVOKE ALL ON FUNCTION internal.cs_purchase_metrics_v2(text,text[]) FROM PUBLIC,anon,authenticated;

-- Stage based on combined recency AND frequency/value. A decline in spend alone is not a missed visit.
CREATE OR REPLACE FUNCTION internal.cs_purchase_stage_v2(p_first date,p_last date,p_visits integer,p_gap numeric,p_spend numeric,p_s30 numeric,p_prev numeric,p_v30 integer,p_vprev numeric)
RETURNS text LANGUAGE sql STABLE SET search_path TO pg_catalog AS $$
 SELECT CASE
  WHEN p_last IS NULL THEN 'one_time'
  WHEN p_first >= ((now() AT TIME ZONE 'Africa/Cairo')::date - 60) THEN 'new'
  WHEN ((now() AT TIME ZONE 'Africa/Cairo')::date-p_last)>120 THEN 'lost'
  WHEN ((now() AT TIME ZONE 'Africa/Cairo')::date-p_last)>=60 AND p_visits>=2 AND p_spend>=500 THEN 'lapsed'
  WHEN ((now() AT TIME ZONE 'Africa/Cairo')::date-p_last)>=60 THEN 'one_time'
  WHEN p_visits>=3 AND p_gap BETWEEN 1 AND 45 AND ((now() AT TIME ZONE 'Africa/Cairo')::date-p_last)>greatest(p_gap+5,p_gap*1.5) THEN 'at_risk'
  WHEN p_vprev>=3 AND p_v30<=0.6*p_vprev AND p_prev>=300 AND p_s30<0.5*p_prev THEN 'at_risk'
  WHEN p_visits>=3 AND p_gap BETWEEN 1 AND 45 AND ((now() AT TIME ZONE 'Africa/Cairo')::date-p_last)>=p_gap THEN 'due'
  ELSE 'active' END
$$;
REVOKE ALL ON FUNCTION internal.cs_purchase_stage_v2(date,date,integer,numeric,numeric,numeric,numeric,integer,numeric) FROM PUBLIC,anon,authenticated;

-- Only unify a shared code when one active master record exists, no conflicting nonempty phones,
-- and either all normalized names agree or all available branch records have the same nonempty phone.
-- Unknown/conflicting identities remain physically and analytically separate.
CREATE OR REPLACE FUNCTION internal.refresh_cs_unified_profiles_v2(p_codes text[] DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SET search_path TO pg_catalog, public AS $$
DECLARE n integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('dawaa-cs-projection-refresh-v1',0));
  DELETE FROM internal.cs_unified_customer_profile_v2 u WHERE p_codes IS NULL OR u.code=ANY(p_codes);
  WITH shared AS MATERIALIZED (
    SELECT p.code, array_agg(p.branch ORDER BY p.branch) AS branches,
      min(p.first_day) AS first_day, max(p.last_contact_day) AS last_contact_day,
      sum(p.contacts_30)::integer AS contacts_30,
      count(*) AS n, count(DISTINCT internal.cs_identity_name_v2(p.name)) AS names,
      count(internal.cs_identity_name_v2(p.name)) AS named_rows,
      count(DISTINCT nullif(regexp_replace(coalesce(p.phone,''),'[^0-9]','','g'),'')) AS phones,
      count(nullif(regexp_replace(coalesce(p.phone,''),'[^0-9]','','g'),'')) AS phoned_rows,
      max(nullif(p.phone,'')) AS fallback_phone
    FROM public.cs_customer_profile_v1 p
    WHERE (p_codes IS NULL OR p.code=ANY(p_codes)) AND p.is_person
      AND p.code NOT IN ('7','5','10','20','54','170','4902','12820')
    GROUP BY p.code HAVING count(*)>1
  ), master AS MATERIALIZED (
    SELECT btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,'')) AS code,
      count(*) AS n, max(coalesce(c.display_name,c.customer_name,c.name)) AS name,
      max(coalesce(c.effective_branch,c.branch,c.branch_name)) AS branch,
      max(nullif(regexp_replace(coalesce(nullif(c.normalized_phone,''),nullif(c.whatsapp_phone,''),nullif(c.phone,''),nullif(c.mobile,''),nullif(c.customer_phone,''),''),'[^0-9]','','g'),'')) AS phone
    FROM public.customers c JOIN shared s ON btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,''))=s.code
    WHERE NOT coalesce(c.is_duplicate,false) AND c.merged_into_customer_id IS NULL
    GROUP BY 1
  ), eligible AS MATERIALIZED (
    SELECT s.*,m.name AS master_name,m.branch AS master_branch,m.phone AS master_phone
    FROM shared s JOIN master m ON m.code=s.code AND m.n=1
    WHERE s.phones<=1 AND (s.names=1 AND s.named_rows=s.n OR s.phones=1 AND s.phoned_rows=s.n)
      AND (m.phone IS NULL OR s.fallback_phone IS NULL
           OR regexp_replace(m.phone,'^20','0')=regexp_replace(regexp_replace(s.fallback_phone,'[^0-9]','','g'),'^20','0'))
  ), calc AS MATERIALIZED (
    SELECT e.*, p.branch,p.name,p.phone,p.tier,p.value_rank,p.last_reach,p.no_answer_streak,
      internal.cs_purchase_metrics_v2(e.code,e.branches) AS a
    FROM eligible e CROSS JOIN LATERAL (
       SELECT p.* FROM public.cs_customer_profile_v1 p WHERE p.code=e.code AND p.branch=ANY(e.branches)
       ORDER BY (p.branch=e.master_branch) DESC NULLS LAST,p.spend_365 DESC,p.last_day DESC,p.branch LIMIT 1
    ) p
  ), v AS (
    SELECT c.*, (a->>'last_day')::date AS d, (a->>'since')::integer AS inactivity,
      (a->>'visits_365')::integer AS visits, (a->>'spend_365')::numeric AS spend,
      (a->>'spend_30')::numeric AS s30,(a->>'avg_month_prev')::numeric AS av,
      (a->>'med_gap')::numeric AS gap,(a->>'visits_30')::integer AS v30,
      (a->>'visits_month_prev')::numeric AS vp, (a->>'expected_next')::date AS next_day
    FROM calc c
  )
  INSERT INTO internal.cs_unified_customer_profile_v2
    (branch,code,name,phone,is_person,first_day,last_day,since,visits_365,spend_365,spend_30,avg_month_prev,med_gap,expected_next,health,stage,tier,value_rank,last_contact_day,last_reach,no_answer_streak,contacts_30,computed_at,visits_30,visits_month_prev,source_branches)
  SELECT branch,code,coalesce(nullif(master_name,''),name),coalesce(master_phone,phone,fallback_phone),true,first_day,d,inactivity,
    visits,spend,s30,av,round(gap,1),next_day,
    CASE WHEN av>0 OR gap IS NOT NULL THEN round(100*(0.5*coalesce(least(1,s30/nullif(av,0)),0)
       +0.5*CASE WHEN gap IS NULL OR gap=0 THEN coalesce(least(1,s30/nullif(av,0)),0)
            ELSE greatest(0,least(1,1-(inactivity-gap)/(2*gap))) END))::integer END,
    internal.cs_purchase_stage_v2(first_day,d,visits,gap,spend,s30,av,v30,vp),
    tier,value_rank,last_contact_day,last_reach,coalesce(no_answer_streak,0),contacts_30,now(),v30,vp,branches
  FROM v WHERE d IS NOT NULL;
  GET DIAGNOSTICS n=ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION internal.refresh_cs_unified_profiles_v2(text[]) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE VIEW internal.cs_display_profile_v2 WITH (security_invoker=true) AS
SELECT p.* FROM public.cs_customer_profile_v1 p
WHERE NOT EXISTS (SELECT 1 FROM internal.cs_unified_customer_profile_v2 u WHERE u.code=p.code AND p.branch=ANY(u.source_branches))
UNION ALL
SELECT branch,code,name,phone,is_person,first_day,last_day,since,visits_365,spend_365,spend_30,avg_month_prev,med_gap,expected_next,health,stage,tier,value_rank,last_contact_day,last_reach,no_answer_streak,contacts_30,computed_at,visits_30,visits_month_prev
FROM internal.cs_unified_customer_profile_v2;
REVOKE ALL ON internal.cs_display_profile_v2 FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION internal.cs_customer_scope_v2(p_branch text,p_code text)
RETURNS text[] LANGUAGE sql STABLE SET search_path TO pg_catalog,public AS $$
 SELECT coalesce((SELECT u.source_branches FROM internal.cs_unified_customer_profile_v2 u WHERE u.code=p_code AND p_branch=ANY(u.source_branches)),ARRAY[p_branch])
$$;
REVOKE ALL ON FUNCTION internal.cs_customer_scope_v2(text,text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION internal.cs_customer_display_branch_v2(p_branch text,p_code text)
RETURNS text LANGUAGE sql STABLE SET search_path TO pg_catalog,public AS $$
 SELECT coalesce((SELECT u.branch FROM internal.cs_unified_customer_profile_v2 u WHERE u.code=p_code AND p_branch=ANY(u.source_branches)),p_branch)
$$;
REVOKE ALL ON FUNCTION internal.cs_customer_display_branch_v2(text,text) FROM PUBLIC,anon,authenticated;

-- Lookup using the actual branch still works for lists assigned to the secondary branch.
CREATE OR REPLACE FUNCTION internal.cs_profiles_for_codes_v2(p_branch text,p_codes text[])
RETURNS SETOF public.cs_customer_profile_v1 LANGUAGE sql STABLE SET search_path TO pg_catalog,public AS $$
 SELECT p.* FROM internal.cs_display_profile_v2 p WHERE p.code=ANY(p_codes)
 AND p.branch=internal.cs_customer_display_branch_v2(p_branch,p.code)
$$;
REVOKE ALL ON FUNCTION internal.cs_profiles_for_codes_v2(text,text[]) FROM PUBLIC,anon,authenticated;

-- Operational state retains branch context for actual complaints, while all behavioral indicators use global metrics.
CREATE OR REPLACE VIEW internal.cs_operational_profile_v2 WITH (security_invoker=true) AS
 SELECT p.branch,d.code,d.name,d.phone,d.is_person,d.first_day,d.last_day,d.since,d.visits_365,d.spend_365,d.spend_30,
        d.avg_month_prev,d.med_gap,d.expected_next,d.health,d.stage,p.tier,p.value_rank,d.last_contact_day,d.last_reach,
        d.no_answer_streak,d.contacts_30,d.computed_at,d.visits_30,d.visits_month_prev,d.branch AS display_branch
 FROM public.cs_customer_profile_v1 p JOIN internal.cs_display_profile_v2 d
   ON d.code=p.code AND d.branch=internal.cs_customer_display_branch_v2(p.branch,p.code);
REVOKE ALL ON internal.cs_operational_profile_v2 FROM PUBLIC,anon,authenticated;
