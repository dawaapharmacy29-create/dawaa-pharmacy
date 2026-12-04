-- Owner 2026-12-04: are customer requests actually fulfilled? Requests now come only from the WhatsApp groups, and
-- almost none of them get a status. So:
--   1) every night (and before each daily build) a request is matched against the customer's sales: the first
--      purchase in the same branch within 7 days of the request is kept on it (bought_at);
--   2) a request still open after 3 days with no purchase becomes a call for the team («الصنف وصله؟ لقاه بره؟ لسه
--      محتاجه؟»); the branch's most important customers (tier A) go to the lead within her daily share;
--   3) the call's answer is written back on the request (and moves its status), so the owner sees every week how many
--      requests were met and how many customers were lost over a missing item.

alter table public.customer_request_group_log_v1
  add column if not exists bought_at date,
  add column if not exists bought_net numeric,
  add column if not exists followup_outcome text,
  add column if not exists followup_reason text,
  add column if not exists followup_note text,
  add column if not exists followup_by text,
  add column if not exists followup_at timestamptz;

create or replace function public.dawaa_cs_group_requests_reconcile_v1()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $$
declare
  v_n integer := 0;
  v_m integer := 0;
begin
  -- 1) The first purchase after the request (same branch, within 7 days).
  update public.customer_request_group_log_v1 g
     set bought_at = x.day, bought_net = x.net
  from (
    select g2.fingerprint, (v.invoice_date at time zone 'Africa/Cairo')::date as day,
           round(coalesce(v.net_amount, v.total_amount, 0), 2) as net,
           row_number() over (partition by g2.fingerprint order by v.invoice_date) as rn
    from public.customer_request_group_log_v1 g2
    join public.dawaa_sales_invoices_dashboard_v1 v
      on v.branch = g2.branch and btrim(v.customer_code) = btrim(g2.customer_code)
     and v.invoice_date > g2.sent_at and v.invoice_date < g2.sent_at + interval '7 days'
    where g2.bought_at is null and nullif(btrim(g2.customer_code), '') is not null
      and g2.sent_at >= now() - interval '30 days'
  ) x
  where x.rn = 1 and g.fingerprint = x.fingerprint;
  get diagnostics v_n = row_count;

  -- 2) The team's answer on the follow-up call goes back on the request. The status moves only while nobody has
  --    moved it past «بنوفره».
  update public.customer_request_group_log_v1 g
     set followup_outcome = coalesce(q.outcome, q.result),
         followup_reason = q.reason_code,
         followup_note = nullif(btrim(coalesce(q.result_note, '')), ''),
         followup_by = q.by_name,
         followup_at = q.updated_at,
         status = case when g.status in ('new', 'sourcing') then
                    case coalesce(q.outcome, q.result)
                      when 'satisfied' then 'delivered'
                      when 'done_ok' then 'delivered'
                      when 'ordered' then 'notified'
                      when 'branch_notified' then 'notified'
                      when 'will_buy' then 'notified'
                      when 'not_needed' then 'cancelled'
                      when 'wants_item' then 'sourcing'
                      else g.status
                    end
                  else g.status end,
         status_by_name = case when g.status in ('new', 'sourcing')
                                and coalesce(q.outcome, q.result) in ('satisfied', 'done_ok', 'ordered', 'branch_notified',
                                                                      'will_buy', 'not_needed', 'wants_item')
                               then 'خدمة العملاء: ' || coalesce(q.by_name, '') else g.status_by_name end,
         status_at = case when g.status in ('new', 'sourcing')
                           and coalesce(q.outcome, q.result) in ('satisfied', 'done_ok', 'ordered', 'branch_notified',
                                                                 'will_buy', 'not_needed', 'wants_item')
                          then now() else g.status_at end
  from (
    select distinct on (x.metadata->>'group_followup') x.metadata->>'group_followup' as fp, x.outcome, x.result,
           x.reason_code, x.result_note, x.updated_at, sa.name as by_name
    from public.customer_service_daily_queue_items x
    left join public.staff_accounts sa on sa.id::text = x.assigned_staff_id
    where x.metadata ? 'group_followup' and x.result is not null
    order by x.metadata->>'group_followup', x.updated_at desc
  ) q
  where g.fingerprint = q.fp and g.followup_at is distinct from q.updated_at;
  get diagnostics v_m = row_count;
  return v_n + v_m;
