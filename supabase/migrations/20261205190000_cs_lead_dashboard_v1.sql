-- لوحة مسئولة خدمة العملاء (صاحب الصيدلية 2026-12-05، المرحلة ٣): في شاشة واحدة أداء كل واحدة في الفريق (الشيت، الرد،
-- اشترى بعدها، الجودة، متابعات الجروب اللي اتحولتلها، الحضانة)، والحضانة: اللي هي كلمتهم قصاد اللي الفريق كلمهم قصاد
-- الضابطة، وطلبات العملاء، وشغلها هي (التوجيه والمراجعة والتشيك ليست). كله محسوب من الجداول اللي موجودة، مفيش جدول جديد.

create or replace function public.dawaa_cs_lead_dashboard_v1(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_to date := least(coalesce(p_to, v_today), v_today);
  v_from date;
  v_lead text;
begin
  v_from := coalesce(p_from, case when extract(day from v_today) >= 26
    then make_date(extract(year from v_today)::int, extract(month from v_today)::int, 26)
    else (make_date(extract(year from v_today)::int, extract(month from v_today)::int, 26) - interval '1 month')::date end);
  if v_to < v_from or v_to - v_from > 62 then raise exception 'الفترة غير صحيحة' using errcode = '22023'; end if;
  select lead_staff_account_id into v_lead from public.customer_service_daily_task_settings where id = 1;

  return jsonb_build_object(
    'from', v_from, 'to', v_to, 'today', v_today, 'lead', v_lead,

    -- Each one who had tasks in the period (the lead too, and anyone who left).
    'people', coalesce((
      -- Someone who left (like نور 30/11) still shows with what she did, marked «active: false» (checked once per person).
      select jsonb_agg(row_to_json(t)::jsonb || jsonb_build_object('active', coalesce((
               select public.dawaa_jsonb_has_true_any(public.get_user_permissions(sa.id),
                        array['customer_service_daily_tasks', 'customer_service_daily_tasks_manage'])
               from public.staff_accounts sa where sa.id::text = t.staff_account_id), false))
             order by t.is_lead, t.tasks desc)
      from (
        select q.assigned_staff_id as staff_account_id, coalesce(max(sa.name), 'مش متوزع') as name,
               q.assigned_staff_id is not distinct from v_lead as is_lead,
               count(*) as tasks,
               count(*) filter (where q.result is not null) as done,
               count(*) filter (where q.reach = 'answered'
                                  or (q.reach is null and q.result in ('done_ok', 'will_buy', 'wants_item', 'branch_notified',
                                                                       'complaint', 'not_needed', 'registered'))) as reached,
               count(*) filter (where q.result = 'complaint') as complaints,
               count(*) filter (where q.result is not null and q.customer_code is not null and exists (
                 select 1 from public.sales_invoices v
                 where btrim(v.customer_code) = q.customer_code and v.branch = q.branch
                   and v.invoice_date >= ((q.queue_date + 1)::timestamp at time zone 'Africa/Cairo')
                   and v.invoice_date < ((q.queue_date + 8)::timestamp at time zone 'Africa/Cairo'))) as bought_after,
               count(*) filter (where q.source = 'doctor_case') as doctor_tasks,
               count(*) filter (where q.source = 'doctor_case' and q.result is not null) as doctor_done,
               count(*) filter (where q.source = 'incubation') as inc_tasks,
               count(*) filter (where q.source = 'incubation' and q.result is not null) as inc_done,
               count(*) filter (where q.source = 'incubation' and q.reach = 'answered') as inc_reached,
               count(distinct q.queue_date) filter (where q.result is not null) as days_worked,
               (select round(avg(r.score)) from public.cs_quality_reviews_v1 r
                 where r.staff_account_id = q.assigned_staff_id and r.status = 'done'
                   and r.sample_day between v_from and v_to) as quality,
               (select count(*) from public.cs_quality_reviews_v1 r
                 where r.staff_account_id = q.assigned_staff_id and r.status = 'done'
                   and r.sample_day between v_from and v_to) as quality_n,
               (select count(*) from public.cs_group_followups g
                 where g.lead_staff_account_id = q.assigned_staff_id and g.lead_action in ('team', 'self')
                   and (g.lead_at at time zone 'Africa/Cairo')::date between v_from and v_to) as routed,
               (select count(*) from public.cs_group_followups g
                 join public.customer_service_daily_queue_items t on t.id = g.task_id
                 where g.lead_staff_account_id = q.assigned_staff_id and g.lead_action in ('team', 'self')
                   and (g.lead_at at time zone 'Africa/Cairo')::date between v_from and v_to
                   and t.result is not null) as routed_done
        from public.customer_service_daily_queue_items q
        left join public.staff_accounts sa on sa.id::text = q.assigned_staff_id
        where q.queue_date between v_from and v_to and q.status <> 'archived' and q.assigned_staff_id is not null
        group by q.assigned_staff_id
      ) t
    ), '[]'::jsonb),

    -- The team's day by day (to see a day nobody uploaded, like Shami 1–3/12).
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'branch', d.branch, 'tasks', d.tasks, 'done', d.done)
                       order by d.day, d.branch)
      from (
        select q.queue_date as day, q.branch, count(*) as tasks, count(*) filter (where q.result is not null) as done
        from public.customer_service_daily_queue_items q
        where q.queue_date between v_from and v_to and q.status <> 'archived'
          and q.assigned_staff_id is distinct from v_lead
        group by 1, 2
      ) d
    ), '[]'::jsonb),

    -- The incubation, current cohorts: the incubated by who reached them (the lead / the team / nobody yet) against
    -- the control group. «returned» = bought at least once after entering.
    'incubation', coalesce((
      select jsonb_agg(jsonb_build_object('branch', x.branch, 'group', x.grp, 'members', x.members,
               'returned', x.returned, 'spend_90', x.spend_90) order by x.branch, x.grp)
      from (
        select m.branch,
               case when m.arm = 'control' then 'control'
                    when exists (select 1 from public.customer_service_daily_queue_items t
                                 where t.source = 'incubation' and t.metadata->>'incubation' = m.id::text
                                   and t.reach = 'answered' and t.assigned_staff_id is not distinct from v_lead) then 'lead'
                    when exists (select 1 from public.customer_service_daily_queue_items t
                                 where t.source = 'incubation' and t.metadata->>'incubation' = m.id::text
                                   and t.reach = 'answered') then 'team'
                    else 'not_reached' end as grp,
               count(*) as members,
               count(*) filter (where m.first_buy_after is not null) as returned,
               round(coalesce(sum(m.spend_90), 0)) as spend_90
        from public.cs_incubation_members_v1 m
        where m.status <> 'removed' and m.ends_on >= v_from
        group by 1, 2
      ) x
    ), '[]'::jsonb),
    'incubation_calls', coalesce((
      select jsonb_agg(jsonb_build_object('who', y.who, 'tasks', y.tasks, 'done', y.done, 'reached', y.reached))
      from (
        select case when t.assigned_staff_id is not distinct from v_lead then 'lead' else 'team' end as who,
               count(*) as tasks, count(*) filter (where t.result is not null) as done,
               count(*) filter (where t.reach = 'answered') as reached
        from public.customer_service_daily_queue_items t
        where t.source = 'incubation' and t.queue_date between v_from and v_to
        group by 1
      ) y
    ), '[]'::jsonb),

    -- Customer requests in the period.
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('branch', r.branch, 'total', r.total, 'bought', r.bought, 'answered', r.answered,
               'closed', r.closed, 'stuck', r.stuck) order by r.branch)
      from (
        select g.branch, count(*) as total,
          count(*) filter (where g.bought_at is not null) as bought,
          count(*) filter (where g.followup_outcome is not null) as answered,
          count(*) filter (where g.status in ('delivered', 'cancelled')) as closed,
          count(*) filter (where g.bought_at is null and g.followup_outcome is null and g.status not in ('delivered', 'cancelled')
                             and g.request_day <= v_today - 3) as stuck
        from public.customer_request_group_log_v1 g
        where g.request_day between v_from and v_to
        group by g.branch
      ) r
    ), '[]'::jsonb),

    -- Group follow-ups in the period: how many got a customer and an owner.
    'followups', (
      select jsonb_build_object(
        'total', count(*),
        'with_task', count(*) filter (where g.task_id is not null),
        'skipped', count(*) filter (where g.lead_action = 'skip'),
        'stranded', count(*) filter (where g.task_id is null and g.lead_action is distinct from 'skip'),
        'done', count(*) filter (where t.result is not null))
      from public.cs_group_followups g
      left join public.customer_service_daily_queue_items t on t.id = g.task_id
      where g.request_day between v_from and v_to
    ),

    -- Her own work: routing, the quality reviews, the checklist days.
    'lead_work', (
      select jsonb_build_object(
        'routed', (select count(*) from public.cs_group_followups g
                   where g.lead_by = v_lead and (g.lead_at at time zone 'Africa/Cairo')::date between v_from and v_to),
        'reviewed', (select count(*) from public.cs_quality_reviews_v1 r
                     where r.reviewed_by = v_lead and r.status <> 'pending' and r.sample_day between v_from and v_to),
        'samples', (select count(*) from public.cs_quality_reviews_v1 r where r.sample_day between v_from and v_to),
        'checklist_days', (select count(distinct c.day) from public.cs_lead_checklist_v1 c
                           where c.staff_account_id::text = v_lead and c.day between v_from and v_to),
        'work_days', (select count(*) from generate_series(v_from, v_to, interval '1 day') d
                      where extract(isodow from d) <> 5))
    )
  );
end;
$$;
grant execute on function public.dawaa_cs_lead_dashboard_v1(date, date) to anon, authenticated;
