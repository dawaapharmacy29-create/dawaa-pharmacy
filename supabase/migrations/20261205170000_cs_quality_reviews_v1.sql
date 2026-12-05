-- مراجعة جودة فريق خدمة العملاء (صاحب الصيدلية 2026-12-05): مسئولة خدمة العملاء بتراجع كل يوم عينة عشوائية من
-- متابعات الفريق بتاعة امبارح، ١٠ من كل فرع، زي عينة الكاميرا: هي ماتختارش. العينة بتتوزع على أنواع المتابعة
-- (فاتورة كبيرة، طلب دكتور، متوقف، مهم، جديد…) واللي ليه محادثة في العقل المدبر بييجي الأول عشان تقدر تحكم على
-- الرسالة. بتقيّم ٤ حاجات من ١ لـ ٥ وبتكتب كان ممكن يبقى أحسن إزاي، ومن ده بتطلع درجة جودة لكل واحدة في الفريق.

create table if not exists public.cs_quality_reviews_v1 (
  id uuid primary key default gen_random_uuid(),
  sample_day date not null,
  branch text not null,
  task_id uuid not null references public.customer_service_daily_queue_items(id) on delete cascade,
  staff_account_id text,
  source text,
  had_chat boolean not null default false,
  picked_rank integer not null,
  status text not null default 'pending' check (status in ('pending', 'done', 'skipped')),
  s_message smallint check (s_message between 1 and 5),
  s_reply smallint check (s_reply between 1 and 5),
  s_record smallint check (s_record between 1 and 5),
  s_chance smallint check (s_chance between 1 and 5),
  score numeric,
  better_note text,
  note text,
  reviewed_by text,
  reviewed_by_name text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (task_id)
);
create index if not exists cs_quality_reviews_v1_day on public.cs_quality_reviews_v1 (sample_day, branch);
create index if not exists cs_quality_reviews_v1_staff on public.cs_quality_reviews_v1 (staff_account_id, sample_day);
alter table public.cs_quality_reviews_v1 enable row level security;
revoke all on public.cs_quality_reviews_v1 from anon, authenticated;
comment on table public.cs_quality_reviews_v1 is
  'مراجعة جودة متابعات فريق خدمة العملاء: عينة يومية عشوائية (١٠ لكل فرع) بتقيّمها مسئولة خدمة العملاء من ١ لـ ٥ في الرسالة والرد والتسجيل والفرصة.';

-- Draws one day's sample once per branch (idempotent). Internal: called by the review list.
create or replace function public.dawaa_cs_quality_draw_v1(p_day date)
returns integer language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_lead text;
  v_n integer := 0;
  v_rows integer;
  v_b text;
begin
  -- Two screens opening at once must not draw twice: the second waits here, then finds the sample drawn.
  perform pg_advisory_xact_lock(hashtext('dawaa_cs_quality_draw_v1:' || p_day::text));
  select lead_staff_account_id into v_lead from public.customer_service_daily_task_settings where id = 1;
  foreach v_b in array array['فرع شكري', 'فرع الشامي'] loop
    if exists (select 1 from public.cs_quality_reviews_v1 where sample_day = p_day and branch = v_b) then
      continue;
    end if;
    with pool as (
      select q.id, q.assigned_staff_id, q.source,
        exists (
          select 1 from public.whatsapp_review_sources w
          where w.deleted_at is null
            and length(right(regexp_replace(coalesce(q.customer_phone, ''), '\D', '', 'g'), 10)) = 10
            and right(regexp_replace(coalesce(w.customer_phone, ''), '\D', '', 'g'), 10)
                = right(regexp_replace(coalesce(q.customer_phone, ''), '\D', '', 'g'), 10)
            and coalesce(w.conversation_ended_at, w.conversation_started_at, w.created_at)
                between p_day - 1 and p_day + 3
        ) as has_chat,
        random() as rnd
      from public.customer_service_daily_queue_items q
      where q.queue_date = p_day and q.branch = v_b
        and q.completed_at is not null
        and q.assigned_staff_id is not null
        and q.assigned_staff_id is distinct from v_lead
        and coalesce(q.status, '') not in ('cancelled', 'canceled')
    ), ranked as (
      -- One of each kind first (round robin over the kinds), the ones with a chat before the others.
      select p.*, row_number() over (partition by p.source order by p.has_chat desc, p.rnd) as rn_kind
      from pool p
    ), picked as (
      select r.*, row_number() over (order by r.rn_kind, r.has_chat desc, r.rnd) as pick
      from ranked r
    )
    insert into public.cs_quality_reviews_v1 (sample_day, branch, task_id, staff_account_id, source, had_chat, picked_rank)
    select p_day, v_b, k.id, k.assigned_staff_id, k.source, k.has_chat, k.pick
    from picked k where k.pick <= 10
    on conflict (task_id) do nothing;
    get diagnostics v_rows = row_count;
    v_n := v_n + v_rows;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.dawaa_cs_quality_draw_v1(date) from public, anon, authenticated;

