-- جزء «خدمة العملاء والمشتريات» في رسالة يوسف الصباحية على تليجرام.
-- قراءة بس، ومتاحة لدالة يوسف (service_role) وحدها.
create or replace function public.youssef_morning_team_v1(p_day date default null)
returns jsonb
language sql
stable
set search_path to ''
set statement_timeout to '6s'
as $function$
with ctx as (
  select (now() at time zone 'Africa/Cairo')::date as today,
    coalesce(p_day, (now() at time zone 'Africa/Cairo')::date - 1) as d
), b(branch) as (values ('فرع شكري'), ('فرع الشامي')),
queue as (
  select q.branch, q.assigned_staff_id::text as account, q.source, q.result, q.reach
  from public.customer_service_daily_queue_items q
  join ctx c on q.queue_date = c.d
  join b on b.branch = q.branch
  where q.status is distinct from 'archived'
), owner_of as (
  -- صاحبة الشيت يومها، مش توزيع الشهر الحالي، عشان أول الشهر مايلخبطش الأسماء.
  select distinct on (x.branch) x.branch, x.account
  from (
    select branch, account, 1 as pick, count(*) as n from queue where account is not null group by 1, 2
    union all
    select m->>'branch', m->>'staff_account_id', 2, 0
    from public.customer_service_daily_task_settings s
    cross join lateral jsonb_array_elements(case when jsonb_typeof(s.members) = 'array' then s.members else '[]'::jsonb end) m
  ) x
  order by x.branch, x.pick, x.n desc
), sheet as (
  select branch, count(*) as total, count(result) as done,
    count(*) filter (where reach = 'answered') as answered,
    count(*) filter (where source = 'request') as requests,
    count(result) filter (where source = 'request') as requests_done
  from queue group by 1
), inv as (
  -- نفس استبعادات صفحة المشتريات: التحويلات والموردين والفواتير المستبعدة.
  select i.branch, i.store, i.serial, i.invoice_day, i.net, i.items, i.supplier_name, k.status as checked
  from ctx c
  join public.purchase_review_invoices i
    on i.invoice_day between least(date_trunc('month', c.d::timestamp)::date, c.d - 14) and c.d
  join b on b.branch = i.branch
  left join public.purchase_review_supplier_terms t on t.supplier_code = i.supplier_code
  left join public.purchase_review_invoice_flags f on f.store = i.store and f.serial = i.serial
  left join public.cs_purchase_checks k on k.store = i.store and k.serial = i.serial
  where not coalesce(t.excluded, false) and not coalesce(f.excluded, false)
), buying as (
  select v.branch,
    count(*) filter (where v.invoice_day = c.d) as day_n,
    round(sum(v.net) filter (where v.invoice_day = c.d)::numeric, 2) as day_net,
    count(*) filter (where v.invoice_day = c.d and v.items < 3) as day_small,
    count(*) filter (where v.invoice_day = c.d and v.checked is not null) as day_checked,
    count(*) filter (where v.invoice_day >= c.d - 14 and v.checked is null) as late_n,
    round(sum(v.net) filter (where v.invoice_day >= date_trunc('month', c.d::timestamp)::date)::numeric, 2) as month_net
  from inv v cross join ctx c group by 1
), coverage as (
  select branch, store, max(last_day) as upto from public.purchase_review_uploads group by 1, 2
), big as (
  select v.branch, v.serial, v.supplier_name, v.items, round(v.net::numeric, 2) as net
  from inv v join ctx c on v.invoice_day = c.d where v.net >= 5000 order by v.net desc limit 4
), problems as (
  select k.branch, count(*) as n from public.cs_purchase_checks k join b on b.branch = k.branch
  where k.status = 'problem' group by 1
)
select jsonb_build_object(
  'today', c.today, 'day', c.d,
  'people', (select jsonb_agg(jsonb_build_object(
      'branch', b.branch, 'name', a.name,
      'first_in', to_char(h.first_in at time zone 'Africa/Cairo', 'HH24:MI'),
      'sheet', to_jsonb(s) - 'branch', 'buying', to_jsonb(y) - 'branch', 'problems', coalesce(p.n, 0)))
    from b
    left join owner_of o on o.branch = b.branch
    left join public.staff_accounts a on a.id::text = o.account
    left join lateral (
      select min(z.first_in) as first_in from public.attendance_daily_summary z
      where z.staff_id::text = a.staff_id::text and z.attendance_date = c.d) h on true
    left join sheet s on s.branch = b.branch
    left join buying y on y.branch = b.branch
    left join problems p on p.branch = b.branch),
  'late_files', (select jsonb_agg(jsonb_build_object('store', v.store, 'upto', v.upto) order by v.store) from coverage v where v.upto < c.d),
  'big', (select jsonb_agg(to_jsonb(g) order by g.net desc) from big g))
from ctx c
where c.d between c.today - 90 and c.today;
$function$;

revoke all on function public.youssef_morning_team_v1(date) from public, anon, authenticated;
grant execute on function public.youssef_morning_team_v1(date) to service_role;
