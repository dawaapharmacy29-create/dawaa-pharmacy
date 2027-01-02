-- المهمة توصل للموظف على حسابه، ورده يرجع ليوسف (صاحب الصيدلية 2026-12-29).
-- الموظف بيشوف النسخة اللي اتبعتت بس (sent)، مش تعديلات المالك بعدها ولا المحادثة.
-- رد الموظف مابيقفلش المهمة: المالك هو اللي بيقفلها.

alter table public.youssef_items_v1
  add column if not exists assignee_staff_id text,
  add column if not exists sent jsonb,
  add column if not exists sent_at timestamptz,
  add column if not exists seen_at timestamptz,
  add column if not exists staff_state text check (staff_state in ('new', 'doing', 'done', 'blocked')),
  add column if not exists staff_note text not null default '' check (length(staff_note) <= 1000),
  add column if not exists staff_at timestamptz;
create index if not exists youssef_items_v1_assignee on public.youssef_items_v1 (assignee_staff_id)
  where assignee_staff_id is not null;

-- الحسابات اللي ينفع نبعتلها، وآخر استخدام فعلي للتطبيق عشان المالك يعرف هتتشاف ولا لأ.
create or replace function public.youssef_task_targets_v1()
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.last_seen desc nulls last, x.name) from (
    select a.staff_id, min(btrim(s.name)) name, max(l.at) last_seen
    from public.staff_accounts a
    join public.staff s on s.id::text = a.staff_id
    left join lateral (select max(coalesce(z.last_used_at, z.created_at)) at
      from public.staff_login_sessions z where z.staff_account_id = a.id) l on true
    where coalesce(a.active, false) and coalesce(a.can_login, false) and a.id <> v_me
    group by a.staff_id) x), '[]'::jsonb);
end $$;

-- p_staff_id فاضي = سحب المهمة من الموظف.
create or replace function public.youssef_item_send_v1(p_id uuid, p_staff_id text)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_item public.youssef_items_v1%rowtype;
  v_name text;
  v_sent jsonb;
begin
  select * into v_item from public.youssef_items_v1 i where i.id = p_id and i.account_id = v_me for update;
  if not found then raise exception 'البند مش موجود' using errcode = 'P0002'; end if;
  if p_staff_id is null then
    if v_item.assignee_staff_id is null then return; end if;
  else
    if v_item.kind <> 'task' then raise exception 'المهام بس هي اللي بتتبعت للموظف' using errcode = '22023'; end if;
    if v_item.status not in ('open', 'doing') then raise exception 'افتح المهمة تاني قبل ما تبعتها' using errcode = '22023'; end if;
    select btrim(s.name) into v_name from public.staff_accounts a join public.staff s on s.id::text = a.staff_id
    where a.staff_id = p_staff_id and a.id <> v_me and coalesce(a.active, false) and coalesce(a.can_login, false) limit 1;
    if v_name is null then raise exception 'الموظف ده مالوش حساب شغال على التطبيق' using errcode = '22023'; end if;
    v_sent := jsonb_build_object('name', v_name, 'title', v_item.title, 'details', v_item.details, 'due_on', v_item.due_on);
    -- إعادة نفس الإرسال بعد انقطاع النت مابتمسحش رد الموظف.
    if v_item.assignee_staff_id = p_staff_id and v_item.sent = v_sent then return; end if;
  end if;
  update public.youssef_items_v1 i set
    assignee_staff_id = p_staff_id, sent = v_sent, sent_at = case when p_staff_id is null then null else now() end,
    seen_at = null, staff_state = case when p_staff_id is null then null else 'new' end, staff_note = '', staff_at = null,
    updated_at = now(),
    history = i.history || jsonb_build_object('at', now(), 'event', case when p_staff_id is null then 'recalled' else 'sent' end,
      'name', coalesce(v_name, i.sent->>'name'), 'before', i.staff_state, 'note', nullif(i.staff_note, ''))
  where i.id = p_id;
end $$;

create or replace function public.my_owner_tasks_v1()
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare v_staff text;
begin
  select nullif(btrim(a.staff_id), '') into v_staff from public.staff_accounts a
  where a.id = public.dawaa_current_staff_account_id_strict();
  if v_staff is null then raise exception 'سجل دخولك الأول' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.due_on nulls last, x.sent_at) from (
    select i.id, i.sent->>'title' title, i.sent->>'details' details, i.sent->>'due_on' due_on,
      i.sent_at, i.seen_at, i.staff_state state, i.staff_note note
    from public.youssef_items_v1 i
    where i.assignee_staff_id = v_staff and i.status in ('open', 'doing')
    order by i.sent_at desc limit 50) x), '[]'::jsonb);
end $$;

create or replace function public.my_owner_task_update_v1(p_id uuid, p_state text, p_note text default '')
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare
  v_staff text;
  v_note text := left(btrim(coalesce(p_note, '')), 1000);
begin
  select nullif(btrim(a.staff_id), '') into v_staff from public.staff_accounts a
  where a.id = public.dawaa_current_staff_account_id_strict();
  if v_staff is null then raise exception 'سجل دخولك الأول' using errcode = '42501'; end if;
  if p_state is null or p_state not in ('seen', 'doing', 'done', 'blocked') then
    raise exception 'حالة غير صالحة' using errcode = '22023';
  end if;
  if p_state = 'blocked' and length(v_note) < 2 then
    raise exception 'اكتب إيه اللي معطلك' using errcode = '22023';
  end if;
  update public.youssef_items_v1 i set
    seen_at = coalesce(i.seen_at, now()),
    staff_state = case when p_state = 'seen' then i.staff_state else p_state end,
    staff_note = case when p_state = 'seen' then i.staff_note else v_note end,
    staff_at = case when p_state = 'seen' then i.staff_at else now() end,
    history = case when p_state = 'seen' or (i.staff_state = p_state and i.staff_note = v_note) then i.history
      else i.history || jsonb_build_object('at', now(), 'event', 'reply', 'name', i.sent->>'name',
        'reply', p_state, 'note', nullif(v_note, '')) end
  where i.id = p_id and i.assignee_staff_id = v_staff and i.status in ('open', 'doing');
  if not found then raise exception 'المهمة اتقفلت أو اتسحبت' using errcode = 'P0002'; end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['youssef_task_targets_v1()', 'youssef_item_send_v1(uuid, text)', 'my_owner_tasks_v1()',
    'my_owner_task_update_v1(uuid, text, text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
