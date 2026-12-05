-- توجيه متابعات الجروب (صاحب الصيدلية 2026-12-05): مسئولة خدمة العملاء كل صبح بتراجع متابعات جروب الدكاترة وتقرر كل
-- واحدة تروح لمين في الفريق، أو تاخدها هي، أو مش محتاجة (بسبب)، وبتكتب توجيهها. أغلب رسايل الجروب بتيجي من غير كود
-- ولا رقم عميل، فمابتبقاش مهمة لوحدها: هنا بتشوف فواتير الدكتور اللي قبل الرسالة وتختار العميل أو تكتب كوده.
-- وكمان بتشوف طلبات العملاء: إيه اللي اتنفذ وإيه اللي لسه وليه.

alter table public.cs_group_followups
  add column if not exists lead_action text check (lead_action in ('team', 'self', 'skip')),
  add column if not exists lead_staff_account_id text,
  add column if not exists lead_note text check (lead_note is null or length(lead_note) <= 600),
  add column if not exists lead_by text,
  add column if not exists lead_by_name text,
  add column if not exists lead_at timestamptz;
create index if not exists cs_group_followups_request_day_idx on public.cs_group_followups (request_day);

-- The lead's morning inbox: the group follow-ups of the last p_days, what became of each, and the open requests.
create or replace function public.dawaa_cs_lead_inbox_v1(p_days integer default 3)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_from date := v_today - least(greatest(coalesce(p_days, 3), 0), 14);
  s public.customer_service_daily_task_settings;
