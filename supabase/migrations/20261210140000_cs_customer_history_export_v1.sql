-- ملف العميل الكامل وتصدير التاج (صاحب الصيدلية 2026-12-10):
-- «لما أضغط على العميل يظهرلي كل التفاصيل: متابعاته ومشترياته وفواتيره، والأصناف ظاهرة منظمة»
-- «العملاء اللي عليهم تاج (عروض مثلًا) أقدر أحملهم في ملف إكسيل فيه تفاصيل العميل».
--
-- 1) dawaa_cs_customer_history_v1(code): فواتير آخر سنة في الفرعين (الكود واحد في الفرعين) وسطور أصنافها.
--    القراية بالفهارس اللي على الكود بس: sales_invoices (customer_code, invoice_date) و
--    sales_invoice_items_v21 (customer_code, branch, invoice_date). سعر السطر = coalesce(line_total, unit_price)
--    لأن سطر شكري سعره هو إجمالي السطر.
-- 2) dawaa_cs_customers_export_v1(tag, list): صف لكل عميل بكل بياناته، للتصدير لإكسيل من البرنامج.

create or replace function public.dawaa_cs_customer_history_v1(p_code text)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_code text := btrim(coalesce(p_code, ''));
  v_from timestamptz := now() - interval '365 days';
begin
  if v_code = '' then
    raise exception 'مفيش كود عميل';
  end if;
  return jsonb_build_object(
    'invoices', coalesce((
      select jsonb_agg(x order by x.day desc, x.number desc)
      from (
        select v.invoice_date::date as day, v.branch, coalesce(v.invoice_number, v.invoice_no::text) as number,
               round(coalesce(nullif(v.net_amount, 0), nullif(v.net_total, 0), v.amount, 0)) as amount,
               coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) as seller
        from public.sales_invoices v
        where v.customer_code = v_code and v.invoice_date > v_from
          and v.branch in ('فرع شكري', 'فرع الشامي')
        order by v.invoice_date desc
        limit 120
      ) x
    ), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(x)
      from (
        select i.invoice_date::date as day, i.branch, i.invoice_number as number, btrim(i.product_name) as name,
               coalesce(i.quantity, 1) as qty, round(coalesce(i.line_total, i.unit_price, 0)) as value
        from public.sales_invoice_items_v21 i
        where i.customer_code = v_code and i.branch in ('فرع شكري', 'فرع الشامي') and i.invoice_date > v_from
        order by i.invoice_date desc
        limit 1500
      ) x
    ), '[]'::jsonb),
    'lead_followups', coalesce((
      select jsonb_agg(jsonb_build_object('at', f.created_at, 'branch', f.branch, 'reach', f.reach, 'outcome', f.outcome,
                                          'note', f.note, 'next_on', f.next_on, 'staff', f.staff_name)
                       order by f.created_at desc)
      from public.cs_lead_followups_v1 f where f.code = v_code
    ), '[]'::jsonb)
  );
end $$;

create or replace function public.dawaa_cs_customers_export_v1(p_tag text default null, p_list_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_tag text := public.dawaa_cs_clean_tag_v1(p_tag);
begin
  if v_tag is null and p_list_id is null then
    raise exception 'اختاري تاج أو قايمة';
  end if;
  return coalesce((
    with who as (
      select distinct t.code from public.cs_customer_tags_v1 t where v_tag is not null and t.tag = v_tag
      union
      select distinct m.code from public.cs_lead_list_members_v1 m where p_list_id is not null and m.list_id = p_list_id
      limit 2000
    )
    select jsonb_agg(r order by r.spend_365 desc nulls last)
    from (
      select w.code,
             (select string_agg(distinct p.branch, ' + ') from public.cs_customer_profile_v1 p where p.code = w.code) as branches,
             (select p.name from public.cs_customer_profile_v1 p where p.code = w.code order by p.last_day desc nulls last limit 1) as name,
             (select p.phone from public.cs_customer_profile_v1 p where p.code = w.code and nullif(p.phone, '') is not null
               order by p.last_day desc nulls last limit 1) as phone,
             (select string_agg(t.tag, '، ' order by t.tag) from public.cs_customer_tags_v1 t where t.code = w.code) as tags,
             (select p.stage from public.cs_customer_profile_v1 p where p.code = w.code order by p.last_day desc nulls last limit 1) as stage,
             (select min(p.first_day) from public.cs_customer_profile_v1 p where p.code = w.code) as first_day,
             (select max(p.last_day) from public.cs_customer_profile_v1 p where p.code = w.code) as last_day,
             (select sum(p.visits_365) from public.cs_customer_profile_v1 p where p.code = w.code) as visits_365,
             (select round(sum(p.spend_365)) from public.cs_customer_profile_v1 p where p.code = w.code) as spend_365,
             (select round(sum(p.spend_30)) from public.cs_customer_profile_v1 p where p.code = w.code) as spend_30,
             (select round(min(p.med_gap)) from public.cs_customer_profile_v1 p where p.code = w.code) as med_gap,
             (select string_agg(x.name || ' ×' || x.n, '، ' order by x.n desc)
                from (select max(btrim(i.product_name)) as name, count(*) as n
                        from public.sales_invoice_items_v21 i
                       where i.customer_code = w.code and i.branch in ('فرع شكري', 'فرع الشامي')
                         and i.invoice_date > now() - interval '365 days'
                         and i.product_name !~ '(توصيل|خدمة|delivery)'
                       group by upper(btrim(i.product_name)) order by count(*) desc limit 6) x) as top_items,
             (select jsonb_build_object('at', f.created_at::date, 'reach', f.reach, 'outcome', f.outcome, 'note', f.note,
                                        'next_on', f.next_on)
                from public.cs_lead_followups_v1 f where f.code = w.code order by f.created_at desc limit 1) as lead_last,
             (select jsonb_build_object('day', q.queue_date, 'result', public.dawaa_cs_task_result_label_v1(q.result),
                                        'staff', (select coalesce(sa.name, sa.username) from public.staff_accounts sa
                                                   where sa.id::text = q.assigned_staff_id))
                from public.customer_service_daily_queue_items q
               where q.customer_code = w.code and q.result is not null
               order by q.queue_date desc limit 1) as team_last
      from who w
    ) r
  ), '[]'::jsonb);
end $$;

revoke all on function public.dawaa_cs_customer_history_v1(text) from public;
revoke all on function public.dawaa_cs_customers_export_v1(text, uuid) from public;
grant execute on function public.dawaa_cs_customer_history_v1(text) to anon, authenticated;
grant execute on function public.dawaa_cs_customers_export_v1(text, uuid) to anon, authenticated;