end;
$$;
revoke all on function public.dawaa_cs_group_requests_reconcile_v1() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-cs-group-requests-reconcile-v1';
select cron.schedule('dawaa-cs-group-requests-reconcile-v1', '50 0 * * *',
  $cron$select public.dawaa_cs_group_requests_reconcile_v1();$cron$);

-- The daily build: a follow-up call for each open group request with no purchase 3–10 days later (step 4b), before
-- the lead's share so her tier A requesters count in it.
do $do$
declare
  v_def text;
  v_new text;
  -- The lead's own share (5a) is the first «if v_lead … then insert»; the live text may carry no comments.
  v_anchor text := E'  if v_lead is not null and v_lead_cap > 0 then\n    insert into';
  v_pos integer;
begin
  v_def := pg_get_functiondef('public.dawaa_cs_daily_tasks_build_v1'::regproc);
  if position('group_followup' in v_def) > 0 then
    raise notice 'build already has the group follow-ups';
    return;
  end if;
  v_pos := position(v_anchor in v_def);
  if v_pos = 0 then raise exception 'build anchor not found'; end if;
  v_new := overlay(v_def placing $step$  -- 4b. Group requests: asked in the WhatsApp group 3–10 days ago, still open, and no purchase since. One call each,
  --     at most a quarter of each branch's capacity; the branch's tier A customers go to the lead within her share.
  perform public.dawaa_cs_group_requests_reconcile_v1();
  insert into public.customer_service_daily_queue_items
    (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
     created_by, created_by_name, metadata)
  select v_day, g.branch,
         case when g.code is not null then 'c:' || g.code else 'p:' || right(g.phone, 10) end,
         g.code, coalesce(nullif(g.customer_name, ''), cust.name, g.code, g.phone),
         coalesce(g.phone, nullif(regexp_replace(coalesce(cust.phone, ''), '\D', '', 'g'), ''), p.phone),
         'request', '4',
         case when p.tier = 'A' then 'عميل مهم — ' else '' end ||
         'طلب في الجروب يوم ' || to_char(g.request_day, 'DD/MM') || ' ومااشتراش بعده: الصنف وصله؟ لقاه بره؟ لسه محتاجه؟ — ' ||
         left(coalesce(
           (select string_agg(coalesce(i->>'name', '') || coalesce(' × ' || nullif(i->>'qty', ''), ''), '، ')
            from jsonb_array_elements(case when jsonb_typeof(g.items) = 'array' then g.items else '[]'::jsonb end) i
            where nullif(btrim(i->>'name'), '') is not null),
           g.details, 'الطلب'), 200),
         'not_started', a.id::text, coalesce(a.name, a.username),
         jsonb_build_object('group_followup', g.fingerprint, 'request_day', g.request_day, 'tier', p.tier,
                            'stage', p.stage)
  from (
    select g.*, nullif(btrim(g.customer_code), '') as code,
           nullif(right(regexp_replace(coalesce(g.customer_phone, ''), '\D', '', 'g'), 11), '') as phone,
           row_number() over (partition by g.branch order by g.sent_at desc) as rn
    from public.customer_request_group_log_v1 g
    where g.branch in ('فرع شكري', 'فرع الشامي')
      and g.status in ('new', 'sourcing') and g.bought_at is null
      and g.request_day between v_day - 10 and v_day - 3
      and (nullif(btrim(g.customer_code), '') is not null or nullif(g.customer_phone, '') is not null)
      and not exists (select 1 from public.customer_service_daily_queue_items x
                      where x.metadata->>'group_followup' = g.fingerprint)
  ) g
  left join lateral public.dawaa_cs_customer_by_code_v1(g.code, g.branch) cust on g.code is not null
  left join public.cs_customer_profile_v1 p on p.branch = g.branch and p.code = g.code
  join cs_cap c on c.branch = g.branch
  where g.rn <= greatest(3, ceil(c.cap * 0.25))
    and coalesce(p.no_answer_streak, 0) < 3
  on conflict (queue_date, branch, customer_key) do nothing;

  if v_lead is not null and v_lead_cap > 0 then
    update public.customer_service_daily_queue_items q
       set assigned_staff_id = v_lead, metadata = q.metadata || jsonb_build_object('lead', true)
    from (
      select x.id, row_number() over (order by x.created_at, x.id) as rn
      from public.customer_service_daily_queue_items x
      where x.queue_date = v_day and x.metadata ? 'group_followup' and x.metadata->>'tier' = 'A'
        and x.assigned_staff_id is null and x.result is null
    ) t
    where q.id = t.id
      and t.rn <= greatest(0, v_lead_cap - (select count(*) from public.customer_service_daily_queue_items
                                            where queue_date = v_day and assigned_staff_id = v_lead));
  end if;

$step$ || v_anchor from v_pos for length(v_anchor));
  execute v_new;
