-- Owner 2026-12-04, customer service phase 1: one file per customer and branch, computed every night, so the daily
-- list, the routing and (later) the incubation all read the same picture of the customer. The daily build reads this
-- table instead of scanning invoices, so the app stays fast.

create table if not exists public.cs_customer_profile_v1 (
  branch text not null,
  code text not null,
  name text,
  phone text,
  is_person boolean not null default true,
  first_day date not null,
  last_day date not null,
  since integer not null,               -- days since the last purchase
  visits_365 integer not null,          -- purchase days in the last 365 days
  spend_365 numeric not null,
  spend_30 numeric not null,
  avg_month_prev numeric not null,      -- average per month over days 31–180 before today
  med_gap numeric,                      -- usual days between purchases (null under 3 purchase days)
  expected_next date,                   -- last purchase + usual gap
  health integer,                       -- 0–100: this month against his usual month, and his timing
  stage text not null check (stage in ('new', 'active', 'due', 'at_risk', 'lapsed', 'lost', 'one_time')),
  tier text not null check (tier in ('A', 'B', 'C')),
  value_rank integer not null,          -- 1 = biggest customer of the branch over 365 days
  last_contact_day date,
  last_reach text,
  no_answer_streak integer not null default 0,
  contacts_30 integer not null default 0,
  computed_at timestamptz not null default now(),
  primary key (branch, code)
);
create index if not exists cs_customer_profile_v1_stage on public.cs_customer_profile_v1 (branch, stage, tier);
alter table public.cs_customer_profile_v1 enable row level security;
revoke all on public.cs_customer_profile_v1 from anon, authenticated;

-- Stage rules (kept simple so the team can explain them to the owner):
--   new       first purchase in the branch within 60 days
--   due       regular (3+ purchase days, usual gap 3–45 days) and today is inside his usual window (gap .. gap+5)
--   at_risk   regular who missed his window (gap+6 .. 60 days), or spent under half his usual month (usual ≥ 300 ج)
--   lapsed    no purchase for 60–120 days, after at least 2 purchase days and 500 ج — the incubation pool
--   lost      no purchase for over 120 days
--   one_time  bought once, more than 60 days ago
--   active    everything else (buying on his rhythm)
-- Tier: A = top 10% of the branch's people by spend over 365 days, B = next 20%, C = the rest.
create or replace function public.dawaa_cs_refresh_customer_profiles_v1()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_from timestamptz := ((now() at time zone 'Africa/Cairo')::date - 365)::timestamp at time zone 'Africa/Cairo';
  v_n integer;
