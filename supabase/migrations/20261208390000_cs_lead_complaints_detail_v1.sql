-- عملاء د علياء: تفاصيل الشكوى (رقمها وتاريخها وهل الفريق كلّم العميل بعدها) عشان تقفلها بضغطة،
-- و«شكاوي من غير كود» اللي ماكانتش بتظهر لها خالص.
create or replace function public.dawaa_cs_lead_customers_v1()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  return jsonb_build_object(
    'customers', coalesce((
      select jsonb_agg(to_jsonb(x) - 'cv' || coalesce(x.cv, '{}'::jsonb) order by x.priority, x.spend_365 desc nulls last)
      from (
        select s.branch, s.code, s.name, s.phone, s.state, s.vip, s.reason, round(s.spend_365) as spend_365, s.priority,
               (select jsonb_build_object('day', q.queue_date, 'reach', q.reach, 'result', public.dawaa_cs_task_result_label_v1(q.result),
                                          'staff', (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id))
                  from public.customer_service_daily_queue_items q
                 where q.branch = s.branch and q.customer_key = 'c:' || s.code and q.result is not null
                 order by q.queue_date desc limit 1) as team_last,
               (select jsonb_build_object(
                         'complaint', nullif(btrim(regexp_replace(coalesce(v.body, ''), '^\s*\d{1,6}\s*\n', '')), ''),
                         'complaint_id', v.id,
                         'complaint_at', v.created_at,
                         -- آخر مكالمة للفريق من يوم الشكوى أو بعدها (لو موجودة الشكوى غالبًا اتطمّنا عليها).
                         'complaint_team', (select jsonb_build_object('day', q.queue_date, 'result', public.dawaa_cs_task_result_label_v1(q.result),
                                                                     'staff', (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id))
                                              from public.customer_service_daily_queue_items q
                                             where q.branch = s.branch and q.customer_key = 'c:' || s.code and q.result is not null
                                               and q.result <> 'complaint' and q.queue_date >= (v.created_at at time zone 'Africa/Cairo')::date
                                             order by q.queue_date desc limit 1))
                  from public.cs_customer_voice_v1 v
                 where v.branch = s.branch and v.customer_code = s.code and v.status = 'open' and v.kind = 'complaint'
                 order by v.created_at desc limit 1) as cv
        from public.cs_customer_state_v1 s
        where s.owner = 'lead'
          and not exists (select 1 from public.cs_lead_followups_v1 f
                           where f.branch = s.branch and f.code = s.code and f.created_at > now() - interval '7 days')
      ) x), '[]'::jsonb),
    -- شكاوي مفتوحة من غير كود عميل: مالهاش مكان في القايمة، فبتظهر لوحدها وتتقفل بسطر.
    'loose', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'branch', v.branch, 'body', v.body, 'at', v.created_at) order by v.created_at desc)
      from public.cs_customer_voice_v1 v
      where v.status = 'open' and v.kind = 'complaint' and nullif(btrim(coalesce(v.customer_code, '')), '') is null), '[]'::jsonb),
    'month', (
      select jsonb_build_object(
        'called', count(*),
        'answered', count(*) filter (where f.answered),
        'returned', count(*) filter (where exists (
            select 1 from public.sales_invoices i
             where i.customer_code = f.code and i.branch = f.branch and i.invoice_date > f.first_at)))
      from (select f.branch, f.code, min(f.created_at) as first_at, bool_or(f.reach = 'answered') as answered
              from public.cs_lead_followups_v1 f where f.created_at > now() - interval '30 days'
             group by 1, 2) f),
    'recent', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from (select f.branch, f.code, coalesce(s.name, p.name) as name, f.reach, f.outcome, f.note, f.created_at,
                   exists (select 1 from public.sales_invoices i
                            where i.customer_code = f.code and i.branch = f.branch and i.invoice_date > f.created_at) as returned
              from public.cs_lead_followups_v1 f
              left join public.cs_customer_state_v1 s on s.branch = f.branch and s.code = f.code
              left join public.cs_customer_profile_v1 p on p.branch = f.branch and p.code = f.code
             where f.created_at > now() - interval '7 days'
             order by f.created_at desc limit 30) r), '[]'::jsonb)
  );
end $$;

revoke all on function public.dawaa_cs_lead_customers_v1() from public;
grant execute on function public.dawaa_cs_lead_customers_v1() to anon, authenticated;
