-- dawaa_cs_morning_uploads_v1 took 2.7 s on average: it read ten days of sales rows and item rows to find the newest
-- of each. Same answer from the indexes: the newest row, then the newest upload.
create or replace function public.dawaa_cs_morning_uploads_v1()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_catalog'
as $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_since timestamptz := now() - interval '10 days';
begin
  return jsonb_build_object(
    'now', now(),
    'purchases', coalesce((
      select jsonb_agg(jsonb_build_object('store', u.store, 'branch', u.branch, 'uploaded_at', u.uploaded_at,
               'last_day', u.last_day,
               'last_invoice_at', (select i.invoice_at from public.purchase_review_invoices i
                                   where i.branch = u.branch and i.store = u.store and i.invoice_at is not null
                                   order by i.invoice_at desc limit 1))
             order by u.branch, u.store)
      from (select distinct on (store) store, branch, uploaded_at, last_day
            from public.purchase_review_uploads order by store, uploaded_at desc) u
    ), '[]'::jsonb),
    'sales', coalesce((
      select jsonb_agg(jsonb_build_object('branch', b.branch, 'last_invoice_at', l.at, 'uploaded_at',
               (select s.created_at from public.sales_invoices s
                where s.branch = b.branch and s.created_at >= v_since order by s.created_at desc limit 1)))
      from (values ('فرع شكري'), ('فرع الشامي')) b(branch)
      cross join lateral (select s.invoice_date as at from public.sales_invoices s
        where s.branch = b.branch and s.invoice_date >= v_since order by s.invoice_date desc limit 1) l
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('branch', b.branch, 'last_invoice_at', l.at, 'uploaded_at',
               -- an upload always carries the newest days, so only those rows are read
               (select max(i.created_at) from public.sales_invoice_items_v21 i
                where i.branch = b.branch and i.invoice_date > l.at - interval '1 day' and i.invoice_date <= l.at)))
      from (values ('فرع شكري'), ('فرع الشامي')) b(branch)
      cross join lateral (select i.invoice_date as at from public.sales_invoice_items_v21 i
        where i.branch = b.branch and i.invoice_date >= v_since order by i.invoice_date desc limit 1) l
    ), '[]'::jsonb),
    'customers', jsonb_build_object(
      'uploaded_at', (select max(c.updated_at) from public.customers c where c.updated_at >= v_since),
      'added_at', (select max(c.created_at) from public.customers c where c.created_at >= v_since))
  );
end;
$function$;
