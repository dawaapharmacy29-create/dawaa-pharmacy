-- العملاء الجداد والمش متكودين مايضيعوش (2026-12-08).
-- البناء كان بيبص على فواتير «امبارح» بس: اليوم اللي ماحدش جهّز فيه شيت (الجمعة 4/12) أو ملف مبيعات اترفع بعد
-- التجهيز كان بيضيّع عملاءه (٨ مش متكودين و١٥ جداد في أسبوع). دلوقتي آخر ٧ أيام، واللي اتعملّه مهمة قبل كده مابيتكررش.
-- وكمان الرقم المكتوب بـ 20 / ‎+20 في الملاحظة بيتقري.

-- ١) مش متكود (ملاحظة الفاتورة).
do $$
declare
  v_def text := pg_get_functiondef('public.dawaa_cs_uncoded_note_tasks_build_v1'::regproc);
  v_done text := 'q0.customer_key = ''p:'' || n.ph and q0.queue_date < v_day';
begin
  if position(v_done in v_def) > 0 then
    return;
  end if;
  if position('and o.invoice_date >= v_y_from and o.invoice_date < v_y_to' in v_def) = 0
     or position('''(?:^|[^0-9])0?(1[0125][0-9]{8})(?:$|[^0-9])''' in v_def) = 0
     or position('      and not exists (select 1 from cs_on o where o.phone = right(n.ph, 10))' in v_def) = 0 then
    raise exception 'anchor not found in dawaa_cs_uncoded_note_tasks_build_v1';
  end if;
  v_def := replace(v_def, 'and o.invoice_date >= v_y_from and o.invoice_date < v_y_to',
                   'and o.invoice_date >= v_y_from - interval ''6 days'' and o.invoice_date < v_y_to');
  v_def := replace(v_def, '''(?:^|[^0-9])0?(1[0125][0-9]{8})(?:$|[^0-9])''',
                   '''(?:^|[^0-9])(?:20|0)?(1[0125][0-9]{8})(?:$|[^0-9])''');
  v_def := replace(v_def, '      and not exists (select 1 from cs_on o where o.phone = right(n.ph, 10))',
                   '      and not exists (select 1 from cs_on o where o.phone = right(n.ph, 10))
      and not exists (select 1 from public.customer_service_daily_queue_items q0
                      where q0.branch = n.branch and ' || v_done || ')');
  execute v_def;
end $$;

-- ٢) عميل جديد بكود: اللي أول شراه في آخر أسبوع وماتعملوش أي مهمة من ساعتها.
do $$
declare
  v_def text := pg_get_functiondef('public.dawaa_cs_daily_tasks_build_v1'::regproc);
  v_anchor text := 'where o.customer_code = y.raw and o.branch in (''فرع شكري'', ''فرع الشامي'') and o.invoice_date < v_y_from
  )
  on conflict (queue_date, branch, customer_key) do nothing;';
  v_add text := $add$

  -- أيام من غير شيت (الجمعة) أو ملف مبيعات متأخر: العميل الجديد من آخر أسبوع اللي ماتعملوش أي مهمة.
  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select distinct on (btrim(f.customer_code))
         v_day, f.branch, 'c:' || btrim(f.customer_code), btrim(f.customer_code),
         coalesce(nullif(f.customer_name, ''), btrim(f.customer_code)),
         nullif(regexp_replace(coalesce(nullif(f.whatsapp_phone, ''), nullif(f.customer_phone, ''), f.phone, ''), '\D', '', 'g'), ''),
         'new_customer', '2',
         'أول شرا يوم ' || to_char((f.invoice_date at time zone 'Africa/Cairo')::date, 'DD/MM') || ' بـ ' ||
           round(coalesce(f.net_amount, f.total_amount, 0)) || ' ج: سجّله على التليفون وابعت الترحيب',
         'not_started', a.id::text, coalesce(a.name, a.username),
         jsonb_build_object('value', round(coalesce(f.net_amount, f.total_amount, 0)), 'stage', 'new', 'late', true)
  from public.sales_invoices f
  where f.branch in ('فرع شكري', 'فرع الشامي')
    and f.invoice_date >= v_y_from - interval '6 days' and f.invoice_date < v_y_from
    and nullif(btrim(f.customer_code), '') is not null and btrim(f.customer_code) <> '7'
    and coalesce(f.customer_name, '') !~ '(صيدلي|مستشف|مصنع|شرك|دواء |عياد|مركز|معمل|مستوصف)'
    and coalesce(f.invoice_category, '') not like 'internal%'
    and coalesce(f.customer_type, '') <> 'internal_account'
    and not exists (select 1 from public.sales_invoices o
                    where o.customer_code = f.customer_code and o.branch in ('فرع شكري', 'فرع الشامي')
                      and o.invoice_date < f.invoice_date)
    and not exists (select 1 from public.customer_service_daily_queue_items q
                    where q.customer_code = btrim(f.customer_code)
                      and q.queue_date >= (f.invoice_date at time zone 'Africa/Cairo')::date)
  order by btrim(f.customer_code), f.invoice_date
  on conflict (queue_date, branch, customer_key) do nothing;$add$;
begin
  if position('''late'', true' in v_def) > 0 then
    return;
  end if;
  if position(v_anchor in v_def) = 0 then
    raise exception 'anchor not found in dawaa_cs_daily_tasks_build_v1';
  end if;
  execute replace(v_def, v_anchor, v_anchor || v_add);
end $$;
