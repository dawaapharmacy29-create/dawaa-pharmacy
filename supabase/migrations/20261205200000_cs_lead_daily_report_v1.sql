-- تقرير خدمة العملاء اليومي وملاحظات صاحب الصيدلية (صاحب الصيدلية 2026-12-05، المرحلة ٤).
-- انستينكت بيقرا من القاعدة: فالتقرير بيتحفظ صف لكل يوم في cs_lead_daily_reports_v1 ومعاه report_text عربي جاهز،
-- وبيتحدث كل ساعة. وصاحب الصيدلية بيكتب ملاحظاته لمسئولة خدمة العملاء من التطبيق (cs_owner_notes_v1)، وهي بترد
-- وتعلّم «شفتها» أو «اتعملت»، والمفتوح منها بيظهر في التقرير.

-- ١) حسبة اللوحة من غير شرط الحساب، عشان الجدولة تقدر تستعملها. اللوحة نفسها بتتأكد من الصلاحية وتناديها.
create or replace function public.dawaa_cs_lead_dashboard_core_v1(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
declare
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
revoke all on function public.dawaa_cs_lead_dashboard_core_v1(date, date) from public, anon, authenticated;

create or replace function public.dawaa_cs_lead_dashboard_v1(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
begin
  perform public.dawaa_cs_tasks_actor_v1(true);
  return public.dawaa_cs_lead_dashboard_core_v1(p_from, p_to);
end;
$$;
grant execute on function public.dawaa_cs_lead_dashboard_v1(date, date) to anon, authenticated;

-- ٢) ملاحظات صاحب الصيدلية.
create table if not exists public.cs_owner_notes_v1 (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_id uuid not null references public.staff_accounts(id),
  author_name text,
  about_day date,
  note text not null check (length(btrim(note)) between 2 and 1500),
  status text not null default 'open' check (status in ('open', 'seen', 'done')),
  reply text check (reply is null or length(reply) <= 1500),
  replied_by_name text,
  seen_at timestamptz,
  done_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists cs_owner_notes_v1_open on public.cs_owner_notes_v1 (status, created_at desc);
alter table public.cs_owner_notes_v1 enable row level security;
revoke all on public.cs_owner_notes_v1 from anon, authenticated;
comment on table public.cs_owner_notes_v1 is
  'ملاحظات صاحب الصيدلية لمسئولة خدمة العملاء: الملاحظة، وحالتها (open مفتوحة / seen شافتها / done اتعملت)، وردها.';

create or replace function public.dawaa_cs_is_top_manager_v1(a public.staff_accounts)
returns boolean language sql immutable
as $$ select lower(btrim(coalesce(a.role, ''))) in ('general_manager', 'executive_manager', 'admin') $$;

create or replace function public.dawaa_cs_owner_notes_v1()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  return jsonb_build_object(
    'can_write', public.dawaa_cs_is_top_manager_v1(a),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'created_at', n.created_at, 'author_name', n.author_name,
               'about_day', n.about_day, 'note', n.note, 'status', n.status, 'reply', n.reply,
               'replied_by_name', n.replied_by_name, 'seen_at', n.seen_at, 'done_at', n.done_at)
             order by (n.status = 'done'), n.created_at desc)
      from public.cs_owner_notes_v1 n
      where n.status <> 'done' or n.created_at > now() - interval '30 days'
    ), '[]'::jsonb));
end;
$$;
grant execute on function public.dawaa_cs_owner_notes_v1() to anon, authenticated;

create or replace function public.dawaa_cs_owner_note_add_v1(p_note text, p_about_day date default null)
returns uuid language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_id uuid;
begin
  if not public.dawaa_cs_is_top_manager_v1(a) then
    raise exception 'الملاحظات بيكتبها صاحب الصيدلية بس' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_note, ''))) < 2 then raise exception 'اكتب الملاحظة' using errcode = '22023'; end if;
  insert into public.cs_owner_notes_v1 (author_id, author_name, about_day, note)
  values (a.id, a.name, p_about_day, btrim(p_note))
  returning id into v_id;
  return v_id;
end;
$$;
grant execute on function public.dawaa_cs_owner_note_add_v1(text, date) to anon, authenticated;

