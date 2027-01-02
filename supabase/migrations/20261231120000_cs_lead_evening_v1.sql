-- شغل المسئولة بالليل بعد الفريق: ملفات النهارده وصلت ولا لأ، والدكاترة اللي بيكتبوا من غير كود، وعملاء VIP
-- اللي زادوا وقلّوا واختفوا، وأرشيف آراء العملاء، وربط الطلب بالعميل من رقمه.
-- الحساب بيبدأ من أول يوم شغل على الصفحات، ويوم غياب صاحب الشيت مش محسوب، ورسايل الجروب ليها ٤٨ ساعة عشان أيام الفرع.
create or replace function internal.cs_lead_preview_v1(v_today date, v_from date)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
with k as (
  select v_today as today, v_from as cs, (v_from::timestamp at time zone 'Africa/Cairo') as cs_at,
    -- أول يوم بيتحسب عليها: بداية الدورة، أو أول يوم شغل على الصفحات
    case when v_today >= date '2027-01-02' then greatest(v_from, date '2027-01-02') else v_from end as start,
    (select lead_staff_account_id from public.customer_service_daily_task_settings where id = 1) as lead
),
saves as (
  select s.action, s.ref, s.data, s.at from public.cs_lead_saves_v1 s where s.undone_at is null and s.at > now() - interval '70 days'
),
replies as (
  -- أول رد على كل شكوى: رد متسجل عليها، أو مكالمة للعميل بعدها
  select v.id, f.txt, f.at from public.cs_customer_voice_v1 v, k, lateral (
    select z.txt, z.at from (
      select coalesce(l.note, case l.reach when 'whatsapp' then 'اتبعت واتساب' else 'اتكلمنا' end) as txt, l.created_at as at
      from public.cs_lead_followups_v1 l where l.code = v.customer_code and l.created_at > v.created_at and l.reach in ('answered', 'whatsapp')
      union all
      select s.data->>'text', s.at from saves s where s.ref = v.id::text and s.action in ('complaint_reply', 'complaint_try')
    ) z order by z.at limit 1) f
  where v.kind = 'complaint' and (v.status = 'open' or v.closed_at >= k.cs_at)
),
calls as (
  select f.code, min(f.created_at) filter (where f.reach in ('answered', 'whatsapp')) as first_at,
    bool_or(f.reach in ('answered', 'whatsapp')) as contacted, bool_or(f.reach = 'answered') as answered
  from public.cs_lead_followups_v1 f, k where f.created_at >= k.cs_at group by f.code
),
base as (
  select distinct on (code) branch, code, name, phone, reason, state from (
    select s.branch, s.code, s.name, s.phone, s.reason, s.state, 0 as o, 0::numeric as spend from public.cs_customer_state_v1 s where s.owner = 'lead' and s.vip
    union all
    select l.branch, m.code, m.name, null, null, null, 1, 0 from public.cs_lead_list_members_v1 m
      join public.cs_lead_lists_v1 l on l.id = m.list_id and l.archived_at is null
    union all
    -- كلّمتهم الشهر ده وهم من الكبار: يفضلوا محسوبين حتى لو حالتهم اتحسّنت وخرجوا من القايمة
    select p.branch, p.code, p.name, p.phone, null, null, 2, p.spend_365 from calls c
      join public.cs_customer_profile_v1 p on p.code = c.code and p.tier = 'A' where c.contacted
  ) x order by code, o, spend desc nulls last
),
bought as (
  select c.code, b.day, b.net from calls c cross join lateral (
    select (i.invoice_date at time zone 'Africa/Cairo')::date as day, coalesce(i.net_amount, i.total_amount) as net
    from public.sales_invoices i
    where i.customer_code = c.code and coalesce(i.net_amount, i.total_amount, 0) > 0
      and i.invoice_date >= (((c.first_at at time zone 'Africa/Cairo')::date + 1)::timestamp at time zone 'Africa/Cairo')
      and i.invoice_date < (((c.first_at at time zone 'Africa/Cairo')::date + 15)::timestamp at time zone 'Africa/Cairo')
      and coalesce(i.invoice_type, '') !~ 'مرتجع|ملغ' and coalesce(i.save_status, '') !~* 'cancel|void|ملغ'
    order by i.invoice_date limit 1) b
  where c.contacted and exists (select 1 from base where base.code = c.code)
),
fresh_codes as materialized (
  -- الجداد: أول مرة ليهم في الفرعين، ومعاهم رقم
  select p.code, p.branch, p.name, p.phone, p.first_day as f, p.last_day, p.spend_365 from public.cs_customer_profile_v1 p, k
  where p.first_day between least(k.start - 30, k.today - 60) and k.today and coalesce(p.is_person, true) and coalesce(p.phone, '') <> ''
    and not exists (select 1 from public.cs_customer_profile_v1 o where o.code = p.code and (o.first_day, o.branch) < (p.first_day, p.branch))
),
fresh as materialized (
  -- الجديد الكبير: أول فاتورة ٤٠٠ أو أكتر، وأول يوم اشترى فيه تاني
  select c.code, c.branch, c.name, c.phone, c.f, s.net1, s.again from fresh_codes c cross join lateral (
    select sum(coalesce(i.net_amount, i.total_amount)) filter (where (i.invoice_date at time zone 'Africa/Cairo')::date = c.f) as net1,
      min((i.invoice_date at time zone 'Africa/Cairo')::date) filter (where (i.invoice_date at time zone 'Africa/Cairo')::date > c.f and coalesce(i.net_amount, i.total_amount, 0) > 0) as again
    from public.sales_invoices i where i.customer_code = c.code and i.invoice_date >= (c.f::timestamp at time zone 'Africa/Cairo')
      and coalesce(i.invoice_type, '') !~ 'مرتجع|ملغ' and coalesce(i.save_status, '') !~* 'cancel|void|ملغ') s
  where c.spend_365 >= 400 and s.net1 >= 400
),
fresh_due as (
  -- بيتحسب في الشهر اللي بيكمّل فيه ٣٠ يوم. أول شهر: اللي لحقت تكلّمهم بس
  select c.*, z.code is not null as big, z.again from fresh_codes c join k on c.f <= k.today - 30
    and c.f >= case when k.start = date '2027-01-02' then date '2026-12-12' else k.start - 30 end left join fresh z on z.code = c.code
),
won_calls as materialized (
  select distinct f.code, (f.created_at at time zone 'Africa/Cairo')::date as d
  from k join public.cs_lead_followups_v1 f on f.reach = 'answered' and f.created_at >=
    (case when k.today >= date '2027-01-02' then greatest(k.cs - 14, date '2027-01-02') else k.cs - 14 end)::timestamp at time zone 'Africa/Cairo'
),
won_days as materialized (
  select c.code, c.d, (i.invoice_date at time zone 'Africa/Cairo')::date as day, coalesce(i.net_amount, i.total_amount, 0) as net
  from won_calls c cross join lateral (select x.invoice_date, x.net_amount, x.total_amount from public.sales_invoices x where x.customer_code = c.code
    and x.invoice_date >= ((c.d - 120)::timestamp at time zone 'Africa/Cairo') and x.invoice_date < ((c.d + 15)::timestamp at time zone 'Africa/Cairo')
    and coalesce(x.invoice_type, '') !~ 'مرتجع|ملغ' and coalesce(x.save_status, '') !~* 'cancel|void|ملغ' offset 0) i
),
won as (
  select g.code, min(g.bought) as day from (
    select w.code, w.d, max(w.day) filter (where w.day < w.d) as last_day, min(w.day) filter (where w.day > w.d and w.net > 0) as bought,
      coalesce(sum(w.net) filter (where w.day < w.d and w.day >= w.d - 30), 0) as m1, coalesce(sum(w.net) filter (where w.day < w.d - 30), 0) / 3 as m3
    from won_days w group by w.code, w.d) g
  cross join lateral (select max(z.med_gap) as gap, bool_or(z.tier = 'A') as big from public.cs_customer_profile_v1 z where z.code = g.code) p
  where g.bought >= (select start from k) and (p.big or exists (select 1 from base where base.code = g.code))
    and (g.last_day is null or g.d - g.last_day > greatest(coalesce(p.gap, 30) * 2, 45) or g.m1 < g.m3 * 0.7)
  group by g.code
),
req_all as (
  select g.*, extract(epoch from now() - g.sent_at) / 3600 as age,
    case when g.bought_at is not null then g.bought_at::timestamp at time zone 'Africa/Cairo' end as buy_ts,
    case when g.status in ('notified', 'delivered', 'cancelled') then g.status_at end as st_ts,
    case when g.followup_outcome in ('done_ok', 'satisfied', 'ordered', 'not_needed', 'registered') then g.followup_at end as fu_ts
  from public.customer_request_group_log_v1 g, k where g.request_day >= k.cs
),
req_text as (
  -- من غير المنشن (@رقم) عشان رقم الزميل مايتحسبش رقم عميل
  select r.fingerprint, regexp_replace(translate(coalesce(r.body, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '@\S*[+0-9 ]*', '', 'g') as txt from req_all r
),
req as (
  -- طلب عميل = فيه كود (مش سعر) أو رقم موبايل
  select r.* from req_all r join req_text t on t.fingerprint = r.fingerprint
  where (btrim(coalesce(r.customer_code, '')) <> '' and t.txt !~ (regexp_replace(r.customer_code, '\D', '', 'g') || '\s*(علينا|جنيه)'))
    or regexp_replace(t.txt, '[\s-]', '', 'g') ~ '(01|201)[0125][0-9]{8}'
),
grp as (
  select g.*, extract(epoch from now() - g.created_at) / 3600 as age from public.cs_group_followups g, k
  where g.request_day >= k.start and g.kind not in ('health', 'general', 'congrats', 'service', 'trial')
    and (g.task_id is null or g.lead_at is not null)
),
open_grp as (
  select * from grp where lead_action is null and task_id is null
  order by coalesce(urgent, false) desc,
    coalesce(array_position(array['complaint', 'apology', 'shortage', 'treatment', 'refill', 'win_back', 'alternative', 'register'], kind), 9), sent_at
  limit 10
),
queue as (
  select q.branch, q.queue_date, q.completed_at from public.customer_service_daily_queue_items q, k
  where q.queue_date >= k.start and q.queue_date < k.today and q.assigned_staff_id is distinct from k.lead
    and coalesce(q.status, '') not in ('cancelled', 'canceled')
    -- يوم صاحب الشيت ماحضرش فيه وماتعملش منه حاجة: مش محسوب على حد
    and (q.completed_at is not null or not exists (
      select 1 from public.staff_accounts sa join public.attendance_daily_summary t on t.staff_id::text = sa.staff_id::text
      where sa.id::text = q.assigned_staff_id and t.attendance_date = q.queue_date and t.first_in is null))
),
day_queue as (
  select q.branch, count(*) as total, count(q.completed_at) as done, max(q.assigned_staff_id) as member
  from public.customer_service_daily_queue_items q, k
  where q.queue_date = k.today and q.assigned_staff_id is distinct from k.lead and coalesce(q.status, '') not in ('cancelled', 'canceled')
  group by q.branch
),
codes as (
  -- متابعات آخر أسبوعين: مين بيكتب من غير كود ولا رقم، ومين كلامه مش كفاية
  select g.staff_id, g.branch, count(*) as total,
    count(*) filter (where nullif(btrim(coalesce(g.customer_code, '')), '') is null and g.customer_phone is null) as no_code,
    count(*) filter (where cardinality(regexp_split_to_array(btrim(regexp_replace(coalesce(g.body, ''), '[0-9٠-٩\s]+', ' ', 'g')), ' ')) < 4) as thin,
    (array_agg(left(g.body, 160) order by g.sent_at desc) filter (where nullif(btrim(coalesce(g.customer_code, '')), '') is null and g.customer_phone is null))[1] as example,
    max(g.request_day) as last_day
  from public.cs_group_followups g, k where g.request_day >= k.today - 14 and g.staff_id is not null
  group by g.staff_id, g.branch
),
moves as (
  select * from (
    select z.*, count(*) over (partition by z.move) as all_n,
      row_number() over (partition by z.move order by case when z.move = 'gone' then z.spend_365 else abs(z.spend_30 - z.avg_month_prev) end desc nulls last, z.code) as rn
    from (
      select p.branch, p.code, p.name, p.phone, p.spend_365, p.spend_30, p.avg_month_prev, p.med_gap, k.today - p.last_day as ago,
        case when k.today - p.last_day > greatest(coalesce(p.med_gap, 30) * 2, 45) then 'gone'
          when p.spend_30 < p.avg_month_prev * 0.4 then 'fell'
          when p.spend_30 < p.avg_month_prev * 0.7 then 'less'
          when p.spend_30 >= p.avg_month_prev * 1.3 then 'more' end as move
      from public.cs_customer_profile_v1 p, k where p.tier = 'A' and coalesce(p.is_person, true) and p.avg_month_prev > 0
        -- مجموعة المقارنة في الحضانة مابتتكلمش
        and not exists (select 1 from public.cs_incubation_members_v1 m where m.code = p.code and m.arm = 'control' and m.status = 'active')
    ) z where z.move is not null
  ) y where y.rn <= 40
),
chats as (
  select w.* from (
    select w.id, w.staff_id, w.branch, w.customer_name, w.raw_text, w.conversation_started_at,
      row_number() over (partition by w.staff_id order by md5(w.id::text || k.today::text)) as rn,
      (select count(*) from public.conversation_sales_reviews_official_v1 o where o.staff_id = w.staff_id and o.reviewer_id::text = k.lead and o.reviewed_at >= k.cs_at) as had
    from public.whatsapp_review_sources w, k
    where w.conversation_started_at >= greatest(now() - interval '10 days', k.cs_at) and w.staff_id::text is distinct from (select a.staff_id::text from public.staff_accounts a where a.id::text = k.lead)
      and not exists (select 1 from saves s where s.action = 'chat_skip' and s.ref = w.id::text) and w.staff_id is not null and w.branch is not null
      and w.deleted_at is null and w.official_review_id is null and w.message_count between 6 and 60 and w.review_status = 'ready_detailed'
      and exists (select 1 from public.dawaa_review_sample_pool_v1() p where p.staff_id = w.staff_id)
      and not exists (select 1 from public.conversation_sales_reviews_official_v1 o where o.whatsapp_review_source_id = w.id)
  ) w order by w.had, w.rn, w.id limit 8
),
cam as (
  select s.*, r.sample_id is not null and not coalesce(r.skipped, false) as reviewed, r.sample_id as rid
  from public.evaluation_review_samples_v1 s left join public.evaluation_invoice_reviews_v1 r on r.sample_id = s.id, k
  where s.cycle_start = k.cs and s.kind = 'invoice' and s.excluded_at is null
    and public.dawaa_review_sample_reviewer_v1(s.id, s.reviewer) = 'lead'
)
select jsonb_build_object(
  'today', (select today from k), 'from', (select cs from k), 'to', ((select cs from k) + interval '1 month')::date - 1,
  'complaints', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'branch', v.branch, 'code', nullif(btrim(coalesce(v.customer_code, '')), ''),
      'name', coalesce(v.customer_name, p.name), 'phone', p.phone, 'body', v.body, 'age', extract(epoch from now() - v.created_at) / 3600,
      'old', v.created_at < ((select start from k)::timestamp at time zone 'Africa/Cairo'),
      'reply', f.txt, 'reply_after', extract(epoch from f.at - v.created_at) / 3600,
      'fix', (select s.data->>'text' from saves s where s.action = 'complaint_try' and s.ref = v.id::text order by s.at desc limit 1)) order by v.created_at)
    from public.cs_customer_voice_v1 v
    left join lateral (select z.name, z.phone from public.cs_customer_profile_v1 z where z.code = v.customer_code order by (z.branch = v.branch) desc limit 1) p on true
    left join replies f on f.id = v.id
    where v.kind = 'complaint' and v.status = 'open'), '[]'::jsonb),
  'closed', (select jsonb_build_object('all', count(*), 'fixed', count(*) filter (where v.closed_at - v.created_at < interval '72 hours'
      and least(f.at, v.closed_at) - v.created_at < interval '24 hours'))
    from public.cs_customer_voice_v1 v left join replies f on f.id = v.id, k where v.kind = 'complaint' and v.status = 'closed' and v.closed_at >= k.cs_at
      and v.created_at >= (k.start::timestamp at time zone 'Africa/Cairo')),
  'opinions', (select count(*) from public.cs_customer_voice_v1 v, k where v.kind <> 'complaint' and v.created_at >= k.cs_at),
  'opinion_rows', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'branch', z.branch, 'code', z.customer_code, 'name', coalesce(z.customer_name, z.customer_code), 'kind', z.kind,
      'body', z.body, 'day', (z.created_at at time zone 'Africa/Cairo')::date, 'open', z.status = 'open', 'result', z.close_note) order by z.created_at desc)
    from (select v.* from public.cs_customer_voice_v1 v where coalesce(v.close_note, '') not like 'اتراجعت%' order by v.created_at desc limit 200) z), '[]'::jsonb),
  'requests_done', coalesce((select jsonb_agg(jsonb_build_object('id', r.fingerprint, 'branch', r.branch, 'code', r.customer_code, 'name', r.customer_name,
      'phone', null, 'items', left(coalesce(nullif(r.details, ''), r.body), 200), 'doctor', coalesce(st.name, r.sender_name), 'age', r.age, 'team', null,
      'answer', s.data->>'answer', 'note', s.data->>'note') order by s.at desc)
    from saves s join req r on r.fingerprint = s.ref left join public.staff st on st.id = r.staff_id where s.action = 'request_answer'), '[]'::jsonb),
  'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.fingerprint, 'branch', r.branch, 'code', r.customer_code,
      'name', coalesce(r.customer_name, p.name), 'phone', coalesce(nullif(btrim(r.customer_phone), ''), p.phone), 'items', left(coalesce(nullif(r.details, ''), r.body), 200),
      'doctor', coalesce(st.name, r.sender_name), 'age', r.age, 'team', public.dawaa_cs_task_result_label_v1(r.followup_outcome),
      'old', r.request_day < (select start from k),
      'reminded', exists (select 1 from saves s where s.action = 'request_remind' and s.ref = r.fingerprint and s.at > now() - interval '40 hours')) order by r.sent_at)
    from req r left join public.staff st on st.id = r.staff_id left join public.cs_customer_profile_v1 p on p.branch = r.branch and p.code = r.customer_code
    where coalesce(r.buy_ts, r.st_ts, r.fu_ts) is null), '[]'::jsonb),
  'loose_requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.fingerprint, 'branch', r.branch, 'body', left(r.body, 300)) order by r.sent_at)
    from req_all r where not exists (select 1 from req where req.fingerprint = r.fingerprint)), '[]'::jsonb),
  'request_counts', (select jsonb_build_object('asked', count(*), 'answered', count(*) filter (where least(r.buy_ts, r.st_ts, r.fu_ts) - r.sent_at < interval '72 hours'),
      'sold', (select count(*) from req where bought_at is not null and request_day >= (select start from k))) from req r where coalesce(r.buy_ts, r.st_ts, r.fu_ts) is not null and r.request_day >= (select start from k)),
  'old_requests', (select count(*) from public.customer_request_group_log_v1 g, k where g.request_day < k.cs and g.request_day >= k.cs - 30
      and g.bought_at is null and g.status not in ('notified', 'delivered', 'cancelled')
      and coalesce(g.followup_outcome, '') not in ('done_ok', 'satisfied', 'ordered', 'not_needed', 'registered')),
  'vips', coalesce((select jsonb_agg(jsonb_build_object('branch', b.branch, 'code', b.code, 'name', coalesce(b.name, p.name), 'phone', coalesce(b.phone, p.phone),
      'state', b.state, 'reason', b.reason, 'year', p.spend_365, 'month', p.spend_30, 'prev', p.avg_month_prev, 'gap', p.med_gap,
      'last', (select today from k) - p.last_day, 'bought', case when o.code is not null then jsonb_build_object('day', o.day, 'net', o.net) end,
      'calls', (select jsonb_agg(jsonb_build_object('at', z.created_at, 'reach', z.reach, 'outcome', z.outcome, 'note', z.note, 'next_on', z.next_on) order by z.created_at desc)
        from (select * from public.cs_lead_followups_v1 f where f.code = b.code and f.created_at > now() - interval '30 days' order by f.created_at desc limit 5) z)))
    from base b left join public.cs_customer_profile_v1 p on p.branch = b.branch and p.code = b.code left join bought o on o.code = b.code), '[]'::jsonb),
  'vip_counts', (select jsonb_build_object('contacted', count(*) filter (where contacted), 'replied', count(*) filter (where answered),
      'bought', (select count(*) from bought), 'won', (select count(*) from won), 'today', (select count(distinct f.code) from public.cs_lead_followups_v1 f, k
        where f.reach in ('answered', 'whatsapp') and (f.created_at at time zone 'Africa/Cairo')::date = k.today and exists (select 1 from base where base.code = f.code)
          and not exists (select 1 from fresh where fresh.code = f.code)))
    from calls where exists (select 1 from base where base.code = calls.code) or exists (select 1 from fresh where fresh.code = calls.code)),
  'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.fingerprint, 'branch', g.branch, 'doctor', coalesce(st.name, g.sender), 'kind', g.kind,
      'body', left(g.body, 400), 'code', g.customer_code, 'age', g.age, 'guesses', case when g.customer_code is null and g.staff_id is not null then (
        select jsonb_agg(jsonb_build_object('code', y.code, 'name', y.name)) from (
          select btrim(i.customer_code) as code, max(i.customer_name) as name from public.sales_invoices i
          where i.staff_id = g.staff_id::text and i.branch = g.branch
            and i.invoice_date >= (g.request_day - 1)::timestamptz and i.invoice_date < (g.request_day + 2)::timestamptz
            and i.invoice_datetime between ((g.sent_at at time zone 'Africa/Cairo') at time zone 'UTC') - interval '75 minutes' and ((g.sent_at at time zone 'Africa/Cairo') at time zone 'UTC') + interval '5 minutes'
            and btrim(coalesce(i.customer_code, '')) not in ('', '0', '5', '7', '10', '20', '54', '170', '4902', '12820')
            and btrim(coalesce(i.customer_name, '')) !~ '^دواء(\s|$)'
            and not starts_with(regexp_replace(btrim(coalesce(i.customer_name, '')), '^د[\s/.]+', ''), regexp_replace(btrim(st.name), '^د[\s/.]+', ''))
          group by 1 order by max(i.invoice_datetime) desc limit 4) y) end) order by g.sent_at)
    from open_grp g left join public.staff st on st.id = g.staff_id), '[]'::jsonb),
  'group_counts', (select jsonb_build_object('all', count(*) filter (where lead_at is not null and lead_action <> 'skip'),
      'ok', count(*) filter (where lead_at is not null and lead_action <> 'skip' and lead_at - created_at < interval '48 hours'),
      'late', count(*) filter (where lead_at is null and age >= 48), 'open', count(*) filter (where lead_at is null)) from grp),
  'quality', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'day', r.sample_day, 'branch', r.branch, 'kind', q.reason,
      'recorded', concat_ws(' · ', public.dawaa_cs_task_result_label_v1(q.result), q.result_note), 'bought', x.net, 'after', x.day - r.sample_day) order by r.sample_day desc, r.branch, r.picked_rank)
    from (select z.* from public.cs_quality_reviews_v1 z, k where z.status = 'pending' and z.sample_day >= k.cs and z.sample_day < k.today order by z.sample_day desc, z.branch, z.picked_rank limit 10) r
    join public.customer_service_daily_queue_items q on q.id = r.task_id
    left join lateral (select (i.invoice_date at time zone 'Africa/Cairo')::date as day, coalesce(i.net_amount, i.total_amount) as net from public.sales_invoices i
      where i.customer_code = nullif(q.customer_code, '') and coalesce(i.net_amount, i.total_amount, 0) > 0
        and i.invoice_date >= ((r.sample_day + 1)::timestamp at time zone 'Africa/Cairo') and i.invoice_date < ((r.sample_day + 8)::timestamp at time zone 'Africa/Cairo')
      order by i.invoice_date limit 1) x on true), '[]'::jsonb),
  'team', coalesce((select jsonb_agg(jsonb_build_object('branch', t.branch, 'done', t.done, 'total', t.total, 'last_day', t.last_day, 'last_done', t.last_done,
      'reminded', exists (select 1 from saves s, k where s.action = 'team_remind' and s.ref = t.branch and (s.at at time zone 'Africa/Cairo')::date = k.today)) order by t.branch desc)
    from (select q.branch, count(*) as total, count(q.completed_at) as done, max(q.queue_date) as last_day,
      count(q.completed_at) filter (where q.queue_date = q.latest) as last_done
      from (select z.*, max(z.queue_date) over (partition by z.branch) as latest from queue z) q group by q.branch) t), '[]'::jsonb),
  'chats', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'doctor', st.name, 'branch', c.branch, 'customer', c.customer_name, 'text', left(c.raw_text, 7000)) order by c.had, c.rn, c.id)
    from chats c join public.staff st on st.id = c.staff_id), '[]'::jsonb),
  'files', coalesce((select jsonb_agg(jsonb_build_object('branch', b.branch, 'member', split_part(btrim(st.name), ' ', 1), 'present', coalesce(t.first_in is not null, true), 'done', coalesce(q.done, 0), 'total', coalesce(q.total, 0),
      'followups', (select max(g.created_at) from public.cs_group_followups g where g.branch = b.branch and g.created_at > now() - interval '40 days'),
      'requests', (select max(g.created_at) from public.customer_request_group_log_v1 g where g.branch = b.branch and coalesce(g.file_name, '') <> 'app' and g.request_day > k.today - 40),
      'chats', (select max(w.created_at) from public.whatsapp_review_sources w where w.branch = b.branch and w.created_at > now() - interval '15 days')))
    from k cross join (values ('فرع شكري'), ('فرع الشامي')) b(branch)
    left join day_queue q on q.branch = b.branch
    left join public.staff_accounts sa on sa.id::text = coalesce(q.member, (select z.assigned_staff_id from public.customer_service_daily_queue_items z
      where z.branch = b.branch and z.queue_date between k.today - 3 and k.today and z.assigned_staff_id is distinct from k.lead order by z.queue_date desc limit 1))
    left join public.staff st on st.id::text = sa.staff_id::text
    left join public.attendance_daily_summary t on t.staff_id::text = sa.staff_id::text and t.attendance_date = k.today), '[]'::jsonb),
  'coders', coalesce((select jsonb_agg(jsonb_build_object('id', c.staff_id, 'doctor', st.name, 'branch', c.branch, 'total', c.total, 'no_code', c.no_code, 'thin', c.thin, 'example', c.example, 'last', c.last_day,
      'talked', (select max((s.at at time zone 'Africa/Cairo')::date) from saves s where s.action = 'doctor_talk' and s.ref = c.staff_id::text)) order by c.no_code desc, c.thin desc)
    from codes c join public.staff st on st.id = c.staff_id where c.no_code > 0 or c.thin >= 3), '[]'::jsonb),
  'moves', coalesce((select jsonb_agg(jsonb_build_object('move', m.move, 'all', m.all_n, 'branch', m.branch, 'code', m.code, 'name', m.name, 'phone', m.phone, 'state', null, 'reason', null,
      'year', m.spend_365, 'month', m.spend_30, 'prev', m.avg_month_prev, 'gap', m.med_gap, 'last', m.ago, 'bought', null,
      'calls', (select jsonb_agg(jsonb_build_object('at', z.created_at, 'reach', z.reach, 'outcome', z.outcome, 'note', z.note, 'next_on', z.next_on) order by z.created_at desc)
        from (select * from public.cs_lead_followups_v1 f where f.code = m.code and f.created_at > now() - interval '30 days' order by f.created_at desc limit 5) z)) order by m.move, m.rn)
    from moves m), '[]'::jsonb),
  'fresh', coalesce((select jsonb_agg(jsonb_build_object('branch', y.branch, 'code', y.code, 'name', y.name, 'phone', y.phone, 'state', null, 'reason', null, 'year', y.net1, 'month', y.net1, 'prev', 0,
      'gap', null, 'last', y.ago, 'bought', case when y.again is not null then jsonb_build_object('day', y.again, 'net', 0) end, 'first', y.f, 'net1', y.net1,
      'items', (select string_agg(q.name, '، ') from (select btrim(t.product_name) as name from public.sales_invoice_items_v21 t where t.customer_code = y.code and t.invoice_date >= (y.f::timestamp at time zone 'Africa/Cairo')
        and coalesce(btrim(t.product_name), '') <> '' group by 1 order by max(coalesce(t.line_total, t.unit_price)) desc nulls last limit 3) q),
      'calls', (select jsonb_agg(jsonb_build_object('at', z.created_at, 'reach', z.reach, 'outcome', z.outcome, 'note', z.note, 'next_on', z.next_on) order by z.created_at desc)
        from (select * from public.cs_lead_followups_v1 f where f.code = y.code and f.created_at > now() - interval '30 days' order by f.created_at desc limit 5) z)) order by y.net1 desc)
    from (select r.*, k.today - r.f as ago from fresh r, k where (r.again is null and r.f between k.today - 25 and k.today - 7)
        or exists (select 1 from calls where calls.code = r.code) order by r.net1 desc limit 40) y), '[]'::jsonb),
  'fresh_counts', (select jsonb_build_object('due', count(*) filter (where d.big), 'back', count(*) filter (where d.big and d.again <= d.f + 30),
      'small_due', count(*) filter (where not d.big), 'small_back', count(*) filter (where not d.big and d.last_day > d.f),
      'today', (select count(distinct f.code) from public.cs_lead_followups_v1 f, k where f.reach in ('answered', 'whatsapp') and f.created_at > now() - interval '2 days'
        and (f.created_at at time zone 'Africa/Cairo')::date = k.today and exists (select 1 from fresh where fresh.code = f.code))) from fresh_due d),
  'day_counts', (select jsonb_build_object(
      'won', (select count(*) from won where won.day = k.today),
      'opinions', (select count(*) from public.cs_customer_voice_v1 v where v.kind <> 'complaint' and (v.created_at at time zone 'Africa/Cairo')::date = k.today and v.created_at > now() - interval '2 days'),
      'replied', (select count(distinct f.code) from public.cs_lead_followups_v1 f where f.reach = 'answered' and (f.created_at at time zone 'Africa/Cairo')::date = k.today and f.created_at > now() - interval '2 days'
        and (exists (select 1 from base where base.code = f.code) or exists (select 1 from fresh where fresh.code = f.code))),
      'camera', (select count(*) from public.evaluation_invoice_reviews_v1 v join cam c on c.rid = v.sample_id where not coalesce(v.skipped, false) and (v.reviewed_at at time zone 'Africa/Cairo')::date = k.today)) from k),
  'chat_counts', (select jsonb_build_object('all', count(*), 'today', count(*) filter (where (o.reviewed_at at time zone 'Africa/Cairo')::date = k.today))
    from public.conversation_sales_reviews_official_v1 o, k where o.reviewer_id::text = k.lead and o.reviewed_at >= k.cs_at),
  'camera', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'origin', c.origin, 'doctor', st.name, 'branch', c.branch, 'at', c.invoice_at, 'net', c.net, 'items', c.items, 'deadline', c.deadline) order by c.deadline)
    from cam c left join public.staff st on st.id = c.staff_id, k where c.rid is null and c.deadline >= k.today), '[]'::jsonb),
  'camera_counts', (select jsonb_build_object('program', count(*) filter (where reviewed and origin <> 'manual'), 'picked', count(*) filter (where reviewed and origin = 'manual')) from cam)
)
$function$;
revoke all on function internal.cs_lead_preview_v1(date, date) from public, anon, authenticated;

