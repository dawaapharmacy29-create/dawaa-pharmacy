-- تفاصيل إضافية لشيت المكالمات وقت التحميل بس (مش وقت فتح الصفحة، عشان السرعة):
-- بيشتري إيه (أكتر ٣ أصناف السنة دي)، الدكتور اللي بيتعامل معاه، رصيد الكاش باك، شكوى مفتوحة، عميل مهم،
-- وكام مرة كلمناه قبل كده وكام مرة رد.
create or replace function public.dawaa_cs_sheet_context_v1(p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
begin
  if coalesce(array_length(p_ids, 1), 0) > 800 then raise exception 'مهام كتير قوي في طلب واحد'; end if;
  return coalesce((
    select jsonb_object_agg(q.id::text, jsonb_strip_nulls(jsonb_build_object(
      'items', (select jsonb_agg(x.name order by x.n desc, x.last desc) from (
                  select max(i.product_name) as name, count(*) as n, max(i.invoice_date) as last
                  from public.sales_invoice_items_v21 i
                  where i.customer_code = q.code and i.branch = q.branch and i.invoice_date > now() - interval '365 days'
                    and i.product_name !~* '(توصيل|خدمة|delivery)'
                  group by upper(btrim(i.product_name)) order by count(*) desc, max(i.invoice_date) desc limit 3) x),
      'doctor', (select x.s from (
                   select coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) as s
                   from (select v.* from public.sales_invoices v where v.customer_code = q.code
                         order by v.invoice_date desc limit 30) v
                   where v.branch = q.branch and v.invoice_date > now() - interval '365 days') x
                 where x.s is not null group by 1 order by count(*) desc limit 1),
      'cashback', (select round(sum(case when l.transaction_type = 'debit' then -l.points_amount else l.points_amount end))
                   from public.customer_points_ledger l where l.branch = q.branch and l.customer_code = q.code),
      'complaint', (select coalesce(nullif(btrim(v.body), ''), 'من غير تفاصيل') from public.cs_customer_voice_v1 v
                    where v.branch = q.branch and v.customer_code = q.code and v.status = 'open' and v.kind = 'complaint'
                    order by v.created_at desc limit 1),
      'vip', (select nullif(s.vip, false) from public.cs_customer_state_v1 s where s.branch = q.branch and s.code = q.code),
      'calls', (select nullif(count(*) filter (where h.result is not null), 0) from public.customer_service_daily_queue_items h
                where h.branch = q.branch and h.customer_key = 'c:' || q.code and h.queue_date < q.queue_date),
      'answered', (select nullif(count(*) filter (where h.reach = 'answered'), 0) from public.customer_service_daily_queue_items h
                   where h.branch = q.branch and h.customer_key = 'c:' || q.code and h.queue_date < q.queue_date)
    )))
    from (select t.id, t.branch, t.queue_date, nullif(btrim(t.customer_code), '') as code
          from public.customer_service_daily_queue_items t where t.id = any(p_ids)) q
    where q.code is not null), '{}'::jsonb);
end $$;
revoke all on function public.dawaa_cs_sheet_context_v1(uuid[]) from public;
grant execute on function public.dawaa_cs_sheet_context_v1(uuid[]) to anon, authenticated;