-- She marks it seen / done and replies. The owner can close or reopen it too.
create or replace function public.dawaa_cs_owner_note_update_v1(p_id uuid, p_status text, p_reply text default null)
returns void language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  if p_status not in ('open', 'seen', 'done') then raise exception 'حالة غير معروفة' using errcode = '22023'; end if;
  if p_status = 'open' and not public.dawaa_cs_is_top_manager_v1(a) then
    raise exception 'إعادة فتح الملاحظة لصاحب الصيدلية بس' using errcode = '42501';
  end if;
  update public.cs_owner_notes_v1 n set
    status = p_status,
    seen_at = case when p_status in ('seen', 'done') then coalesce(n.seen_at, now()) else n.seen_at end,
    done_at = case when p_status = 'done' then coalesce(n.done_at, now()) when p_status = 'open' then null else n.done_at end,
    reply = case when nullif(btrim(coalesce(p_reply, '')), '') is null then n.reply else btrim(p_reply) end,
    replied_by_name = case when nullif(btrim(coalesce(p_reply, '')), '') is null then n.replied_by_name else a.name end,
    updated_at = now()
  where n.id = p_id;
  if not found then raise exception 'الملاحظة مش موجودة' using errcode = 'P0002'; end if;
end;
$$;
grant execute on function public.dawaa_cs_owner_note_update_v1(uuid, text, text) to anon, authenticated;

-- ٣) التقرير اليومي.
create table if not exists public.cs_lead_daily_reports_v1 (
  day date primary key,
  cycle_from date not null,
  team_tasks integer not null default 0,
  team_done integer not null default 0,
  open_owner_notes integer not null default 0,
  day_data jsonb not null default '{}'::jsonb,
  cycle_data jsonb not null default '{}'::jsonb,
  report_text text not null default '',
  updated_at timestamptz not null default now()
);
comment on table public.cs_lead_daily_reports_v1 is
  'تقرير خدمة العملاء اليومي (صيدليات دواء): صف لكل يوم. شغل الفريق (هاجر وهبه) وشغل مسئولة خدمة العملاء (د علياء): المهام اللي اتخلصت، الردود، الفروع اللي ماخلصتش، متابعات الجروب، الطلبات الواقفة، الجودة، الحضانة، وملاحظات صاحب الصيدلية المفتوحة. report_text هو التقرير مكتوب جاهز للقراية. بيتحدث كل ساعة (النهارده وامبارح).';
comment on column public.cs_lead_daily_reports_v1.report_text is
  'التقرير كنص عربي جاهز: اليوم لكل واحدة، والفروع، والجروبات والطلبات، وشغل المسئولة، والدورة من يوم ٢٦، والملاحظات المفتوحة.';
comment on column public.cs_lead_daily_reports_v1.day_data is 'أرقام اليوم نفسه (نفس شكل لوحة الفريق ليوم واحد).';
comment on column public.cs_lead_daily_reports_v1.cycle_data is 'أرقام الدورة من يوم ٢٦ لحد اليوم ده (نفس شكل لوحة الفريق).';

alter table public.cs_lead_daily_reports_v1 enable row level security;
drop policy if exists cs_lead_daily_reports_v1_read on public.cs_lead_daily_reports_v1;
create policy cs_lead_daily_reports_v1_read on public.cs_lead_daily_reports_v1
  for select to anon, authenticated
  using (exists (
    select 1 from public.staff_accounts sa
    where sa.id = public.dawaa_current_staff_account_id_strict()
      and sa.active is true and sa.can_login is true
      and public.dawaa_cs_is_top_manager_v1(sa)));
revoke all on public.cs_lead_daily_reports_v1 from anon, authenticated;
grant select on public.cs_lead_daily_reports_v1 to anon, authenticated;

create or replace function public.dawaa_cs_lead_report_text_v1(p_day date, d jsonb, c jsonb)
returns text language plpgsql stable
set search_path = public, pg_catalog
as $$
declare
  t text;
  x jsonb;
  v_pct text;
  v_dead text;
  v_checks text;
  v_lead text := d->>'lead';