create or replace function public.dawaa_cs_lead_save_v1(p_action text, p_id text, p_data jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  a public.staff_accounts := internal.cs_lead_actor_v1();
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  d jsonb := coalesce(p_data, '{}'::jsonb);
  v_text text := nullif(btrim(left(coalesce(d->>'text', ''), 1000)), '');
  v_code text := nullif(btrim(translate(coalesce(d->>'code', ''), '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
  v_ref text := p_id;
  v_label text;
  ch jsonb := '[]'::jsonb;
  b jsonb;
  m jsonb;
  r jsonb;
  p record;
  x record;
  v_new uuid;
  v_member text;
  v_key text;
  v_score numeric;
  v_n int;
begin
  -- ضغطتين ورا بعض مايتسجلوش مرتين
  perform pg_advisory_xact_lock(hashtext('cs_lead_save'));

  if p_action in ('complaint_link', 'opinion', 'vip_call', 'request_link') then
    select z.* into p from public.cs_customer_profile_v1 z
    where z.code = v_code and (p_action <> 'vip_call' or z.branch = d->>'branch')
    order by (z.branch = coalesce((select v.branch from public.cs_customer_voice_v1 v where v.id::text = p_id),
      (select g.branch from public.customer_request_group_log_v1 g where g.fingerprint = p_id), d->>'branch')) desc nulls last,
      z.spend_365 desc nulls last limit 1;
    if not found then raise exception 'الكود ده مش موجود عندنا'; end if;
  end if;

  if p_action = 'complaint_link' then
    b := internal.cs_lead_row_v1('cs_customer_voice_v1', p_id);
    update public.cs_customer_voice_v1 set customer_code = v_code, customer_name = p.name
    where id = p_id::uuid and status = 'open' and nullif(btrim(coalesce(customer_code, '')), '') is null;
    if not found then raise exception 'الشكوى اتقفلت أو مربوطة بعميل'; end if;
    ch := ch || internal.cs_lead_change_v1('cs_customer_voice_v1', p_id, b);
    v_label := 'اتربطت بـ ' || coalesce(p.name, v_code);

  elsif p_action = 'request_link' then
    b := internal.cs_lead_row_v1('customer_request_group_log_v1', p_id);
    update public.customer_request_group_log_v1 set customer_code = v_code, customer_name = coalesce(nullif(btrim(p.name, ' .'), ''), customer_name)
    where fingerprint = p_id and nullif(btrim(coalesce(customer_code, '')), '') is null;
    if not found then raise exception 'الطلب مربوط بعميل خلاص'; end if;
    ch := ch || internal.cs_lead_change_v1('customer_request_group_log_v1', p_id, b);
    v_label := 'الطلب اتربط بـ ' || coalesce(nullif(btrim(p.name, ' .'), ''), v_code);

  elsif p_action = 'doctor_talk' then
    if not exists (select 1 from public.staff st where st.id::text = p_id) then raise exception 'الدكتور مش موجود'; end if;
    v_label := 'اتسجل إنك كلمتي الدكتور';

  elsif p_action in ('complaint_reply', 'complaint_try') then
    if v_text is null then raise exception 'اكتبي الرد الأول'; end if;
    if not exists (select 1 from public.cs_customer_voice_v1 v where v.id::text = p_id and v.kind = 'complaint' and v.status = 'open') then
      raise exception 'الشكوى مش موجودة أو اتقفلت';
    end if;
    v_label := case p_action when 'complaint_reply' then 'اتسجل الرد' else 'اتسجلت، ولسه مفتوحة' end;

  elsif p_action = 'complaint_close' then
    b := internal.cs_lead_row_v1('cs_customer_voice_v1', p_id);
    perform public.dawaa_cs_voice_close_v1(p_id::uuid, v_text);
    ch := ch || internal.cs_lead_change_v1('cs_customer_voice_v1', p_id, b);
    v_label := 'الشكوى اتقفلت';

  elsif p_action = 'opinion' then
    v_new := public.dawaa_cs_voice_add_v1(p.branch, v_code, d->>'kind', v_text);
    v_ref := v_new::text;
    ch := ch || internal.cs_lead_change_v1('cs_customer_voice_v1', v_ref, null);
    v_label := case when d->>'kind' = 'complaint' then 'اتسجلت ونزلت في الشكاوى' else 'الرأي اتسجل' end;

  elsif p_action = 'request_answer' then
    b := internal.cs_lead_row_v1('customer_request_group_log_v1', p_id);
    if b is null then raise exception 'الطلب مش موجود'; end if;
    if b->>'status' in ('notified', 'delivered', 'cancelled') then raise exception 'الطلب ده اتردّ عليه قبل كده'; end if;
    if coalesce(d->>'answer', '') not in ('توفّر واتبلّغ', 'مش متوفر واتبلّغ', 'رشّحت بديل', 'الطلب اتلغى') then raise exception 'اختاري الرد'; end if;
    if d->>'answer' in ('رشّحت بديل', 'الطلب اتلغى') and nullif(btrim(coalesce(d->>'note', '')), '') is null then
      raise exception 'اكتبي السبب أو البديل';
    end if;
    m := public.dawaa_cs_group_requests_update_v1(jsonb_build_array(jsonb_build_object('fingerprint', p_id,
      'status', case when d->>'answer' = 'الطلب اتلغى' then 'cancelled' else 'notified' end,
      'note', concat_ws(': ', d->>'answer', nullif(btrim(left(d->>'note', 500)), '')))));
    if coalesce((m->>'saved')::int, 0) <> 1 then raise exception 'الطلب ماتسجلش، جرّبي تاني'; end if;
    ch := ch || internal.cs_lead_change_v1('customer_request_group_log_v1', p_id, b);
    v_label := 'اتسجل الرد';

  elsif p_action = 'request_remind' then
    select g.*, coalesce(nullif(btrim(g.customer_phone), ''), c.phone) as call_phone, coalesce(g.customer_name, c.name) as call_name into x
    from public.customer_request_group_log_v1 g
    left join public.cs_customer_profile_v1 c on c.branch = g.branch and c.code = g.customer_code
    where g.fingerprint = p_id and g.status not in ('notified', 'delivered', 'cancelled');
    if not found then raise exception 'الطلب مش موجود أو اتردّ عليه'; end if;
    v_key := case when nullif(btrim(coalesce(x.customer_code, '')), '') is not null then 'c:' || btrim(x.customer_code)
                  when x.call_phone is not null then 'p:' || right(regexp_replace(x.call_phone, '\D', '', 'g'), 10) end;
    if v_key is null then raise exception 'الطلب من غير كود ولا رقم'; end if;
    v_member := public.dawaa_cs_branch_member_v1(x.branch, v_today + 1);
    if v_member is null then raise exception 'مفيش حد من الفريق متاح بكرة'; end if;
    select to_jsonb(q) into b from public.customer_service_daily_queue_items q
    where q.queue_date = v_today + 1 and q.branch = x.branch and q.customer_key = v_key;
    insert into public.customer_service_daily_queue_items as t
      (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
       assigned_staff_id, next_followup_date, created_by, created_by_name, metadata)
    values (v_today + 1, x.branch, v_key, x.customer_code, coalesce(x.call_name, x.customer_code, x.call_phone), x.call_phone, 'request', '1',
      'تذكير: طلب ' || left(coalesce(nullif(x.details, ''), x.body, ''), 250), 'not_started', v_member, v_today + 1, a.id::text, a.name,
      jsonb_build_object('group_followup', p_id, 'request_day', x.request_day, 'lead_reminder', true))
    on conflict (queue_date, branch, customer_key) do update
      set reason = excluded.reason || E'\n—\n' || coalesce(t.reason, ''), priority = '1', metadata = jsonb_build_object('group_followup', p_id) || coalesce(t.metadata, '{}'::jsonb) || jsonb_build_object('lead_reminder', true)
    returning t.id into v_new;
    ch := ch || internal.cs_lead_change_v1('customer_service_daily_queue_items', v_new::text, b);
    v_label := 'الفريق هيلاقي التذكير في شيت بكرة';

  elsif p_action = 'vip_call' then
    if d->>'outcome' in ('want_item', 'problem') and v_text is null then raise exception 'اكتبي عايز إيه أو المشكلة إيه'; end if;
    v_new := public.dawaa_cs_lead_followup_add_v2(p.branch, v_code, d->>'reach',
      case when d->>'reach' <> 'answered' then null when d->>'outcome' = 'want_item' then 'other' when d->>'outcome' = 'problem' then 'complaint_open' else d->>'outcome' end,
      v_text, case when d->>'reach' <> 'no_answer' and (d->>'days') is not null then v_today + (d->>'days')::int end, null);
    v_ref := v_code;
    ch := ch || internal.cs_lead_change_v1('cs_lead_followups_v1', v_new::text, null);
    if d->>'reach' = 'answered' and d->>'outcome' = 'problem' then
      v_new := public.dawaa_cs_voice_add_v1(p.branch, v_code, 'complaint', v_text);
      ch := ch || internal.cs_lead_change_v1('cs_customer_voice_v1', v_new::text, null);
    elsif d->>'reach' = 'answered' and d->>'outcome' = 'want_item' then
      m := public.dawaa_cs_group_request_create_v1(p.branch, v_code, p.phone, p.name, jsonb_build_array(jsonb_build_object('name', left(v_text, 200))), null, null);
      ch := ch || internal.cs_lead_change_v1('customer_request_group_log_v1', m->>'fingerprint', null);
    end if;
    v_label := 'اتسجلت مكالمة ' || coalesce(p.name, v_code);

  elsif p_action = 'group_route' then
    select * into x from public.cs_group_followups g where g.fingerprint = p_id for update;
    if not found or x.lead_action is not null then raise exception 'الرسالة دي اتوجّهت خلاص'; end if;
    b := to_jsonb(x);
    v_member := case when d->>'route' = 'team' then public.dawaa_cs_branch_member_v1(x.branch, v_today) end;
    if d->>'route' = 'team' and v_member is null then raise exception 'مفيش حد من الفريق متاح النهارده'; end if;
    -- المهمة ممكن تدخل على مهمة موجودة لنفس العميل، فبنحفظ شكلها قبلها
    select coalesce(jsonb_object_agg(q.id::text, to_jsonb(q)), '{}'::jsonb) into m from public.customer_service_daily_queue_items q
    where q.branch = x.branch and q.queue_date >= v_today
      and q.customer_key in ('c:' || coalesce(v_code, x.customer_code), 'p:' || right(x.customer_phone, 10));
    r := public.dawaa_cs_lead_route_v1(p_id, d->>'route', v_member, v_code, case when d->>'route' = 'skip' then coalesce(v_text, 'مش محتاجة متابعة') else v_text end);
    ch := ch || internal.cs_lead_change_v1('cs_group_followups', p_id, b);
    if r->>'task_id' is not null then
      ch := ch || internal.cs_lead_change_v1('customer_service_daily_queue_items', r->>'task_id', m->(r->>'task_id'));
    end if;
    v_label := case d->>'route' when 'team' then 'الرسالة راحت للفريق' when 'self' then 'هتتابعيها إنتي' else 'الرسالة مش محتاجة متابعة' end;

  elsif p_action = 'quality' then
    v_n := case d->>'result' when 'تمام' then 5 when 'محتاجة تتحسن' then 3 when 'غلط' then 1 end;
    if v_n is null then raise exception 'اختاري النتيجة'; end if;
    if v_n < 5 and v_text is null then raise exception 'اكتبي إيه اللي ناقص'; end if;
    b := internal.cs_lead_row_v1('cs_quality_reviews_v1', p_id);
    if b->>'status' is distinct from 'pending' then raise exception 'المراجعة دي اتعملت خلاص'; end if;
    perform public.dawaa_cs_quality_save_v1(p_id::uuid, 'done', null, null, v_n, v_n, case when v_n < 5 then v_text end, case when v_n = 5 then v_text end);
    ch := ch || internal.cs_lead_change_v1('cs_quality_reviews_v1', p_id, b);
    v_label := 'اتحفظ';

  elsif p_action = 'team_remind' then
    v_member := public.dawaa_cs_branch_member_v1(p_id, v_today);
    if v_member is null then raise exception 'مفيش حد من الفريق متاح في الفرع ده'; end if;
    perform public.create_staff_notification(coalesce(s.staff_id::uuid, s.id), 'customer_followup', 'شيت المتابعات مستني',
      'ارفعوا شيت ' || p_id || ' بعد ما يتملى، عشان الشغل يتحسب.', 'cs_team_sheet', p_id || ':' || v_today, '/customer-service-tasks', 'high',
      '{}'::jsonb, 'cs_team_sheet:' || p_id || ':' || v_today, a.staff_id::uuid, p_id)
    from public.staff_accounts s where s.id::text = v_member;
    v_label := 'التذكير وصل للفريق';

  elsif p_action = 'chat' then
    select w.* into x from public.whatsapp_review_sources w where w.id = p_id::uuid and w.deleted_at is null and w.staff_id is not null;
    if not found then raise exception 'المحادثة مش موجودة'; end if;
    if x.staff_id::text = a.staff_id::text then raise exception 'دي محادثتك، الإدارة هي اللي بتراجعها'; end if;
    if x.conversation_started_at < ((date_trunc('month', v_today - 25) + interval '25 days') at time zone 'Africa/Cairo') then
      raise exception 'المحادثة دي من شهر اتقفل';
    end if;
    if exists (select 1 from public.conversation_sales_reviews_official_v1 o where o.whatsapp_review_source_id = x.id) then
      raise exception 'المحادثة دي اتقيّمت خلاص';
    end if;
    if length(coalesce(v_text, '')) < 12 then raise exception 'اكتبي الملاحظة الأول'; end if;
    -- البنود بالترتيب: الطلب، الجرعة، البدائل، الأسلوب، الإنهاء. ٢ ممتاز، ١ كويس، ٠ ضعيف، null ماينطبقش
    if jsonb_typeof(d->'rates') <> 'array' or jsonb_array_length(d->'rates') <> 5
       or exists (select 1 from jsonb_array_elements(d->'rates') e where e not in ('0'::jsonb, '1'::jsonb, '2'::jsonb, 'null'::jsonb)) then
      raise exception 'قيّمي الخمس بنود';
    end if;
    select count(*), round(avg(e::text::numeric) * 50) into v_n, v_score from jsonb_array_elements(d->'rates') e where e <> 'null'::jsonb;
    if v_n < 3 then raise exception 'قيّمي ٣ بنود على الأقل'; end if;
    if d->'rates'->1 = '0'::jsonb then v_score := least(v_score, 50); end if;
    insert into public.conversation_sales_reviews
      (staff_id, staff_name, doctor_id, doctor_name, branch, customer_id, customer_name, customer_code, customer_phone, evaluation_kind,
       total_score, final_score, point_impact, doctor_points_impact, impact_status, level, conversation_date, conversation_type,
       reviewed_at, month_cycle, whatsapp_review_source_id, reviewer_notes, raw_scores, review_items)
    select x.staff_id, s.name, x.staff_id, s.name, x.branch, x.customer_id::text, x.customer_name, x.customer_code, x.customer_phone, 'lead_short',
      v_score, v_score, 0, 0, 'approved', case when v_score >= 90 then 'ممتازة' when v_score >= 75 then 'جيدة' when v_score >= 60 then 'مقبولة' else 'ضعيفة' end,
      x.conversation_started_at, 'واتساب', now(),
      to_char(date_trunc('month', (x.conversation_started_at at time zone 'Africa/Cairo') - interval '25 days') + interval '1 month', 'YYYY-MM'),
      x.id, case when coalesce((d->>'share')::boolean, true) or d->'rates' @> '0'::jsonb then v_text end,
      jsonb_build_object('form', 'lead_short', 'rates', d->'rates'),
      (select jsonb_agg(jsonb_build_object('key', i.k, 'label', i.l, 'applies', e.v <> 'null'::jsonb, 'maxPoints', 20, 'notes', '',
          'pointsEarned', case when e.v = 'null'::jsonb then 0 else e.v::text::int * 10 end,
          'selectedOption', case e.v::text when '2' then 'ممتاز' when '1' then 'كويس' when '0' then 'ضعيف' else 'ماينطبقش' end) order by e.n)
        from jsonb_array_elements(d->'rates') with ordinality e(v, n)
        join (values (1, 'understanding', 'فهم الطلب'), (2, 'dosage_explanation', 'الاستشارة والجرعة'), (3, 'unavailable_items', 'البدائل والاقتراح'),
          (4, 'tone', 'الأسلوب'), (5, 'sales_closing', 'إنهاء الطلب')) i(n, k, l) on i.n = e.n)
    from public.staff s where s.id = x.staff_id
    returning id into v_new;
    if v_new is null then raise exception 'الدكتور مش متعرّف'; end if;
    ch := ch || internal.cs_lead_change_v1('conversation_sales_reviews', v_new::text, null);
    v_label := 'التقييم اتحفظ (' || v_score || '٪)';

  elsif p_action = 'chat_skip' then
    if v_text is null then raise exception 'اكتبي السبب'; end if;
    if not exists (select 1 from public.whatsapp_review_sources w where w.id::text = p_id) then raise exception 'المحادثة مش موجودة'; end if;
    v_label := 'اتبدلت';

  elsif p_action = 'camera' then
    b := internal.cs_lead_row_v1('evaluation_invoice_reviews_v1', p_id);
    if b is not null then raise exception 'البيعة دي اتراجعت خلاص'; end if;
    perform public.save_evaluation_invoice_review_v1(p_id::uuid, d->'criteria', v_text, false);
    ch := ch || internal.cs_lead_change_v1('evaluation_invoice_reviews_v1', p_id, null);
    v_label := 'المراجعة اتحفظت';

  elsif p_action = 'camera_swap' then
    if v_text is null then raise exception 'اكتبي سبب التبديل الأول'; end if;
    b := internal.cs_lead_row_v1('evaluation_review_samples_v1', p_id);
    v_new := public.exclude_evaluation_review_sample_v1(p_id::uuid, true, v_text);
    if v_new is null then raise exception 'مفيش بيعة تانية لنفس الدكتور على الكاميرا دلوقتي'; end if;
    ch := ch || internal.cs_lead_change_v1('evaluation_review_samples_v1', v_new::text, null) || internal.cs_lead_change_v1('evaluation_review_samples_v1', p_id, b);
    v_label := 'جت بيعة تانية لنفس الدكتور';

  elsif p_action = 'camera_pick' then
    v_new := public.add_evaluation_review_sample_v1('invoice', p_id);
    ch := ch || internal.cs_lead_change_v1('evaluation_review_samples_v1', v_new::text, null);
    v_label := 'اتضافت، راجعيها';

  else
    raise exception 'unknown_action';
  end if;

  insert into public.cs_lead_saves_v1 (by_id, action, ref, data, label, changes) values (a.id, p_action, v_ref, d, v_label, ch);
  return jsonb_build_object('label', v_label);
end $function$;
revoke all on function public.dawaa_cs_lead_save_v1(text, text, jsonb) from public;
grant execute on function public.dawaa_cs_lead_save_v1(text, text, jsonb) to anon, authenticated;

create index if not exists cs_customer_profile_first_day_v1 on public.cs_customer_profile_v1 (first_day);

-- طلب فيه رقم موبايل بس والعميل اتعرف منه: كوده بيتكتب لوحده، عشان الشرا بعده يقفل الطلب.
create or replace function internal.cs_request_code_from_customer_v1()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
begin
  if nullif(btrim(coalesce(new.customer_code, '')), '') is null and new.customer_id is not null then
    select nullif(btrim(coalesce(c.effective_customer_code, c.customer_code, '')), '') into new.customer_code
    from public.customers c where c.id = new.customer_id;
  end if;
  return new;
end $function$;
revoke all on function internal.cs_request_code_from_customer_v1() from public, anon, authenticated;
drop trigger if exists cs_request_code_from_customer on public.customer_request_group_log_v1;
create trigger cs_request_code_from_customer before insert or update of customer_id on public.customer_request_group_log_v1
  for each row execute function internal.cs_request_code_from_customer_v1();
update public.customer_request_group_log_v1 set customer_id = customer_id
where customer_id is not null and nullif(btrim(coalesce(customer_code, '')), '') is null and request_day >= date '2026-11-26';
