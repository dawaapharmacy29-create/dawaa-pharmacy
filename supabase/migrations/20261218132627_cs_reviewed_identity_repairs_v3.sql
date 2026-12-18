-- Review decisions for a small, specifically audited set of historical customer codes.
-- Keep original business codes, invoice amounts, branch balances, lists and notes unchanged.
-- A reviewed decision is invalidated if the master, a branch name, a real phone or any
-- invoice identity conflicts in a subsequent import.
CREATE TABLE IF NOT EXISTS internal.cs_reviewed_identity_v3 (
  code text PRIMARY KEY,
  canonical_code text NOT NULL,
  canonical_id uuid NOT NULL,
  canonical_branch text,
  preferred_name text NOT NULL,
  expected_phone text NOT NULL,
  allowed_names text[] NOT NULL,
  branches text[] NOT NULL CHECK (cardinality(branches)=2),
  decision_kind text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE internal.cs_reviewed_identity_v3 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON internal.cs_reviewed_identity_v3 FROM PUBLIC,anon,authenticated;

CREATE TABLE IF NOT EXISTS internal.cs_invoice_identity_repair_audit_v3 (
 invoice_id text PRIMARY KEY,
 original_customer_id uuid,
 original_phone text,
 original_whatsapp_phone text,
 original_link_status text,
 corrected_customer_id uuid NOT NULL,
 evidence text NOT NULL,
 repaired_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE internal.cs_invoice_identity_repair_audit_v3 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON internal.cs_invoice_identity_repair_audit_v3 FROM PUBLIC,anon,authenticated;

-- Normalize valid-looking contact values; internal codes/one- or two-digit placeholders
-- are not telephone evidence. Keep this helper private.
CREATE OR REPLACE FUNCTION internal.cs_review_phone_v3(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
 SELECT CASE WHEN length(n) BETWEEN 8 AND 15 THEN n END
 FROM (SELECT regexp_replace(regexp_replace(coalesce(p,''),'[^0-9]','','g'),'^20','0') AS n) x
$$;
REVOKE ALL ON FUNCTION internal.cs_review_phone_v3(text) FROM PUBLIC,anon,authenticated;

-- Carefully constrain the historical link repair to the original invoice, old wrong master,
-- raw file code/name/amount, and corroborating address. Do not overwrite any raw source field.
WITH new_master AS MATERIALIZED (
 SELECT c.* FROM public.customers c
 WHERE btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,''))='45'
 AND NOT coalesce(c.is_duplicate,false) AND c.merged_into_customer_id IS NULL
 AND internal.cs_review_phone_v3(c.phone) IS NOT NULL
 AND internal.cs_review_phone_v3(c.whatsapp_phone)=internal.cs_review_phone_v3(c.phone)
 AND (SELECT count(*) FROM public.customers x WHERE btrim(coalesce(x.effective_customer_code,x.customer_code,x.code,''))='45'
 AND NOT coalesce(x.is_duplicate,false) AND x.merged_into_customer_id IS NULL)=1
), candidate AS MATERIALIZED (
 SELECT s.id, s.customer_id old_id,s.phone old_phone,s.whatsapp_phone old_whatsapp,s.customer_link_status old_status,
        m.id new_id,m.phone new_phone,m.whatsapp_phone new_whatsapp
 FROM public.sales_invoices s CROSS JOIN new_master m
 JOIN public.customers bad ON true
 WHERE bad.id=s.customer_id AND btrim(coalesce(bad.effective_customer_code,bad.customer_code,bad.code,''))='1222'
 AND s.branch='فرع شكري' AND s.invoice_no='77027' AND s.invoice_number='77027'
 AND (s.invoice_date AT TIME ZONE 'Africa/Cairo')::date='2026-10-10'
 AND s.customer_code='45' AND s.source='bconnect_xlsx'
 AND s.raw_data->>'الكود'='45' AND s.raw_data->>'الرقم'='77027'
 AND s.raw_data->>'ق.الصافى'='1496.5' AND coalesce(s.net_amount,s.total_amount,0)=1496.5
 AND s.raw_data->>'العميل'=s.customer_name
 AND EXISTS(SELECT 1 FROM public.cs_customer_profile_v1 p WHERE p.code='45'
   AND internal.cs_identity_name_v2(p.name)=internal.cs_identity_name_v2(s.customer_name))
 AND s.customer_phone IS NULL
 AND internal.cs_review_phone_v3(s.phone)=internal.cs_review_phone_v3(bad.phone)
 AND internal.cs_review_phone_v3(s.whatsapp_phone)=internal.cs_review_phone_v3(bad.whatsapp_phone)
 AND EXISTS(SELECT 1 FROM public.sales_invoices h WHERE h.customer_code='45' AND h.id<>s.id
   AND nullif(btrim(s.delivery_address),'')=nullif(btrim(h.delivery_address),''))
 AND NOT EXISTS(SELECT 1 FROM public.sales_invoices h WHERE h.customer_code='1222' AND h.id<>s.id
   AND nullif(btrim(s.delivery_address),'')=nullif(btrim(h.delivery_address),''))
), saved AS (
 INSERT INTO internal.cs_invoice_identity_repair_audit_v3
 (invoice_id,original_customer_id,original_phone,original_whatsapp_phone,original_link_status,corrected_customer_id,evidence)
 SELECT id,old_id,old_phone,old_whatsapp,old_status,new_id,'Original XLSX code/name/amount and matching historical delivery address; imported contact belonged to the wrong master'
 FROM candidate ON CONFLICT (invoice_id) DO NOTHING RETURNING invoice_id
)
UPDATE public.sales_invoices s
 SET customer_id=c.new_id,phone=c.new_phone,whatsapp_phone=c.new_whatsapp,
     customer_link_status='matched_by_customer_code',updated_at=now()
 FROM candidate c JOIN saved a ON a.invoice_id=c.id WHERE s.id=c.id AND s.customer_id=c.old_id;

-- Archive the actual reviewed master and normalized branch-name variants from the current database.
-- No generated UUIDs, customer names or phone numbers are hardcoded in this migration.
WITH reviews(code,canonical_code,kind) AS (VALUES
 ('45','45','reviewed historical name variant and original file repair'),
 ('52','2998','existing merged master; both branches linked'),
 ('5875','5875','both branches linked; short phone placeholder'),
 ('6014','7405','existing merged master; both branches linked'),
 ('8865','19005','historic alias; exact branch labels and linked master'),
 ('9349','9349','historic spelling variant; both branches linked'),
 ('9921','9921','encoding error; same real phone and master')
), master AS MATERIALIZED (
 SELECT r.*,c.id,c.effective_branch,c.display_name,
 internal.cs_review_phone_v3(coalesce(nullif(c.normalized_phone,''),nullif(c.whatsapp_phone,''),nullif(c.phone,''),nullif(c.mobile,''),nullif(c.customer_phone,''))) mphone
 FROM reviews r JOIN public.customers c ON btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,''))=r.canonical_code
 WHERE NOT coalesce(c.is_duplicate,false) AND c.merged_into_customer_id IS NULL
 AND (SELECT count(*) FROM public.customers x WHERE btrim(coalesce(x.effective_customer_code,x.customer_code,x.code,''))=r.canonical_code
 AND NOT coalesce(x.is_duplicate,false) AND x.merged_into_customer_id IS NULL)=1
), prof AS (
 SELECT m.code,m.canonical_code,m.kind,m.id,m.effective_branch,m.display_name,m.mphone,
   array_agg(DISTINCT internal.cs_identity_name_v2(p.name)) FILTER(WHERE internal.cs_identity_name_v2(p.name) IS NOT NULL) names,
   array_agg(p.branch ORDER BY p.branch) branches,
   count(*) n,
   max(regexp_replace(p.name,'[[:space:]]+ش[[:space:]]+[0-9]+$','')) FILTER(WHERE p.name NOT LIKE '%?%') clean_name
 FROM master m JOIN public.cs_customer_profile_v1 p ON p.code=m.code AND p.is_person
 GROUP BY m.code,m.canonical_code,m.kind,m.id,m.effective_branch,m.display_name,m.mphone
)
INSERT INTO internal.cs_reviewed_identity_v3(code,canonical_code,canonical_id,canonical_branch,preferred_name,expected_phone,allowed_names,branches,decision_kind)
SELECT code,canonical_code,id,effective_branch,
 CASE WHEN display_name LIKE '%?%' THEN coalesce(clean_name,display_name) ELSE display_name END,
 mphone,names,branches,kind FROM prof