begin
  select * into s from public.customer_service_daily_task_settings where id = 1;
  return jsonb_build_object(
    'today', v_today,
    'from', v_from,
    'me', a.id::text,
    -- Who she can route to: the team (not on leave, account still open) and herself.
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'branch', m.branch, 'lead', m.lead)
                       order by m.lead, m.name)
      from (
        select x->>'staff_account_id' as id, coalesce(sa.name, x->>'name') as name,
               public.dawaa_cs_member_branch_v1(x, v_today) as branch, false as lead
        from jsonb_array_elements(coalesce(s.members, '[]'::jsonb)) x
        join public.staff_accounts sa on sa.id::text = x->>'staff_account_id'
        where not coalesce((x->>'on_leave')::boolean, false)
          -- Someone who left (account closed, like نور 30/11) stays in the members list but is not offered.
          and coalesce(public.dawaa_jsonb_has_true_any(public.get_user_permissions(sa.id),
                array['customer_service_daily_tasks', 'customer_service_daily_tasks_manage']), false)
        union all
        select sa.id::text, sa.name, null, true
        from public.staff_accounts sa where sa.id::text = s.lead_staff_account_id
      ) m
    ), '[]'::jsonb),
    'followups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fingerprint', g.fingerprint, 'branch', g.branch, 'sent_at', g.sent_at, 'day', g.request_day,
        'doctor', coalesce(st.name, g.sender), 'kind', g.kind, 'brief', g.brief, 'body', left(g.body, 600),
        'urgent', coalesce(g.urgent, false), 'due_date', g.due_date, 'items', g.items, 'patient', g.patient,
        'customer_code', g.customer_code, 'customer_phone', g.customer_phone, 'customer_name', g.customer_name,
        'task_id', g.task_id, 'task_date', q.queue_date, 'assigned_id', q.assigned_staff_id, 'assigned_name', qa.name,
        'completed_at', q.completed_at, 'reach', q.reach, 'outcome', q.outcome, 'result_note', q.result_note,
        'lead_action', g.lead_action, 'lead_staff_account_id', g.lead_staff_account_id, 'lead_note', g.lead_note,
        'lead_by_name', g.lead_by_name, 'lead_at', g.lead_at,
        -- No customer on the message: the same doctor's invoices in the hour before it, nearest first. They are
        -- leads to check against the doctor's words, not a match (a doctor sells every few minutes).
        'invoices', case when g.customer_code is null and g.customer_phone is null and g.staff_id is not null then (
          select coalesce(jsonb_agg(jsonb_build_object('code', v.customer_code, 'name', v.customer_name,
                   'phone', v.customer_phone, 'at', v.invoice_datetime, 'net', v.net, 'invoice', v.invoice_number)
                   order by v.gap), '[]'::jsonb)
          from (
            select distinct on (btrim(si.customer_code)) btrim(si.customer_code) as customer_code, si.customer_name,
                   si.customer_phone, si.invoice_datetime, si.invoice_number,
                   coalesce(si.net_amount, si.total_amount) as net,
                   abs(extract(epoch from g.sent_at - si.invoice_datetime)) as gap
            from public.sales_invoices si
            where si.branch = g.branch and si.staff_id = g.staff_id::text
              and si.invoice_date >= (g.request_day - 1)::timestamptz and si.invoice_date < (g.request_day + 2)::timestamptz
              and si.invoice_datetime between g.sent_at - interval '75 minutes' and g.sent_at + interval '5 minutes'
              and btrim(coalesce(si.customer_code, '')) not in ('', '0', '7', '10', '170')
            order by btrim(si.customer_code), abs(extract(epoch from g.sent_at - si.invoice_datetime))
          ) v
        ) end
      ) order by g.sent_at desc)
      from public.cs_group_followups g
      left join public.staff st on st.id = g.staff_id
      left join public.customer_service_daily_queue_items q on q.id = g.task_id
      left join public.staff_accounts qa on qa.id::text = q.assigned_staff_id
      where g.request_day >= v_from
    ), '[]'::jsonb),
    -- Customer requests of the last 30 days: done (bought or delivered), the call's answer, and the ones still open.
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('branch', r.branch, 'total', r.total, 'bought', r.bought, 'answered', r.answered,
               'closed', r.closed, 'waiting', r.waiting, 'stuck', r.stuck) order by r.branch)
      from (
        select g.branch, count(*) as total,
          count(*) filter (where g.bought_at is not null) as bought,
          count(*) filter (where g.followup_outcome is not null) as answered,
          count(*) filter (where g.status in ('delivered', 'cancelled')) as closed,
          count(*) filter (where g.bought_at is null and g.followup_outcome is null and g.status not in ('delivered', 'cancelled')
                             and g.request_day > v_today - 3) as waiting,
          count(*) filter (where g.bought_at is null and g.followup_outcome is null and g.status not in ('delivered', 'cancelled')
                             and g.request_day <= v_today - 3) as stuck
        from public.customer_request_group_log_v1 g
        where g.request_day >= v_today - 30
        group by g.branch
      ) r
    ), '[]'::jsonb),
    -- The open ones past 3 days with no purchase and no answer yet, oldest first: the «why not yet» list.
    'stuck', coalesce((
      select jsonb_agg(x order by x->>'day')
      from (
        select jsonb_build_object('fingerprint', g.fingerprint, 'branch', g.branch, 'day', g.request_day,
                 'doctor', coalesce(st.name, g.sender_name), 'customer_code', g.customer_code,
                 'customer_name', g.customer_name, 'details', left(coalesce(g.details, g.body), 300), 'status', g.status,
                 'status_note', g.status_note,
                 'task', (select jsonb_build_object('date', t.queue_date, 'assigned', ta.name, 'done', t.completed_at is not null)
                          from public.customer_service_daily_queue_items t
                          left join public.staff_accounts ta on ta.id::text = t.assigned_staff_id
                          where t.metadata->>'group_followup' = g.fingerprint and t.source = 'request'
                          order by t.queue_date desc limit 1)) as x
        from public.customer_request_group_log_v1 g
        left join public.staff st on st.id = g.staff_id
        where g.request_day >= v_today - 30 and g.request_day <= v_today - 3
          and g.bought_at is null and g.followup_outcome is null and g.status not in ('delivered', 'cancelled')
        order by g.request_day
        limit 60
      ) z
    ), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.dawaa_cs_lead_inbox_v1(integer) to anon, authenticated;

-- Routes one group follow-up: to a team member ('team'), to herself ('self'), or not needed ('skip', with why).
-- A follow-up with no task yet becomes one in today's sheet once it has a customer (the code she picked or typed).
create or replace function public.dawaa_cs_lead_route_v1(
  p_fingerprint text, p_action text, p_staff text, p_customer_code text, p_note text
) returns jsonb language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 600)), '');
  v_code text := nullif(btrim(translate(coalesce(p_customer_code, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789')), '');
  s public.customer_service_daily_task_settings;
  g public.cs_group_followups;
  q public.customer_service_daily_queue_items;
  v_staff text;
  v_cust record;
  v_key text;
  v_task uuid;
  v_doctor text;
  v_reason text;
begin
  if p_action not in ('team', 'self', 'skip') then raise exception 'invalid_action' using errcode = '22023'; end if;
  select * into g from public.cs_group_followups where fingerprint = p_fingerprint for update;
  if not found then raise exception 'المتابعة مش موجودة' using errcode = 'P0002'; end if;

  if p_action = 'skip' then
    if v_note is null then raise exception 'اكتبي ليه مش محتاجة متابعة' using errcode = '22023'; end if;
    -- A sheet has no «cancelled» task, and a task may carry other reasons merged into it: once it is in a sheet it
    -- can only be moved, not dropped.
    if g.task_id is not null and exists (select 1 from public.customer_service_daily_queue_items
                                         where id = g.task_id and completed_at is null) then
      raise exception 'المتابعة دي في شيت النهارده؛ حوّليها لحد بدل ما تشيليها' using errcode = '22023';
    end if;
    update public.cs_group_followups
       set lead_action = 'skip', lead_staff_account_id = null, lead_note = v_note,
           lead_by = a.id::text, lead_by_name = a.name, lead_at = now()
     where fingerprint = p_fingerprint;
    return jsonb_build_object('action', 'skip');
  end if;

  select * into s from public.customer_service_daily_task_settings where id = 1;
  v_staff := case when p_action = 'self' then a.id::text else p_staff end;
  if v_staff is distinct from s.lead_staff_account_id and v_staff is distinct from a.id::text
     and not exists (select 1 from jsonb_array_elements(coalesce(s.members, '[]'::jsonb)) m
                     where m->>'staff_account_id' = v_staff) then
    raise exception 'الموظف مش في فريق خدمة العملاء' using errcode = '22023';
  end if;
  if v_code is not null and v_code !~ '^\d{1,10}$' then
    raise exception 'كود العميل أرقام بس' using errcode = '22023';
  end if;
  if v_code is not null and v_code in ('0', '7', '10', '170') then
    raise exception 'ده كود عام مش كود عميل' using errcode = '22023';
  end if;

  v_reason := case when v_note is not null then E'\nتوجيه ' || a.name || ': ' || v_note else '' end;
  if g.task_id is not null then
    select * into q from public.customer_service_daily_queue_items where id = g.task_id;
  end if;

  if q.id is not null and q.completed_at is not null then
    raise exception 'المتابعة دي اتعملت خلاص' using errcode = '22023';
  elsif q.id is not null then
    -- Already in a sheet: move it, and its date to today when it was left behind.
    update public.customer_service_daily_queue_items
       set assigned_staff_id = v_staff,
           reason = reason || v_reason,
           priority = '1',
           metadata = metadata || jsonb_build_object('lead_note', v_note, 'routed_by', a.name),
           updated_at = now()
     where id = q.id;
    v_task := q.id;
  else
    v_code := coalesce(v_code, g.customer_code);
    if v_code is null and g.customer_phone is null then
      raise exception 'اختاري العميل أو اكتبي كوده الأول' using errcode = '22023';
    end if;
    select * into v_cust from public.dawaa_cs_customer_by_code_v1(v_code, g.branch);
    v_key := case when v_code is not null then 'c:' || v_code else 'p:' || right(g.customer_phone, 10) end;
    v_doctor := coalesce((select st.name from public.staff st where st.id = g.staff_id), g.sender);
    insert into public.customer_service_daily_queue_items as t
      (queue_date, branch, customer_key, customer_code, customer_name, customer_phone, source, priority, reason, status,
       assigned_staff_id, next_followup_date, created_by, created_by_name, metadata)
    values (greatest(v_today, coalesce(g.due_date, v_today)), g.branch, v_key, v_code,
            coalesce(g.customer_name, v_cust.name, v_code, g.customer_phone),
            coalesce(g.customer_phone, v_cust.phone),
            'doctor_case', '1',
            coalesce(g.brief, 'من جروب المتابعات: ' || left(regexp_replace(g.body, '\s+', ' ', 'g'), 300)) || v_reason,
            'not_started', v_staff, greatest(v_today, coalesce(g.due_date, v_today)), a.id::text, a.name,
            jsonb_build_object('doctor', v_doctor, 'group_followup', g.fingerprint, 'sent_at', g.sent_at,
                               'kind', g.kind, 'items', g.items, 'due_date', g.due_date, 'patient', g.patient,
                               'urgent', g.urgent, 'doctor_note', left(g.body, 600),
                               'lead_note', v_note, 'routed_by', a.name))
    on conflict (queue_date, branch, customer_key) do update
      set reason = t.reason || E'\n—\n' || excluded.reason,
          priority = '1',
          assigned_staff_id = case when t.completed_at is null then excluded.assigned_staff_id else t.assigned_staff_id end,
          metadata = t.metadata || jsonb_build_object('group_followup', g.fingerprint, 'doctor', v_doctor,
                                                      'lead_note', v_note, 'routed_by', a.name)
    returning id into v_task;
    update public.cs_group_followups
       set task_id = v_task, task_date = greatest(v_today, coalesce(g.due_date, v_today)),
           customer_code = coalesce(customer_code, v_code)
     where fingerprint = p_fingerprint;
  end if;

  update public.cs_group_followups
     set lead_action = p_action, lead_staff_account_id = v_staff, lead_note = v_note,
         lead_by = a.id::text, lead_by_name = a.name, lead_at = now()
   where fingerprint = p_fingerprint;
  return jsonb_build_object('action', p_action, 'task_id', v_task, 'staff', v_staff);
end;
$$;
grant execute on function public.dawaa_cs_lead_route_v1(text, text, text, text, text) to anon, authenticated;

-- Finding the customer of a message with no code: the doctors usually write the name («استاذ احمد فهيم»). Every word
-- has to match, Arabic letter variants (أ/ا، ة/ه، ى/ي) ignored; the branch's own customers first, with their last visit.
create or replace function public.dawaa_cs_lead_customer_search_v1(p_branch text, p_q text)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
declare
  v_q text := btrim(translate(coalesce(p_q, ''), 'أإآةى٠١٢٣٤٥٦٧٨٩', 'اااهي0123456789'));
  v_like text[];
  v_digits text;
begin
  perform public.dawaa_cs_tasks_actor_v1(true);
  v_q := regexp_replace(v_q, '^(استاذه|استاذة|استاذ|الاستاذ|مدام|ام|ابو|الحاج|الحاجه|د|دكتور|دكتوره)\s+', '');
  if length(v_q) < 3 then return '[]'::jsonb; end if;
  v_digits := regexp_replace(v_q, '\D', '', 'g');
  -- Every word has to be in the name: one ILIKE ALL per row (a subquery per row took ~1s on the customers table).
  select array_agg('%' || w || '%') into v_like from regexp_split_to_table(v_q, '\s+') w where w <> '';
  return coalesce((
    select jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'phone', x.phone, 'branch', x.branch,
             'last_visit', (select max(si.invoice_date)::date from public.sales_invoices si
                            where si.customer_code = x.code and si.branch = p_branch)) order by x.same desc, x.name)
    from (
     select * from (
      select distinct on (coalesce(c.effective_customer_code, c.customer_code, c.code))
             coalesce(c.effective_customer_code, c.customer_code, c.code) as code,
             nullif(btrim(coalesce(c.customer_name, c.name, '')), '') as name,
             nullif(regexp_replace(coalesce(nullif(c.normalized_phone, ''), nullif(c.whatsapp_phone, ''), nullif(c.phone, ''),
                    nullif(c.mobile, ''), c.customer_phone, ''), '\D', '', 'g'), '') as phone,
             coalesce(c.effective_branch, c.branch, c.branch_name) as branch,
             coalesce(c.effective_branch, c.branch, c.branch_name) is not distinct from p_branch as same
      from public.customers c
      where coalesce(c.effective_customer_code, c.customer_code, c.code) is not null
        and coalesce(c.effective_customer_code, c.customer_code, c.code) not in ('0', '7', '10', '170')
        and (
          (length(v_digits) >= 3 and length(v_digits) = length(regexp_replace(v_q, '\s', '', 'g'))
             and (coalesce(c.effective_customer_code, c.customer_code, c.code) = v_digits
                  or (length(v_digits) >= 7 and regexp_replace(coalesce(c.phone, c.mobile, c.customer_phone, ''), '\D', '', 'g') like '%' || v_digits)))
          or translate(coalesce(c.customer_name, c.name, ''), 'أإآةى', 'اااهي') ilike all (v_like)
        )
      order by coalesce(c.effective_customer_code, c.customer_code, c.code)
      limit 40
     ) y
     order by y.same desc, y.name
     limit 8
    ) x
  ), '[]'::jsonb);
end;
$$;
grant execute on function public.dawaa_cs_lead_customer_search_v1(text, text) to anon, authenticated;
