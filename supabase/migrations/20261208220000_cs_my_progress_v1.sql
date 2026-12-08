-- شاشة «شغلي النهارده» (8/12): الموظفة تعرف هي فين وحققت إيه.
-- النهارده: كام مهمة عليها وكام خلصت. الأسبوع: كلّمت كام عميل، وكام منهم رجع اشترى بعد المكالمة (فاتورة بكوده
-- بعد وقت التسجيل). «رجع» بالفاتورة بس، مش باختيار الموظفة. مفيش مقارنة بأسبوع فات عشان المدد مش متساوية.
create or replace function public.dawaa_cs_my_progress_v1(p_staff_account_id text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_me text := coalesce(p_staff_account_id, a.id::text);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if v_me <> a.id::text and not coalesce(public.dawaa_current_actor_can(array['customer_service_daily_tasks_manage']), false) then
    raise exception 'مش مسموح';
  end if;
  return (
    with t as (
      select distinct on (q.branch, q.customer_code) q.branch, q.customer_code, q.queue_date,
             coalesce(q.completed_at, q.queue_date::timestamptz) as at
      from public.customer_service_daily_queue_items q
      where q.assigned_staff_id = v_me and q.result is not null and q.customer_code is not null
        and q.queue_date between v_today - 6 and v_today
      order by q.branch, q.customer_code, q.queue_date
    ), b as (
      select t.*, exists (select 1 from public.sales_invoices v
                          where v.customer_code = t.customer_code and v.branch = t.branch and v.invoice_date > t.at) as bought
      from t
    )
    select jsonb_build_object(
      'today_total', (select count(*) from public.customer_service_daily_queue_items q where q.queue_date = v_today and q.assigned_staff_id = v_me),
      'today_done', (select count(*) from public.customer_service_daily_queue_items q where q.queue_date = v_today and q.assigned_staff_id = v_me and q.result is not null),
      'week_contacted', count(*) filter (where b.queue_date > v_today - 7),
      'week_returned', count(*) filter (where b.queue_date > v_today - 7 and b.bought))
    from b);
end $$;
grant execute on function public.dawaa_cs_my_progress_v1(text) to anon, authenticated;
