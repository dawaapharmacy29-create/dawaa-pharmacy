-- Apply the same canonical code trimming as purchase metrics; unlinked invoices with unknown names invalidate a prior review.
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
 AND EXISTS(SELECT 1 FROM public.dawaa_sales_invoices_dashboard_v1 i WHERE nullif(btrim(i.customer_code),'')=r.code
   AND i.branch=ANY(r.branches) AND (i.customer_id=r.canonical_id OR EXISTS(SELECT 1 FROM public.customers x
      WHERE x.id=i.customer_id AND x.merged_into_customer_id=r.canonical_id)))
 AND NOT EXISTS(
   SELECT 1 FROM public.dawaa_sales_invoices_dashboard_v1 i
   WHERE nullif(btrim(i.customer_code),'')=r.code AND i.branch=ANY(r.branches) AND i.invoice_date<=now()
     AND i.invoice_date>=(((now() AT TIME ZONE 'Africa/Cairo')::date-364)::timestamp AT TIME ZONE 'Africa/Cairo')
     AND (
       (i.customer_id IS NOT NULL AND i.customer_id<>r.canonical_id AND NOT EXISTS(SELECT 1 FROM public.customers x
          WHERE x.id=i.customer_id AND x.merged_into_customer_id=r.canonical_id))
       OR (i.customer_id IS NULL AND (internal.cs_identity_name_v2(i.customer_name) IS NULL
           OR NOT(internal.cs_identity_name_v2(i.customer_name)=ANY(r.allowed_names))))
       OR EXISTS (SELECT 1 FROM (VALUES (i.phone),(i.customer_phone),(i.whatsapp_phone)) v(ph)
          WHERE internal.cs_review_phone_v3(v.ph) IS NOT NULL AND internal.cs_review_phone_v3(v.ph)<>r.expected_phone)
     )
 )
$$;
REVOKE ALL ON FUNCTION internal.cs_reviewed_identity_match_v3(text,text[]) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION internal.cs_nonpurchase_branch_hidden_v3(p_code text,p_branch text)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM internal.cs_reviewed_nonpurchase_branch_v3 z WHERE z.code=p_code AND z.branch=p_branch)
 AND EXISTS(SELECT 1 FROM public.dawaa_sales_invoices_dashboard_v1 i WHERE nullif(btrim(i.customer_code),'')=p_code AND i.branch=p_branch AND coalesce(i.net_amount,i.total_amount,0)=0)
 AND NOT EXISTS(SELECT 1 FROM public.dawaa_sales_invoices_dashboard_v1 i WHERE nullif(btrim(i.customer_code),'')=p_code AND i.branch=p_branch AND coalesce(i.net_amount,i.total_amount,0)<>0)
 AND NOT EXISTS(SELECT 1 FROM public.customers c WHERE btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,''))=p_code)
 AND NOT EXISTS(SELECT 1 FROM public.cs_lead_followups_v1 f WHERE f.code=p_code AND f.branch=p_branch)
 AND NOT EXISTS(SELECT 1 FROM public.cs_customer_voice_v1 v WHERE v.customer_code=p_code AND v.branch=p_branch)
 AND NOT EXISTS(SELECT 1 FROM public.customer_service_daily_queue_items q WHERE q.branch=p_branch AND (q.customer_code=p_code OR q.customer_key='c:'||p_code))
 AND NOT EXISTS(SELECT 1 FROM public.cs_group_followups g WHERE btrim(g.customer_code)=p_code AND g.branch=p_branch)
 AND NOT EXISTS(SELECT 1 FROM public.cs_customer_tags_v1 t WHERE t.code=p_code)
 AND NOT EXISTS(SELECT 1 FROM public.customer_points_ledger l WHERE l.customer_code=p_code AND l.branch=p_branch)
 AND NOT EXISTS(SELECT 1 FROM public.cs_lead_list_members_v1 m JOIN public.cs_lead_lists_v1 l ON l.id=m.list_id WHERE m.code=p_code AND l.branch=p_branch)
$$;
REVOKE ALL ON FUNCTION internal.cs_nonpurchase_branch_hidden_v3(text,text) FROM PUBLIC,anon,authenticated;


SELECT internal.refresh_cs_customer_projections_for_codes_v1(ARRAY['45','52','5875','6014','8865','9349','9921','19273']);