begin
  t := 'تقرير خدمة العملاء — ' || to_char(p_day, 'DD/MM/YYYY') || E'\n';

  t := t || E'\nشغل اليوم:\n';
  if jsonb_array_length(coalesce(d->'people', '[]')) = 0 then t := t || E'- مفيش مهام اتوزعت.\n'; end if;
  for x in select * from jsonb_array_elements(coalesce(d->'people', '[]')) loop
    v_pct := case when (x->>'tasks')::int > 0
      then round(100.0 * (x->>'done')::int / (x->>'tasks')::int)::text || '٪' else '—' end;
    t := t || '- ' || (x->>'name') || case when (x->>'is_lead')::boolean then ' (المسئولة)' else '' end
       || case when not coalesce((x->>'active')::boolean, true) then ' (سابت الشغل)' else '' end
       || ': خلّصت ' || (x->>'done') || ' من ' || (x->>'tasks') || ' (' || v_pct || ')، ردوا ' || (x->>'reached')
       || case when (x->>'complaints')::int > 0 then '، شكاوى ' || (x->>'complaints') else '' end
       || case when (x->>'doctor_tasks')::int > 0 then '، حالات دكاترة ' || (x->>'doctor_done') || ' من ' || (x->>'doctor_tasks') else '' end
       || E'\n';
  end loop;

  select string_agg(e->>'branch' || ' (' || (e->>'tasks') || ' مهمة)', '، ') into v_dead
  from jsonb_array_elements(coalesce(d->'days', '[]')) e
  where (e->>'tasks')::int > 0 and (e->>'done')::int = 0;
  if v_dead is not null then t := t || '⚠️ فرع محدش خلّص فيه ولا مهمة: ' || v_dead || E'\n'; end if;

  t := t || E'\nمتابعات جروب الدكاترة اليوم: ' || coalesce(d->'followups'->>'total', '0') || ' رسالة، بقت مهمة '
     || coalesce(d->'followups'->>'with_task', '0') || '، اتعملت ' || coalesce(d->'followups'->>'done', '0')
     || '، من غير عميل ولا قرار ' || coalesce(d->'followups'->>'stranded', '0') || E'.\n';
  t := t || 'طلبات العملاء من أول الدورة: ';
  t := t || coalesce((select string_agg(r->>'branch' || ' ' || (r->>'total') || ' طلب، اشتروا ' || (r->>'bought')
                                         || '، واقفة +٣ أيام من غير سبب ' || (r->>'stuck'), ' | ')
                      from jsonb_array_elements(coalesce(c->'requests', '[]')) r), 'مفيش') || E'\n';

  select count(*)::text || ' بند: ' || string_agg(case k.item_key
           when 'team_sheets' then 'الفريق نزّل الشيت' when 'yesterday_sheets' then 'شيت آخر يوم اترفع'
           when 'leave_cover' then 'مهام الإجازة اتوزعت' when 'late_followups' then 'المتابعات المتأخرة'
           when 'groups' then 'توجيه الجروبات' when 'customer_requests' then 'طلبات العملاء'
           when 'my_calls' then 'مكالماتها' when 'camera_reviews' then 'الكاميرا'
           when 'quality_sample' then 'عينة الجودة' when 'chat_sample' then 'المحادثات'
           when 'complaints' then 'الشكاوى' when 'sheets_closed' then 'الشيت اترفع آخر اليوم'
           when 'manager_cases' then 'حالات محتاجة قرار' when 'day_summary' then 'ملخص اليوم'
           else k.item_key end, '، ' order by k.done_at) into v_checks
  from public.cs_lead_checklist_v1 k where k.day = p_day and k.staff_account_id::text = v_lead;
  t := t || E'\nشغل مسئولة خدمة العملاء:\n'
     || '- التشيك ليست: ' || coalesce(v_checks, 'ماتعلّمش ولا بند') || E'\n'
     || '- عينة الجودة (شغل اليوم): اتراجع ' || coalesce(d->'lead_work'->>'reviewed', '0') || ' من '
     || coalesce(d->'lead_work'->>'samples', '0')
     || coalesce((select ' (متوسط ' || round(avg(r.score))::text || ' من ١٠٠)' from public.cs_quality_reviews_v1 r
                  where r.sample_day = p_day and r.status = 'done' having count(*) > 0), '') || E'\n'
     || '- متابعات جروب وجّهتها اليوم: ' || coalesce(d->'lead_work'->>'routed', '0') || E'\n';

  t := t || E'\nمن أول الدورة (' || to_char((c->>'from')::date, 'DD/MM') || E'):\n';
  for x in select * from jsonb_array_elements(coalesce(c->'people', '[]')) loop
    v_pct := case when (x->>'tasks')::int > 0
      then round(100.0 * (x->>'done')::int / (x->>'tasks')::int)::text || '٪' else '—' end;
    t := t || '- ' || (x->>'name') || case when not coalesce((x->>'active')::boolean, true) then ' (سابت الشغل)' else '' end
       || ': ' || v_pct || ' (' || (x->>'done') || ' من ' || (x->>'tasks') || ')، ردوا ' || (x->>'reached')
       || '، اشتروا بعدها ' || (x->>'bought_after')
       || case when x->>'quality' is not null then '، الجودة ' || (x->>'quality') || ' من ١٠٠ (' || (x->>'quality_n') || ' متقيّمة)' else '' end
       || E'\n';
  end loop;
  t := t || '- الحضانة: ' || coalesce((
         select string_agg(case g.grp when 'lead' then 'المسئولة كلمتهم' when 'team' then 'الفريق كلمهم'
                             when 'not_reached' then 'لسه محدش وصلّهم' else 'الضابطة' end
                           || ' ' || g.ret || ' رجعوا من ' || g.mem, '، ' order by g.ord)
         from (select e->>'group' as grp, sum((e->>'members')::int) as mem, sum((e->>'returned')::int) as ret,
                      min(case e->>'group' when 'lead' then 1 when 'team' then 2 when 'not_reached' then 3 else 4 end) as ord
               from jsonb_array_elements(coalesce(c->'incubation', '[]')) e group by 1) g), 'مفيش') || E'\n';

  t := t || E'\nملاحظات صاحب الصيدلية المفتوحة:\n' || coalesce((
         select string_agg('- (' || to_char(n.created_at at time zone 'Africa/Cairo', 'DD/MM') || '، '
                           || case n.status when 'seen' then 'شافتها' else 'لسه ماشافتهاش' end || ') ' || n.note
                           || coalesce(E'\n  ردها: ' || n.reply, ''), E'\n' order by n.created_at)
         from public.cs_owner_notes_v1 n where n.status <> 'done'), '- مفيش') || E'\n';
  return t;
