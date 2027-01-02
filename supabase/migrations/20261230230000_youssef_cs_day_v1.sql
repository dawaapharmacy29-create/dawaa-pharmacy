-- أعداد شغل مسئولة خدمة العملاء النهارده في قراءة واحدة خفيفة (صاحب الصيدلية 2026-12-30: الصفحة تبقى سريعة).
-- كانت بتتحسب من ٤ تقارير كاملة. القواعد هنا هي نفسها قواعد dawaa_cs_lead_customers_v1 وdawaa_cs_lead_due_v1
-- وdawaa_cs_lead_inbox_v1 وneedsDecision/isSoft في التطبيق. أعداد بس: مفيش أسماء ولا أكواد ولا مبالغ.

create or replace function public.youssef_cs_day_v1()
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_day date;
  v_states jsonb;
  v_groups jsonb;
begin
  perform public.dawaa_cs_tasks_actor_v1(true);

  select coalesce(jsonb_object_agg(z.state, z.n), '{}'::jsonb) into v_states
  from (
    select x.state, count(*) as n
    from (
      select distinct on (internal.cs_customer_display_branch_v2(s.branch, s.code), s.code) s.branch, s.code, s.state
      from public.cs_customer_state_v1 s
      where s.owner = 'lead'
      order by internal.cs_customer_display_branch_v2(s.branch, s.code), s.code, s.priority, s.since desc nulls last, s.branch
    ) x
    where not exists (
      select 1 from public.cs_lead_followups_v1 f
      where f.branch = any(internal.cs_customer_scope_v2(x.branch, x.code)) and f.code = x.code
        and f.created_at > now() - interval '7 days')
    group by x.state
  ) z;

  select jsonb_build_object(
      'need_customer', count(*) filter (where not g.soft),
      'urgent', count(*) filter (where not g.soft and g.urgent),
      'soft', count(*) filter (where g.soft))
    into v_groups
  from (
    select coalesce(f.kind, 'general') in ('health', 'general', 'congrats', 'service', 'trial') as soft,
      coalesce(f.urgent, false) as urgent
    from public.cs_group_followups f
    where f.request_day >= v_today - 3 and f.task_id is null and f.lead_action is distinct from 'skip'
  ) g;

  -- آخر يوم شغل، زي صفحة العينة.
  select max(q.queue_date) into v_day
  from public.customer_service_daily_queue_items q
  where q.queue_date < v_today and q.queue_date >= v_today - 7 and q.completed_at is not null;
  v_day := coalesce(v_day, v_today - 1);

  return jsonb_build_object(
    'day', v_today,
    'open_complaints', coalesce((v_states->>'complaint')::int, 0),
    'complaints_without_customer', (
      select count(*) from public.cs_customer_voice_v1 v
      where v.status = 'open' and v.kind = 'complaint' and nullif(btrim(coalesce(v.customer_code, '')), '') is null),
    'due_followups', (
      select count(*) from (
        select distinct on (internal.cs_customer_display_branch_v2(f.branch, f.code), f.code) f.next_on
        from public.cs_lead_followups_v1 f
        order by internal.cs_customer_display_branch_v2(f.branch, f.code), f.code, f.created_at desc, f.id desc
      ) d where d.next_on <= v_today),
    'waiting_customers', v_states - 'complaint',
    'my_calls_last_30_days', (
      select jsonb_build_object('called', count(*), 'answered', count(*) filter (where c.answered))
      from (
        select bool_or(f.reach = 'answered') as answered
        from public.cs_lead_followups_v1 f
        where f.created_at > now() - interval '30 days'
        group by internal.cs_customer_display_branch_v2(f.branch, f.code), f.code
      ) c),
    'group_messages_last_3_days', v_groups,
    'requests_last_30_days', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.branch)
      from (
        select g.branch, count(*) as total,
          count(*) filter (where g.request_day > v_today - 3 and g.bought_at is null and g.followup_outcome is null
            and g.status not in ('delivered', 'cancelled')) as waiting,
          count(*) filter (where g.request_day <= v_today - 3 and g.bought_at is null and g.followup_outcome is null
            and g.status not in ('delivered', 'cancelled')) as stuck_over_3_days
        from public.customer_request_group_log_v1 g
        where g.request_day >= v_today - 30
        group by g.branch
      ) r), '[]'::jsonb),
    -- null = عينة اليوم ده لسه ماتسحبتش، ومش معناها صفر. صفحة العينة هي اللي بتسحبها.
    'quality_pending', (
      select case when count(*) > 0 then count(*) filter (where r.status = 'pending') end
      from public.cs_quality_reviews_v1 r where r.sample_day = v_day));
end $$;

-- طلبات التطبيق بتشتغل كـ anon بتوكن الجلسة، والدالة نفسها بتفحص الصلاحية.
revoke all on function public.youssef_cs_day_v1() from public;
grant execute on function public.youssef_cs_day_v1() to anon, authenticated;