end $do$;

-- The list shows the purchase and the follow-up answer on each request.
do $do$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.dawaa_cs_group_requests_list_v1'::regproc);
  if position('bought_at' in v_def) > 0 then return; end if;
  v_new := replace(v_def, $a$'notify_task', g.notify_task_id is not null)$a$,
    $a$'notify_task', g.notify_task_id is not null, 'bought_at', g.bought_at, 'bought_net', g.bought_net,
               'followup_outcome', g.followup_outcome, 'followup_reason', g.followup_reason,
               'followup_note', g.followup_note, 'followup_by', g.followup_by, 'followup_at', g.followup_at)$a$);
  if v_new = v_def then raise exception 'list anchor not found'; end if;
  execute v_new;
end $do$;

-- What happened to the requests of a period, per branch: met (bought within 3 / 7 days), the follow-up calls and
-- their answers, and what is still open.
create or replace function public.dawaa_cs_group_requests_outcome_v1(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'auth', 'pg_catalog'
as $$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_to date := coalesce(p_to, (now() at time zone 'Africa/Cairo')::date);
  v_from date := coalesce(p_from, v_to - 30);
begin
  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'branches', (
      select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.branch), '[]'::jsonb)
      from (
        select g.branch,
               count(*) as total,
               count(*) filter (where g.bought_at <= g.request_day + 3) as bought_3d,
               count(*) filter (where g.bought_at is not null) as bought_7d,
               count(*) filter (where g.followup_outcome is not null) as followed,
               count(*) filter (where g.followup_outcome in ('satisfied', 'done_ok')) as got_it,
               count(*) filter (where g.followup_outcome in ('ordered', 'branch_notified', 'will_buy')) as will_buy,
               count(*) filter (where g.followup_outcome = 'not_needed') as not_needed,
               count(*) filter (where g.followup_outcome in ('no_answer', 'wrong_number')) as no_answer,
               count(*) filter (where g.followup_reason = 'item_missing') as item_missing,
               count(*) filter (where g.followup_reason = 'other_pharmacy') as other_pharmacy,
               count(*) filter (where g.status = 'delivered') as delivered,
               count(*) filter (where g.status = 'cancelled') as cancelled,
               count(*) filter (where g.status in ('new', 'sourcing', 'available') and g.bought_at is null
                                  and g.followup_outcome is null) as open_unknown
        from public.customer_request_group_log_v1 g
        where g.request_day between v_from and v_to
        group by g.branch
      ) t
    )
  );
end;
$$;
revoke all on function public.dawaa_cs_group_requests_outcome_v1(date, date) from public;
grant execute on function public.dawaa_cs_group_requests_outcome_v1(date, date) to anon, authenticated;

select public.dawaa_cs_group_requests_reconcile_v1();
