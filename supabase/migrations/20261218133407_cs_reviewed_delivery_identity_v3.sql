-- Cross-system manual review: delivery order 87493, Shokry, 2026-12-15, was
-- matched/approved for EGP 153 and its verified phone matched the master linked
-- to the original Shami invoice. Preserve original code/amount/date.
-- This migration is fail-closed if the exact sales evidence or master changes.
WITH master AS MATERIALIZED (
 SELECT c.*,internal.cs_review_phone_v3(coalesce(nullif(c.normalized_phone,''),nullif(c.whatsapp_phone,''),nullif(c.phone,''))) AS mphone
 FROM public.customers c
 WHERE btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,''))='20178'
 AND NOT coalesce(c.is_duplicate,false) AND c.merged_into_customer_id IS NULL
 AND (SELECT count(*) FROM public.customers x WHERE btrim(coalesce(x.effective_customer_code,x.customer_code,x.code,''))='20178'
      AND NOT coalesce(x.is_duplicate,false) AND x.merged_into_customer_id IS NULL)=1
), candidate AS MATERIALIZED (
 SELECT s.id,s.customer_id old_id,s.phone old_phone,s.whatsapp_phone old_whatsapp,s.customer_link_status old_status,
 m.id new_id,m.phone new_phone,m.whatsapp_phone new_whatsapp
 FROM public.sales_invoices s CROSS JOIN master m
 WHERE s.branch='فرع شكري' AND s.invoice_no='87493' AND s.invoice_number='87493'
 AND (s.invoice_date AT TIME ZONE 'Africa/Cairo')::date='2026-12-15'
 AND s.customer_code='5857' AND s.raw_data->>'الكود'='5857'
 AND s.raw_data->>'العميل'=s.customer_name AND coalesce(s.net_amount,s.total_amount,0)=153
 AND s.customer_id IS NULL AND internal.cs_review_phone_v3(s.customer_phone) IS NULL
 AND internal.cs_review_phone_v3(s.phone) IS NULL AND internal.cs_review_phone_v3(s.whatsapp_phone) IS NULL
 AND m.mphone IS NOT NULL AND internal.cs_review_phone_v3(m.phone)=m.mphone AND internal.cs_review_phone_v3(m.whatsapp_phone)=m.mphone
 AND internal.cs_identity_name_v2(s.customer_name)=internal.cs_identity_name_v2(m.display_name)
 AND EXISTS(SELECT 1 FROM public.sales_invoices h JOIN public.cs_customer_profile_v1 p ON p.code='5857' AND p.branch=h.branch
  WHERE h.customer_code='5857' AND h.branch='فرع الشامي' AND h.invoice_no='7370'
  AND (h.invoice_date AT TIME ZONE 'Africa/Cairo')::date='2026-03-05' AND coalesce(h.net_amount,h.total_amount,0)=100
  AND h.customer_id=m.id AND internal.cs_identity_name_v2(h.customer_name)=internal.cs_identity_name_v2(s.customer_name)
  AND internal.cs_review_phone_v3(p.phone)=m.mphone)
), saved AS (
  INSERT INTO internal.cs_invoice_identity_repair_audit_v3(invoice_id,original_customer_id,original_phone,original_whatsapp_phone,original_link_status,corrected_customer_id,evidence)
  SELECT id,old_id,old_phone,old_whatsapp,old_status,new_id,'Matched approved delivery order 87493, Shokry 2026-12-15, EGP 153; delivery phone matches linked master and prior branch invoice'
  FROM candidate ON CONFLICT(invoice_id) DO NOTHING RETURNING invoice_id
)
UPDATE public.sales_invoices s
SET customer_id=c.new_id,phone=c.new_phone,whatsapp_phone=c.new_whatsapp,customer_link_status='linked',updated_at=now()
FROM candidate c JOIN saved a ON a.invoice_id=c.id WHERE s.id=c.id AND s.customer_id IS NULL;

-- Seed the reviewed alias only if the corroborated repair actually exists (or
-- was already audited), the current master is unique, and both names still agree.
WITH master AS MATERIALIZED (
 SELECT c.*,internal.cs_review_phone_v3(coalesce(nullif(c.normalized_phone,''),nullif(c.whatsapp_phone,''),nullif(c.phone,''))) mphone
 FROM public.customers c WHERE btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,''))='20178'
 AND NOT coalesce(c.is_duplicate,false) AND c.merged_into_customer_id IS NULL
 AND (SELECT count(*) FROM public.customers x WHERE btrim(coalesce(x.effective_customer_code,x.customer_code,x.code,''))='20178'
 AND NOT coalesce(x.is_duplicate,false) AND x.merged_into_customer_id IS NULL)=1
), prof AS (
 SELECT m.id,m.effective_branch,m.display_name,m.mphone,
 array_agg(DISTINCT internal.cs_identity_name_v2(p.name)) names,array_agg(p.branch ORDER BY p.branch) branches,count(*) n
 FROM master m JOIN public.cs_customer_profile_v1 p ON p.code='5857' AND p.is_person
 WHERE EXISTS(SELECT 1 FROM public.sales_invoices s JOIN internal.cs_invoice_identity_repair_audit_v3 a ON a.invoice_id=s.id
 WHERE s.branch='فرع شكري' AND s.customer_code='5857' AND s.invoice_no='87493'
 AND (s.invoice_date AT TIME ZONE 'Africa/Cairo')::date='2026-12-15' AND s.customer_id=m.id AND a.corrected_customer_id=m.id)
 GROUP BY m.id,m.effective_branch,m.display_name,m.mphone
)
INSERT INTO internal.cs_reviewed_identity_v3(code,canonical_code,canonical_id,canonical_branch,preferred_name,expected_phone,allowed_names,branches,decision_kind)
SELECT '5857','20178',id,effective_branch,display_name,mphone,names,branches,'verified delivery match with previous branch and master phone'
FROM prof WHERE n=2 AND mphone IS NOT NULL AND cardinality(names)=1 AND names[1] IS NOT NULL
AND branches=ARRAY['فرع الشامي','فرع شكري']::text[]
ON CONFLICT(code) DO NOTHING;

SELECT internal.refresh_cs_customer_projections_for_codes_v1(ARRAY['5857','20178']);