-- The review screen: the day's sample (drawn on first open), each with what the team recorded, whether the customer
-- bought after, and the chat when it was exported; plus each team member's quality since p_from.
create or replace function public.dawaa_cs_quality_v1(p_day date default null, p_from date default null)
returns jsonb language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_day date;
  v_from date;
  v_lead text;
begin
  perform public.dawaa_cs_tasks_actor_v1(true);
  select lead_staff_account_id into v_lead from public.customer_service_daily_task_settings where id = 1;
  -- The last working day before today that has finished tasks (Friday off, late uploads…).
  v_day := coalesce(p_day, (
    select max(q.queue_date) from public.customer_service_daily_queue_items q
    where q.queue_date < v_today and q.queue_date >= v_today - 7 and q.completed_at is not null
  ), v_today - 1);
  if v_day > v_today or v_day < v_today - 90 then
    raise exception 'invalid_day' using errcode = '22023';
  end if;
  v_from := coalesce(p_from, case when extract(day from v_today) >= 26
    then make_date(extract(year from v_today)::int, extract(month from v_today)::int, 26)
    else (make_date(extract(year from v_today)::int, extract(month from v_today)::int, 26) - interval '1 month')::date end);
  if v_day < v_today then
    perform public.dawaa_cs_quality_draw_v1(v_day);
  end if;

  return jsonb_build_object(
    'day', v_day,
    'from', v_from,
    -- The morning check: did each one in the team finish and upload that day's sheet (the lead's own calls left out).
    'sheets', coalesce((
      select jsonb_agg(jsonb_build_object('branch', x.branch, 'staff_account_id', x.assigned_staff_id,
        'staff_name', x.staff_name, 'tasks', x.tasks, 'done', x.done) order by x.branch, x.staff_name)
      from (
        select q.branch, q.assigned_staff_id, max(sa.name) as staff_name, count(*) as tasks,
          count(*) filter (where q.completed_at is not null) as done
        from public.customer_service_daily_queue_items q
        left join public.staff_accounts sa on sa.id::text = q.assigned_staff_id
        where q.queue_date = v_day and q.assigned_staff_id is distinct from v_lead
          and coalesce(q.status, '') not in ('cancelled', 'canceled')
        group by q.branch, q.assigned_staff_id
      ) x
    ), '[]'::jsonb),
    'samples', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'branch', r.branch, 'source', r.source, 'picked_rank', r.picked_rank,
        'staff_account_id', r.staff_account_id, 'staff_name', sa.name,
        'status', r.status, 's_message', r.s_message, 's_reply', r.s_reply, 's_record', r.s_record,
        's_chance', r.s_chance, 'score', r.score, 'better_note', r.better_note, 'note', r.note,
        'reviewed_by_name', r.reviewed_by_name, 'reviewed_at', r.reviewed_at,
        'customer_name', q.customer_name, 'customer_code', q.customer_code, 'customer_phone', q.customer_phone,
        'task_reason', q.reason, 'reach', q.reach, 'outcome', q.outcome, 'reason_code', q.reason_code,
        'result_note', q.result_note, 'followup_choice', q.followup_choice,
        'next_followup_date', q.next_followup_date, 'completed_at', q.completed_at,
        'contact_channel', q.contact_channel,
        'bought', b.bought,
        'chat', ch.chat
      ) order by r.branch, r.picked_rank)
      from public.cs_quality_reviews_v1 r
      join public.customer_service_daily_queue_items q on q.id = r.task_id
      left join public.staff_accounts sa on sa.id::text = r.staff_account_id
      left join lateral (
        select jsonb_build_object('day', (v.invoice_date at time zone 'Africa/Cairo')::date,
          'net', coalesce(v.net_amount, v.total_amount)) as bought
        from public.sales_invoices v
        where v.branch = q.branch and nullif(q.customer_code, '') is not null and v.customer_code = q.customer_code
          and v.invoice_date >= ((r.sample_day + 1)::timestamp at time zone 'Africa/Cairo')
          and v.invoice_date < ((r.sample_day + 8)::timestamp at time zone 'Africa/Cairo')
          and coalesce(v.net_amount, v.total_amount, 0) > 0
          and coalesce(v.invoice_type, '') !~ 'مرتجع|ملغ'
          and coalesce(v.save_status, '') !~* 'cancel|void|ملغ'
        order by v.invoice_date limit 1
      ) b on true
      left join lateral (
        select jsonb_build_object('id', w.id, 'started_at', w.conversation_started_at,
          'message_count', w.message_count, 'staff_name', w.staff_name,
          'text', left(w.raw_text, 8000)) as chat
        from public.whatsapp_review_sources w
        where w.deleted_at is null
          and length(right(regexp_replace(coalesce(q.customer_phone, ''), '\D', '', 'g'), 10)) = 10
          and right(regexp_replace(coalesce(w.customer_phone, ''), '\D', '', 'g'), 10)
              = right(regexp_replace(coalesce(q.customer_phone, ''), '\D', '', 'g'), 10)
          and coalesce(w.conversation_ended_at, w.conversation_started_at, w.created_at)
              between r.sample_day - 1 and r.sample_day + 3
        order by abs(extract(epoch from coalesce(w.conversation_started_at, w.created_at)
          - (r.sample_day::timestamp at time zone 'Africa/Cairo')))
        limit 1
      ) ch on true
      where r.sample_day = v_day
    ), '[]'::jsonb),
    'team', coalesce((
      select jsonb_agg(jsonb_build_object(
        'staff_account_id', t.staff_account_id, 'staff_name', t.staff_name, 'reviewed', t.reviewed,
        'pending', t.pending, 'score', t.score, 's_message', t.s_message, 's_reply', t.s_reply,
        's_record', t.s_record, 's_chance', t.s_chance
      ) order by t.staff_name)
      from (
        select r.staff_account_id, max(sa.name) as staff_name,
          count(*) filter (where r.status = 'done') as reviewed,
          count(*) filter (where r.status = 'pending' and r.sample_day < v_today) as pending,
          round(avg(r.score) filter (where r.status = 'done'), 0) as score,
          round(avg(r.s_message) filter (where r.status = 'done'), 1) as s_message,
          round(avg(r.s_reply) filter (where r.status = 'done'), 1) as s_reply,
          round(avg(r.s_record) filter (where r.status = 'done'), 1) as s_record,
          round(avg(r.s_chance) filter (where r.status = 'done'), 1) as s_chance
        from public.cs_quality_reviews_v1 r
        left join public.staff_accounts sa on sa.id::text = r.staff_account_id
        where r.sample_day between v_from and v_today
        group by r.staff_account_id
      ) t
    ), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.dawaa_cs_quality_v1(date, date) to anon, authenticated;

-- Saves one review. Scores 1–5; message and reply may be left empty when there is no chat to judge.
-- status 'skipped' takes the sample out (wrong customer, test row…) without a score.
create or replace function public.dawaa_cs_quality_save_v1(
  p_id uuid, p_status text, p_message integer, p_reply integer, p_record integer, p_chance integer,
  p_better text, p_note text
) returns jsonb language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts;
  v_scores integer[];
  v_score numeric;
begin
  a := public.dawaa_cs_tasks_actor_v1(true);
  if p_status not in ('done', 'skipped', 'pending') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(array[p_message, p_reply, p_record, p_chance]) s where s is not null and (s < 1 or s > 5)) then
    raise exception 'الدرجة من ١ لـ ٥' using errcode = '22023';
  end if;
  if p_status = 'done' and (p_record is null or p_chance is null) then
    raise exception 'التسجيل والفرصة لازم يتقيّموا' using errcode = '22023';
  end if;
  v_scores := array_remove(array[p_message, p_reply, p_record, p_chance], null);
  v_score := case when p_status = 'done'
    then round((select avg(s) from unnest(v_scores) s) * 20, 0) end;
  update public.cs_quality_reviews_v1
     set status = p_status,
         s_message = case when p_status = 'done' then p_message end,
         s_reply = case when p_status = 'done' then p_reply end,
         s_record = case when p_status = 'done' then p_record end,
         s_chance = case when p_status = 'done' then p_chance end,
         score = v_score,
         better_note = nullif(btrim(left(coalesce(p_better, ''), 1000)), ''),
         note = nullif(btrim(left(coalesce(p_note, ''), 1000)), ''),
         reviewed_by = case when p_status = 'pending' then null else a.id::text end,
         reviewed_by_name = case when p_status = 'pending' then null else a.name end,
         reviewed_at = case when p_status = 'pending' then null else now() end
   where id = p_id;
  if not found then raise exception 'العينة مش موجودة' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', p_id, 'status', p_status, 'score', v_score);
end;
$$;
grant execute on function public.dawaa_cs_quality_save_v1(uuid, text, integer, integer, integer, integer, text, text) to anon, authenticated;
