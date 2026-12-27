CREATE OR REPLACE FUNCTION public.dawaa_cs_morning_uploads_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_scope text := case when lower(trim(a.role)) = 'team_dawaa_alpha' and cardinality(a.branch_scope)=1 and a.branch in ('فرع شكري','فرع الشامي') then a.branch end;
  v_since timestamptz := now() - interval '10 days';
begin
  return jsonb_build_object(
    'now', now(),
    'restricted_branch', v_scope,
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object('store', u.store, 'branch', u.branch, 'uploaded_at', u.uploaded_at,
               'last_day', u.last_day,
               'last_invoice_at', (select i.invoice_at from public.purchase_review_invoices i
                                   where i.branch = u.branch and i.store = u.store and i.invoice_at is not null
                                   order by i.invoice_at desc limit 1))
             order by u.branch, u.store)
      from (select distinct on (store) store, branch, uploaded_at, last_day
            from public.purchase_review_uploads where (v_scope is null or branch = v_scope) order by store, uploaded_at desc) u
    ), '[]'::jsonb),
    'sales', coalesce((
      select jsonb_agg(jsonb_build_object('branch', b.branch, 'last_invoice_at', l.at, 'uploaded_at',
               (select s.created_at from public.sales_invoices s
                where s.branch = b.branch and s.created_at >= v_since order by s.created_at desc limit 1)))
      from (values ('فرع شكري'), ('فرع الشامي')) b(branch)
      cross join lateral (select s.invoice_date as at from public.sales_invoices s
        where (v_scope is null or b.branch = v_scope) and s.branch = b.branch and s.invoice_date >= v_since order by s.invoice_date desc limit 1) l
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('branch', b.branch, 'last_invoice_at', l.at, 'uploaded_at',
               -- an upload always carries the newest days, so only those rows are read
               (select max(i.created_at) from public.sales_invoice_items_v21 i
                where i.branch = b.branch and i.invoice_date > l.at - interval '1 day' and i.invoice_date <= l.at)))
      from (values ('فرع شكري'), ('فرع الشامي')) b(branch)
      cross join lateral (select i.invoice_date as at from public.sales_invoice_items_v21 i
        where (v_scope is null or b.branch = v_scope) and i.branch = b.branch and i.invoice_date >= v_since order by i.invoice_date desc limit 1) l
    ), '[]'::jsonb),
    'customers', jsonb_build_object(
      'uploaded_at', (select max(c.updated_at) from public.customers c where (v_scope is null or coalesce(c.effective_branch,c.branch,c.branch_name) = v_scope) and c.updated_at >= v_since),
      'added_at', (select max(c.created_at) from public.customers c where (v_scope is null or coalesce(c.effective_branch,c.branch,c.branch_name) = v_scope) and c.created_at >= v_since))
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_group_uploads_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_scope text := case when lower(trim(a.role)) = 'team_dawaa_alpha' and cardinality(a.branch_scope)=1 and a.branch in ('فرع شكري','فرع الشامي') then a.branch end;
begin
  return jsonb_build_object(
    'followups', (select jsonb_build_object('at', max(created_at), 'last_message', max(sent_at)) from public.cs_group_followups where (v_scope is null or branch = v_scope)),
    'requests', (select jsonb_build_object('at', max(created_at), 'last_message', max(sent_at))
                 from public.customer_request_group_log_v1 where (v_scope is null or branch = v_scope) and coalesce(file_name, '') <> 'app'));
end;
$function$;