begin
  create temporary table cs_pd on commit drop as
  select v.branch, btrim(v.customer_code) as code, (v.invoice_date at time zone 'Africa/Cairo')::date as day,
         sum(coalesce(v.net_amount, v.total_amount, 0)) as net
  from public.dawaa_sales_invoices_dashboard_v1 v
  where v.invoice_date >= v_from and v.invoice_date < v_today::timestamp at time zone 'Africa/Cairo'
    and v.branch in ('فرع شكري', 'فرع الشامي')
    and nullif(btrim(v.customer_code), '') is not null and btrim(v.customer_code) <> '7'
  group by 1, 2, 3;

  create temporary table cs_pl on commit drop as
  select distinct on (v.branch, btrim(v.customer_code)) v.branch, btrim(v.customer_code) as code,
         nullif(btrim(v.customer_name), '') as name,
         nullif(regexp_replace(coalesce(nullif(v.whatsapp_phone, ''), nullif(v.customer_phone, ''), v.phone, ''), '\D', '', 'g'), '') as phone,
         coalesce(v.customer_name, '') !~ '(صيدلي|مستشف|مصنع|شرك|دواء |عياد|مركز|معمل|مستوصف)'
           and coalesce(v.invoice_category, '') not like 'internal%'
           and coalesce(v.customer_type, '') <> 'internal_account' as is_person
  from public.dawaa_sales_invoices_dashboard_v1 v
  where v.invoice_date >= v_from and v.branch in ('فرع شكري', 'فرع الشامي')
    and nullif(btrim(v.customer_code), '') is not null and btrim(v.customer_code) <> '7'
  order by v.branch, btrim(v.customer_code), v.invoice_date desc;

  -- First purchase ever in the branch (older than the 365-day window counts too, so "new" is really new).
  create temporary table cs_pf on commit drop as
  select v.branch, btrim(v.customer_code) as code, min((v.invoice_date at time zone 'Africa/Cairo')::date) as first_day
  from public.dawaa_sales_invoices_dashboard_v1 v
  where v.branch in ('فرع شكري', 'فرع الشامي')
    and btrim(v.customer_code) in (select code from cs_pd)
  group by 1, 2;

  create temporary table cs_pa on commit drop as
  with g as (select *, day - lag(day) over (partition by branch, code order by day) as gap from cs_pd)
  select branch, code, count(*)::integer as visits, max(day) as last_day, v_today - max(day) as since,
         case when count(*) >= 3 then percentile_cont(0.5) within group (order by gap) end as med_gap,
         sum(net) as spend_365,
         coalesce(sum(net) filter (where day >= v_today - 30), 0) as spend_30,
         coalesce(sum(net) filter (where day >= v_today - 180 and day < v_today - 30), 0) / 5.0 as avg_month_prev
  from g group by 1, 2;

  -- The last contact of each customer by the team, and how many times in a row he did not answer.
  create temporary table cs_pc on commit drop as
  with r as (
    select q.branch, substr(q.customer_key, 3) as code, q.queue_date, q.reach,
           row_number() over (partition by q.branch, q.customer_key order by q.queue_date desc, q.updated_at desc) as rn
    from public.customer_service_daily_queue_items q
    where q.customer_key like 'c:%' and q.queue_date >= v_today - 120 and (q.result is not null or q.reach is not null)
  )
  select branch, code,
         max(queue_date) as last_contact_day,
         max(reach) filter (where rn = 1) as last_reach,
         count(*) filter (where queue_date >= v_today - 30)::integer as contacts_30,
         coalesce(min(rn) filter (where coalesce(reach, '') <> 'no_answer') - 1, count(*))::integer as no_answer_streak
  from r group by 1, 2;

  delete from public.cs_customer_profile_v1;
  insert into public.cs_customer_profile_v1 (
    branch, code, name, phone, is_person, first_day, last_day, since, visits_365, spend_365, spend_30, avg_month_prev,
    med_gap, expected_next, health, stage, tier, value_rank, last_contact_day, last_reach, no_answer_streak, contacts_30
  )
  select a.branch, a.code, l.name, l.phone, coalesce(l.is_person, true), coalesce(f.first_day, a.last_day), a.last_day,
         a.since, a.visits, round(a.spend_365, 2), round(a.spend_30, 2), round(a.avg_month_prev, 2),
         round(a.med_gap::numeric, 1), case when a.med_gap is not null then a.last_day + round(a.med_gap)::integer end,
         case when a.avg_month_prev > 0 or a.med_gap is not null then round(100 * (
           0.5 * coalesce(least(1, a.spend_30 / nullif(a.avg_month_prev, 0)), 0)
           + 0.5 * case when a.med_gap is null or a.med_gap = 0 then coalesce(least(1, a.spend_30 / nullif(a.avg_month_prev, 0)), 0)
                        else greatest(0, least(1, 1 - (a.since - a.med_gap) / (2 * a.med_gap))) end
         ))::integer end,
         case
           when coalesce(f.first_day, a.last_day) >= v_today - 60 then 'new'
           when a.since > 120 then 'lost'
           when a.since >= 60 and a.visits >= 2 and a.spend_365 >= 500 then 'lapsed'
           when a.since >= 60 then 'one_time'
           when a.visits >= 3 and a.med_gap between 3 and 45 and a.since between a.med_gap and a.med_gap + 5 then 'due'
           when a.visits >= 3 and a.med_gap between 3 and 45 and a.since > a.med_gap + 5 then 'at_risk'
           when a.avg_month_prev >= 300 and a.spend_30 < 0.5 * a.avg_month_prev then 'at_risk'
           else 'active'
         end,
         case when r.pct <= 0.10 then 'A' when r.pct <= 0.30 then 'B' else 'C' end,
         r.rnk,
         c.last_contact_day, c.last_reach, coalesce(c.no_answer_streak, 0), coalesce(c.contacts_30, 0)
  from cs_pa a
  left join cs_pl l on l.branch = a.branch and l.code = a.code
  left join cs_pf f on f.branch = a.branch and f.code = a.code
  left join cs_pc c on c.branch = a.branch and c.code = a.code
  join (
    select a2.branch, a2.code,
           rank() over (partition by a2.branch order by a2.spend_365 desc)::integer as rnk,
           percent_rank() over (partition by a2.branch order by a2.spend_365 desc) as pct
    from cs_pa a2
    left join cs_pl l2 on l2.branch = a2.branch and l2.code = a2.code
    where coalesce(l2.is_person, true)
  ) r on r.branch = a.branch and r.code = a.code;
  get diagnostics v_n = row_count;

  -- Most invoices carry no phone: fill it from the customer master (the branch's record first).
  update public.cs_customer_profile_v1 p
     set phone = m.phone
  from (
    select distinct on (b.branch, b.code) b.branch, b.code, b.phone
    from (
      select coalesce(c.effective_branch, c.branch, c.branch_name) as cbranch,
             btrim(coalesce(c.effective_customer_code, c.customer_code, c.code, '')) as code,
             nullif(regexp_replace(coalesce(nullif(c.normalized_phone, ''), nullif(c.whatsapp_phone, ''), nullif(c.phone, ''),
                    nullif(c.mobile, ''), nullif(c.customer_phone, ''), ''), '\D', '', 'g'), '') as phone
      from public.customers c
    ) m0
    cross join lateral (select br as branch, m0.code, m0.phone from unnest(array['فرع شكري', 'فرع الشامي']) br
                        where m0.cbranch is null or m0.cbranch = br) b
    where b.code <> '' and b.phone is not null
    order by b.branch, b.code, (m0.cbranch is null)
  ) m
  where p.phone is null and p.branch = m.branch and p.code = m.code;
  return v_n;
end;
$$;
revoke all on function public.dawaa_cs_refresh_customer_profiles_v1() from public, anon, authenticated;

-- Every night at 02:40 Cairo (00:40 UTC), before the morning build.
select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-cs-customer-profiles-v1';
select cron.schedule('dawaa-cs-customer-profiles-v1', '40 0 * * *', $cron$select public.dawaa_cs_refresh_customer_profiles_v1();$cron$);

select public.dawaa_cs_refresh_customer_profiles_v1();