WHERE n=2 AND mphone IS NOT NULL AND cardinality(names)>0 AND display_name IS NOT NULL
AND branches=ARRAY['فرع الشامي','فرع شكري']::text[]
ON CONFLICT(code) DO NOTHING;

-- The following check is evaluated only for the seven reviewed codes and only when
-- they are in a refresh batch. It fails closed if new valid phone/identity evidence disagrees.
CREATE OR REPLACE FUNCTION internal.cs_reviewed_identity_match_v3(p_code text,p_branches text[])
RETURNS TABLE(master_name text,master_branch text,master_phone text)
LANGUAGE sql STABLE SET search_path TO pg_catalog,public AS $$
 SELECT r.preferred_name,r.canonical_branch,r.expected_phone
 FROM internal.cs_reviewed_identity_v3 r
 JOIN public.customers c ON c.id=r.canonical_id
 WHERE r.code=p_code AND r.branches=p_branches
 AND btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,''))=r.canonical_code
 AND c.merged_into_customer_id IS NULL AND NOT coalesce(c.is_duplicate,false)
 AND internal.cs_review_phone_v3(coalesce(nullif(c.normalized_phone,''),nullif(c.whatsapp_phone,''),nullif(c.phone,''),nullif(c.mobile,''),nullif(c.customer_phone,'')))=r.expected_phone
 AND (SELECT count(*) FROM public.customers x WHERE btrim(coalesce(x.effective_customer_code,x.customer_code,x.code,''))=r.canonical_code
 AND NOT coalesce(x.is_duplicate,false) AND x.merged_into_customer_id IS NULL)=1
 AND NOT EXISTS(SELECT 1 FROM public.customers x WHERE btrim(coalesce(x.effective_customer_code,x.customer_code,x.code,''))=r.code
   AND x.id<>r.canonical_id AND x.merged_into_customer_id IS DISTINCT FROM r.canonical_id AND NOT coalesce(x.is_duplicate,false))
 AND NOT EXISTS(SELECT 1 FROM public.cs_customer_profile_v1 p WHERE p.code=r.code AND p.branch=ANY(r.branches)
     AND (internal.cs_identity_name_v2(p.name) IS NULL OR NOT(internal.cs_identity_name_v2(p.name)=ANY(r.allowed_names))
       OR (internal.cs_review_phone_v3(p.phone) IS NOT NULL AND internal.cs_review_phone_v3(p.phone)<>r.expected_phone)))
 AND EXISTS(SELECT 1 FROM public.dawaa_sales_invoices_dashboard_v1 i WHERE i.customer_code=r.code
   AND i.branch=ANY(r.branches) AND (i.customer_id=r.canonical_id OR EXISTS(SELECT 1 FROM public.customers x
      WHERE x.id=i.customer_id AND x.merged_into_customer_id=r.canonical_id)))
 AND NOT EXISTS(
   SELECT 1 FROM public.dawaa_sales_invoices_dashboard_v1 i
   WHERE i.customer_code=r.code AND i.branch=ANY(r.branches) AND i.invoice_date<=now()
     AND i.invoice_date>=(((now() AT TIME ZONE 'Africa/Cairo')::date-364)::timestamp AT TIME ZONE 'Africa/Cairo')
     AND (
       (i.customer_id IS NOT NULL AND i.customer_id<>r.canonical_id AND NOT EXISTS(SELECT 1 FROM public.customers x
          WHERE x.id=i.customer_id AND x.merged_into_customer_id=r.canonical_id))
       OR EXISTS (SELECT 1 FROM (VALUES (i.phone),(i.customer_phone),(i.whatsapp_phone)) v(ph)
          WHERE internal.cs_review_phone_v3(v.ph) IS NOT NULL AND internal.cs_review_phone_v3(v.ph)<>r.expected_phone)
     )
 )
$$;
REVOKE ALL ON FUNCTION internal.cs_reviewed_identity_match_v3(text,text[]) FROM PUBLIC,anon,authenticated;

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
      AND NOT EXISTS (SELECT 1 FROM internal.cs_reviewed_identity_v3 r WHERE r.code=s.code)
    UNION ALL
    SELECT s.*,r.master_name,r.master_branch,r.master_phone
    FROM shared s JOIN internal.cs_reviewed_identity_v3 d ON d.code=s.code
    CROSS JOIN LATERAL internal.cs_reviewed_identity_match_v3(s.code,s.branches) r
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


-- Only rebuild the affected codes, not the entire database.
SELECT internal.refresh_cs_customer_projections_for_codes_v1(ARRAY['45','52','5875','6014','8865','9349','9921','1222']);
