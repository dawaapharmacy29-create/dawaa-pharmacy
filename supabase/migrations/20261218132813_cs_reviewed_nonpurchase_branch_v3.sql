-- A reviewed zero-value invoice with no customer master, complaints, tasks, points or
-- list membership must not create a second customer purchase card. Do not delete it.
-- If a paid purchase or actual service activity appears later, show the branch again.
CREATE TABLE IF NOT EXISTS internal.cs_reviewed_nonpurchase_branch_v3 (
 code text NOT NULL,
 branch text NOT NULL,
 decision_kind text NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(code,branch)
);
ALTER TABLE internal.cs_reviewed_nonpurchase_branch_v3 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON internal.cs_reviewed_nonpurchase_branch_v3 FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION internal.cs_nonpurchase_branch_hidden_v3(p_code text,p_branch text)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM internal.cs_reviewed_nonpurchase_branch_v3 z WHERE z.code=p_code AND z.branch=p_branch)
 AND EXISTS(SELECT 1 FROM public.dawaa_sales_invoices_dashboard_v1 i WHERE i.customer_code=p_code AND i.branch=p_branch AND coalesce(i.net_amount,i.total_amount,0)=0)
 AND NOT EXISTS(SELECT 1 FROM public.dawaa_sales_invoices_dashboard_v1 i WHERE i.customer_code=p_code AND i.branch=p_branch AND coalesce(i.net_amount,i.total_amount,0)<>0)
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

INSERT INTO internal.cs_reviewed_nonpurchase_branch_v3(code,branch,decision_kind)
SELECT '19273','فرع شكري','reviewed zero-value-only branch; no customer master or service activity'
WHERE EXISTS(SELECT 1 FROM public.cs_customer_profile_v1 p WHERE p.code='19273' AND p.branch='فرع شكري' AND p.spend_365=0)
ON CONFLICT(code,branch) DO NOTHING;

CREATE OR REPLACE VIEW internal.cs_display_profile_v2 WITH (security_invoker=true) AS
SELECT p.* FROM public.cs_customer_profile_v1 p
LEFT JOIN internal.cs_reviewed_nonpurchase_branch_v3 z ON z.code=p.code AND z.branch=p.branch
WHERE NOT EXISTS (SELECT 1 FROM internal.cs_unified_customer_profile_v2 u WHERE u.code=p.code AND p.branch=ANY(u.source_branches))
AND CASE WHEN z.code IS NULL THEN true ELSE NOT internal.cs_nonpurchase_branch_hidden_v3(p.code,p.branch) END
UNION ALL
SELECT branch,code,name,phone,is_person,first_day,last_day,since,visits_365,spend_365,spend_30,avg_month_prev,med_gap,expected_next,health,stage,tier,value_rank,last_contact_day,last_reach,no_answer_streak,contacts_30,computed_at,visits_30,visits_month_prev
FROM internal.cs_unified_customer_profile_v2;
REVOKE ALL ON internal.cs_display_profile_v2 FROM PUBLIC,anon,authenticated;

-- Even a hidden zero-purchase branch does not prove the two branch identities agree.
-- Retain the server safety check for global tags until a confirmed unified identity exists.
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
  if (select count(*) from public.cs_customer_profile_v1 p where p.code=v_code)>1 and not exists(select 1 from internal.cs_unified_customer_profile_v2 u where u.code=v_code) then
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


SELECT internal.refresh_cs_customer_projections_for_codes_v1(ARRAY['19273','5857']);
