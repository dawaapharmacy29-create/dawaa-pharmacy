-- تصحيح أرقام المعاينة: VIP بس في عدّ المكالمات، ورسايل الجروب اللي مش طلب عميل برّه النسبة،
-- وحساب الدكتور والصيدلية مايتقترحوش كعملاء. قراءة بس، ومفيش تغيير في أي جدول ولا صلاحية.
create or replace function internal.cs_lead_preview_v1(v_today date, v_from date)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $function$
with k as (
  select v_today as today, v_from as cs, (v_from::timestamp at time zone 'Africa/Cairo') as cs_at,
    (select lead_staff_account_id from public.customer_service_daily_task_settings where id = 1) as lead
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
  where g.request_day >= k.cs and g.kind not in ('health', 'general', 'congrats', 'service', 'trial')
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
  where q.queue_date >= k.cs and q.queue_date < k.today and q.assigned_staff_id is distinct from k.lead
    and coalesce(q.status, '') not in ('cancelled', 'canceled')
),
chats as (
  select w.* from (
    select w.id, w.staff_id, w.branch, w.customer_name, w.raw_text, w.conversation_started_at,
      row_number() over (partition by w.staff_id order by md5(w.id::text || k.today::text)) as rn,
      (select count(*) from public.conversation_sales_reviews_official_v1 o where o.staff_id = w.staff_id and o.reviewer_id::text = k.lead and o.reviewed_at >= k.cs_at) as had
    from public.whatsapp_review_sources w, k
    where w.conversation_started_at >= now() - interval '10 days' and w.staff_id is not null and w.branch is not null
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
      'reply', f.txt, 'reply_after', f.after) order by v.created_at)
    from public.cs_customer_voice_v1 v
    left join public.cs_customer_profile_v1 p on p.branch = v.branch and p.code = v.customer_code
    left join lateral (select coalesce(l.note, case l.reach when 'whatsapp' then 'اتبعت واتساب' else 'اتكلمنا' end) as txt, extract(epoch from l.created_at - v.created_at) / 3600 as after
      from public.cs_lead_followups_v1 l where l.code = v.customer_code and l.created_at >= v.created_at and l.reach in ('answered', 'whatsapp')
      order by l.created_at limit 1) f on true
    where v.kind = 'complaint' and v.status = 'open'), '[]'::jsonb),
  'closed', (select jsonb_build_object('all', count(*), 'fixed', count(*) filter (where v.closed_at - v.created_at < interval '72 hours'))
    from public.cs_customer_voice_v1 v, k where v.kind = 'complaint' and v.status = 'closed' and v.closed_at >= k.cs_at),
  'opinions', (select count(*) from public.cs_customer_voice_v1 v, k where v.kind <> 'complaint' and v.created_at >= k.cs_at),
  'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.fingerprint, 'branch', r.branch, 'code', r.customer_code,
      'name', coalesce(r.customer_name, p.name), 'phone', coalesce(nullif(btrim(r.customer_phone), ''), p.phone), 'items', left(coalesce(nullif(r.details, ''), r.body), 200),
      'doctor', coalesce(st.name, r.sender_name), 'age', r.age, 'team', public.dawaa_cs_task_result_label_v1(r.followup_outcome)) order by r.sent_at)
    from req r left join public.staff st on st.id = r.staff_id left join public.cs_customer_profile_v1 p on p.branch = r.branch and p.code = r.customer_code
    where coalesce(r.buy_ts, r.st_ts, r.fu_ts) is null), '[]'::jsonb),
  'loose_requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.fingerprint, 'branch', r.branch, 'body', left(r.body, 300)) order by r.sent_at)
    from req_all r where not exists (select 1 from req where req.fingerprint = r.fingerprint)), '[]'::jsonb),
  'request_counts', (select jsonb_build_object('asked', count(*), 'answered', count(*) filter (where least(r.buy_ts, r.st_ts, r.fu_ts) - r.sent_at < interval '72 hours'),
      'sold', (select count(*) from req where bought_at is not null)) from req r where coalesce(r.buy_ts, r.st_ts, r.fu_ts) is not null),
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
      'bought', (select count(*) from bought), 'today', (select count(distinct f.code) from public.cs_lead_followups_v1 f, k
        where f.reach in ('answered', 'whatsapp') and (f.created_at at time zone 'Africa/Cairo')::date = k.today and exists (select 1 from base where base.code = f.code)))
    from calls where exists (select 1 from base where base.code = calls.code)),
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
      'ok', count(*) filter (where lead_at is not null and lead_action <> 'skip' and lead_at - created_at < interval '24 hours'),
      'late', count(*) filter (where lead_at is null and age >= 24), 'open', count(*) filter (where lead_at is null)) from grp),
  'quality', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'day', r.sample_day, 'branch', r.branch, 'kind', q.reason,
      'recorded', concat_ws(' · ', public.dawaa_cs_task_result_label_v1(q.result), q.result_note), 'bought', x.net, 'after', x.day - r.sample_day) order by r.sample_day desc, r.branch, r.picked_rank)
    from (select z.* from public.cs_quality_reviews_v1 z, k where z.status = 'pending' and z.sample_day >= k.cs and z.sample_day < k.today order by z.sample_day desc, z.branch, z.picked_rank limit 10) r
    join public.customer_service_daily_queue_items q on q.id = r.task_id
    left join lateral (select (i.invoice_date at time zone 'Africa/Cairo')::date as day, coalesce(i.net_amount, i.total_amount) as net from public.sales_invoices i
      where i.customer_code = nullif(q.customer_code, '') and coalesce(i.net_amount, i.total_amount, 0) > 0
        and i.invoice_date >= ((r.sample_day + 1)::timestamp at time zone 'Africa/Cairo') and i.invoice_date < ((r.sample_day + 8)::timestamp at time zone 'Africa/Cairo')
      order by i.invoice_date limit 1) x on true), '[]'::jsonb),
  'team', coalesce((select jsonb_agg(jsonb_build_object('branch', t.branch, 'done', t.done, 'total', t.total, 'last_day', t.last_day, 'last_done', t.last_done) order by t.branch desc)
    from (select q.branch, count(*) as total, count(q.completed_at) as done, max(q.queue_date) as last_day,
      count(q.completed_at) filter (where q.queue_date = q.latest) as last_done
      from (select z.*, max(z.queue_date) over (partition by z.branch) as latest from queue z) q group by q.branch) t), '[]'::jsonb),
  'chats', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'doctor', st.name, 'branch', c.branch, 'customer', c.customer_name, 'text', left(c.raw_text, 7000)) order by c.had, c.rn, c.id)
    from chats c join public.staff st on st.id = c.staff_id), '[]'::jsonb),
  'chat_counts', (select jsonb_build_object('all', count(*), 'today', count(*) filter (where (o.reviewed_at at time zone 'Africa/Cairo')::date = k.today))
    from public.conversation_sales_reviews_official_v1 o, k where o.reviewer_id::text = k.lead and o.reviewed_at >= k.cs_at),
  'camera', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'origin', c.origin, 'doctor', st.name, 'branch', c.branch, 'at', c.invoice_at, 'net', c.net, 'items', c.items, 'deadline', c.deadline) order by c.deadline)
    from cam c left join public.staff st on st.id = c.staff_id, k where c.rid is null and c.deadline >= k.today), '[]'::jsonb),
  'camera_counts', (select jsonb_build_object('program', count(*) filter (where reviewed and origin <> 'manual'), 'picked', count(*) filter (where reviewed and origin = 'manual')) from cam)
)
$function$;
revoke all on function internal.cs_lead_preview_v1(date, date) from public, anon, authenticated;