end;
$$;
revoke all on function public.dawaa_cs_lead_report_text_v1(date, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.dawaa_cs_lead_report_store_v1(p_day date default null)
returns integer language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_day date;
  v_cycle date;
  d jsonb;
  c jsonb;
  v_n integer := 0;
begin
  foreach v_day in array case when p_day is null then array[v_today - 1, v_today] else array[p_day] end loop
    v_cycle := case when extract(day from v_day) >= 26
      then make_date(extract(year from v_day)::int, extract(month from v_day)::int, 26)
      else (make_date(extract(year from v_day)::int, extract(month from v_day)::int, 26) - interval '1 month')::date end;
    d := public.dawaa_cs_lead_dashboard_core_v1(v_day, v_day);
    c := public.dawaa_cs_lead_dashboard_core_v1(v_cycle, v_day);
    insert into public.cs_lead_daily_reports_v1 as r
      (day, cycle_from, team_tasks, team_done, open_owner_notes, day_data, cycle_data, report_text, updated_at)
    values (v_day, v_cycle,
            coalesce((select sum((e->>'tasks')::int) from jsonb_array_elements(d->'people') e where not (e->>'is_lead')::boolean), 0),
            coalesce((select sum((e->>'done')::int) from jsonb_array_elements(d->'people') e where not (e->>'is_lead')::boolean), 0),
            (select count(*) from public.cs_owner_notes_v1 n where n.status <> 'done'),
            d, c, public.dawaa_cs_lead_report_text_v1(v_day, d, c), now())
    on conflict (day) do update set
      cycle_from = excluded.cycle_from, team_tasks = excluded.team_tasks, team_done = excluded.team_done,
      open_owner_notes = excluded.open_owner_notes, day_data = excluded.day_data, cycle_data = excluded.cycle_data,
      report_text = excluded.report_text, updated_at = excluded.updated_at;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.dawaa_cs_lead_report_store_v1(date) from public, anon, authenticated;

-- The stored report in the app (her board, with a copy button): the last working day by default.
create or replace function public.dawaa_cs_lead_daily_report_v1(p_day date default null)
returns jsonb language plpgsql stable security definer
set search_path = public, pg_catalog
as $$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_day date := p_day;
begin
  -- Default: the last day before today that had tasks (a Friday has none).
  if v_day is null then
    select max(r.day) into v_day from public.cs_lead_daily_reports_v1 r
    where r.day < (now() at time zone 'Africa/Cairo')::date and r.team_tasks > 0;
  end if;
  return (select jsonb_build_object('day', r.day, 'report_text', r.report_text, 'updated_at', r.updated_at)
          from public.cs_lead_daily_reports_v1 r where r.day = v_day);
end;
$$;
grant execute on function public.dawaa_cs_lead_daily_report_v1(date) to anon, authenticated;

-- كل ساعة (دقيقة ٥٥): النهارده وامبارح.
select cron.unschedule(jobid) from cron.job where jobname = 'dawaa-cs-lead-report-store-v1';
select cron.schedule('dawaa-cs-lead-report-store-v1', '55 * * * *',
  'select public.dawaa_cs_lead_report_store_v1();');

-- من أول الدورة اللي فاتت.
select public.dawaa_cs_lead_report_store_v1(d::date)
from generate_series(date '2026-11-26', (now() at time zone 'Africa/Cairo')::date, interval '1 day') d;
