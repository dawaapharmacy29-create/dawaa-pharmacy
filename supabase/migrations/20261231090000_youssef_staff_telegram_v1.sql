-- يوسف يوصّل مهام المالك للموظفين على تليجرام، ويستقبل الرد، ويفكّر، ويلخّص آخر اليوم (صاحب الصيدلية 2026-12-30).
-- نفس مهام youssef_items_v1: تليجرام طريق توصيل بس. من غير ربط الموظف أو تشغيل المالك مابيتبعتش حاجة.
-- رقم محادثة تليجرام بيتحفظ مشفّر، والمفتاح عند دالة البوت بس.

create schema if not exists youssef_private;

create table if not exists youssef_private.tg_settings_v1 (
  one boolean primary key default true check (one),
  account_id uuid references public.staff_accounts(id),
  enabled boolean not null default false,
  webhook_ok boolean not null default false
);
insert into youssef_private.tg_settings_v1 (one) values (true) on conflict do nothing;

create table if not exists youssef_private.tg_links_v1 (
  staff_id text primary key,
  code_hash text unique,
  code_until timestamptz,
  chat_tag text unique,
  chat_cipher text,
  shown_name text,
  linked_at timestamptz,
  broken_at timestamptz,
  last_update bigint not null default 0,
  asking uuid,
  asking_until timestamptz
);

-- staff_id فاضي = الرسالة للمالك.
create table if not exists youssef_private.tg_outbox_v1 (
  id bigint generated always as identity primary key,
  item_id uuid references public.youssef_items_v1(id) on delete cascade,
  staff_id text,
  kind text not null check (kind in ('task', 'recall', 'remind', 'due', 'reply', 'late', 'silent', 'summary', 'linked', 'test')),
  ref text not null,
  body jsonb not null,
  phase text not null default 'queued' check (phase in ('queued', 'sending', 'sent', 'failed', 'uncertain', 'skipped')),
  attempt smallint not null default 0,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
create unique index if not exists tg_outbox_v1_once on youssef_private.tg_outbox_v1
  (kind, ref, coalesce(item_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists tg_outbox_v1_open on youssef_private.tg_outbox_v1 (phase) where phase in ('queued', 'sending');

create table if not exists youssef_private.tg_tickets_v1 (
  hash text primary key,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['tg_settings_v1', 'tg_links_v1', 'tg_outbox_v1', 'tg_tickets_v1'] loop
    execute 'alter table youssef_private.' || t || ' enable row level security';
    execute 'revoke all on youssef_private.' || t || ' from public, anon, authenticated, service_role';
  end loop;
end $$;

-- الحساب اللي شغّل الخدمة. مهام أي حساب تاني مابتطلعش على تليجرام. فاضي = مقفولة.
create or replace function youssef_private.tg_owner()
returns uuid language sql stable set search_path = ''
as $$ select account_id from youssef_private.tg_settings_v1 where enabled $$;

-- نسخة الإرسال كرقم، عشان ماتختلفش مع المنطقة الزمنية بتاعة الاتصال.
create or replace function youssef_private.tg_ref(p_at timestamptz)
returns text language sql immutable set search_path = ''
as $$ select extract(epoch from p_at)::numeric(20, 6)::text $$;

-- ساعة التسليم اختيارية: «قبل ٥».
alter table public.youssef_items_v1 add column if not exists due_time time;

-- أرقام التليفونات وكلام المرتبات مابيخرجش على تليجرام: الموظف بيفتح المهمة من التطبيق.
create or replace function youssef_private.tg_private_text(p_text text)
returns boolean language sql immutable set search_path = ''
as $$
  select translate(coalesce(p_text, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
    ~ '(\d[ -]?){9,}|مرتب(ك|ه|ها|ات)?(\s|$)|راتب|رواتب|سلف[ةه]|خصم من|مكاف[أا]'
$$;

create or replace function youssef_private.tg_body(p_sent jsonb, p_extra jsonb default '{}'::jsonb)
returns jsonb language sql immutable set search_path = ''
as $$
  select case when youssef_private.tg_private_text(concat_ws(' ', p_sent->>'title', p_sent->>'details', p_extra->>'note'))
    then jsonb_build_object('hidden', true, 'name', p_sent->'name', 'due_on', p_sent->'due_on', 'due_time', p_sent->'due_time') || (p_extra - 'note')
    else p_sent || p_extra end
$$;

create or replace function youssef_private.tg_kick()
returns void language plpgsql set search_path = ''
as $$
declare v_ticket text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from youssef_private.tg_tickets_v1 where created_at < now() - interval '10 minutes';
  insert into youssef_private.tg_tickets_v1 (hash) values (encode(sha256(convert_to(v_ticket, 'UTF8')), 'hex'));
  perform net.http_post(
    url := 'https://jkjqeqkshllustwlzzbf.supabase.co/functions/v1/youssef-telegram/staff',
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Youssef-Once', v_ticket),
    body := '{}'::jsonb, timeout_milliseconds := 26000);
end $$;

create or replace function youssef_private.tg_put(p_item uuid, p_staff text, p_kind text, p_ref text, p_body jsonb)
returns boolean language plpgsql set search_path = ''
as $$
begin
  insert into youssef_private.tg_outbox_v1 (item_id, staff_id, kind, ref, body) values (p_item, p_staff, p_kind, p_ref, p_body)
  on conflict do nothing;
  return found;
end $$;

-- الإرسال من التطبيق ورد الموظف بيمشوا من نفس الدوال القديمة، والرسالة بتطلع من هنا.
create or replace function youssef_private.tg_on_item()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_new boolean := false;
begin
  if new.account_id is distinct from youssef_private.tg_owner() then return null; end if;
  if old.assignee_staff_id is not null
    and (new.assignee_staff_id is distinct from old.assignee_staff_id
      or (new.status = 'cancelled' and old.status <> 'cancelled'))
    and exists (select 1 from youssef_private.tg_outbox_v1 o
      where o.item_id = old.id and o.kind = 'task' and o.staff_id = old.assignee_staff_id and o.ref = youssef_private.tg_ref(old.sent_at)
        and o.phase in ('sent', 'sending', 'uncertain')) then
    v_new := youssef_private.tg_put(old.id, old.assignee_staff_id, 'recall', youssef_private.tg_ref(old.sent_at), youssef_private.tg_body(old.sent)) or v_new;
  end if;
  if new.assignee_staff_id is not null and new.sent_at is distinct from old.sent_at
    and exists (select 1 from youssef_private.tg_links_v1 l
      where l.staff_id = new.assignee_staff_id and l.chat_cipher is not null and l.broken_at is null) then
    v_new := youssef_private.tg_put(new.id, new.assignee_staff_id, 'task', youssef_private.tg_ref(new.sent_at), youssef_private.tg_body(new.sent,
      jsonb_build_object('again', old.assignee_staff_id is not distinct from new.assignee_staff_id))) or v_new;
  elsif new.sent_at is not distinct from old.sent_at and new.staff_state in ('done', 'blocked')
    and (new.staff_state, new.staff_note) is distinct from (old.staff_state, old.staff_note) then
    v_new := youssef_private.tg_put(new.id, null, 'reply', youssef_private.tg_ref(new.staff_at),
      youssef_private.tg_body(new.sent, jsonb_build_object('state', new.staff_state, 'note', new.staff_note))) or v_new;
  end if;
  if v_new then perform youssef_private.tg_kick(); end if;
  return null;
exception when others then
  -- عطل تليجرام مايوقفش حفظ المهمة. اللي اتسجل بيتبعت مع اللفة الجاية.
  raise warning 'youssef telegram queue: %', sqlerrm;
  return null;
end $$;
drop trigger if exists youssef_items_v1_telegram on public.youssef_items_v1;
create trigger youssef_items_v1_telegram after update on public.youssef_items_v1
  for each row execute function youssef_private.tg_on_item();

create or replace function youssef_private.tg_day_off(p_staff text, p_day date)
returns boolean language plpgsql stable set search_path = ''
as $$
declare v_off boolean;
begin
  select coalesce(s.is_off, false) or coalesce(s.is_day_off, false) into v_off
  from public.attendance_schedule_for_date_v1(p_staff::uuid, p_day) s limit 1;
  return coalesce(v_off, false);
exception when others then return false;
end $$;

-- من ١٠ الصبح لـ ١٠ بالليل بس. كل تذكير مرة واحدة للمهمة، والملخص مرة في اليوم.
create or replace function youssef_private.tg_tick(p_now timestamptz default now())
returns text language plpgsql set search_path = ''
as $$
declare
  v_at timestamp := p_now at time zone 'Africa/Cairo';
  v_day date := v_at::date;
  r record;
  v_owner uuid := youssef_private.tg_owner();
  v_limit timestamp;
  v_rows jsonb;
begin
  if v_owner is null then return 'off'; end if;
  if extract(hour from v_at) not between 10 and 21 then return 'quiet'; end if;
  for r in
    select i.id, i.assignee_staff_id staff, i.sent, i.sent_at, i.staff_state state, m.ask_at
    from public.youssef_items_v1 i
    join youssef_private.tg_links_v1 l on l.staff_id = i.assignee_staff_id and l.chat_cipher is not null and l.broken_at is null
    join youssef_private.tg_outbox_v1 o on o.item_id = i.id and o.kind = 'task' and o.ref = youssef_private.tg_ref(i.sent_at) and o.phase = 'sent'
    left join lateral (select x.created_at ask_at from youssef_private.tg_outbox_v1 x
      where x.item_id = i.id and x.kind = 'remind' and x.ref = youssef_private.tg_ref(i.sent_at)) m on true
    where i.account_id = v_owner and i.status in ('open', 'doing') and i.staff_state in ('new', 'doing') and i.sent_at > p_now - interval '30 days'
  loop
    v_limit := (r.sent->>'due_on')::date + coalesce((r.sent->>'due_time')::time, time '21:00');
    if v_limit is not null and v_at >= v_limit + interval '30 minutes' and r.sent_at < p_now - interval '30 minutes' then
      perform youssef_private.tg_put(r.id, null, 'late', youssef_private.tg_ref(r.sent_at), youssef_private.tg_body(r.sent, jsonb_build_object('state', r.state)));
    elsif youssef_private.tg_day_off(r.staff, v_day) then
      continue;
    elsif v_limit is not null and v_at >= v_limit - interval '1 hour' and v_at < v_limit and r.sent_at < p_now - interval '30 minutes' then
      perform youssef_private.tg_put(r.id, r.staff, 'due', youssef_private.tg_ref(r.sent_at), youssef_private.tg_body(r.sent));
    elsif r.state = 'new' and r.ask_at is null and r.sent_at < p_now - interval '2 hours' then
      perform youssef_private.tg_put(r.id, r.staff, 'remind', youssef_private.tg_ref(r.sent_at), youssef_private.tg_body(r.sent));
    elsif r.state = 'new' and r.ask_at < p_now - interval '3 hours' then
      perform youssef_private.tg_put(r.id, null, 'silent', youssef_private.tg_ref(r.sent_at), youssef_private.tg_body(r.sent));
    end if;
  end loop;
  if extract(hour from v_at) = 21 then
    select jsonb_agg(youssef_private.tg_body(x.sent - 'details', jsonb_build_object('state', x.staff_state, 'late', x.late)) order by x.late desc, x.sent_at)
    into v_rows from (
      select i.sent, i.staff_state, i.sent_at,
        i.staff_state <> 'done' and coalesce((i.sent->>'due_on')::date + coalesce((i.sent->>'due_time')::time, time '21:00') < v_at, false) late
      from public.youssef_items_v1 i
      where i.account_id = v_owner and i.assignee_staff_id is not null
        and (i.status in ('open', 'doing') or (i.staff_at at time zone 'Africa/Cairo')::date = v_day)
        and i.status <> 'cancelled'
      order by i.sent_at desc limit 25) x;
    if v_rows is not null then
      perform youssef_private.tg_put(null, null, 'summary', v_day::text, jsonb_build_object('day', v_day, 'rows', v_rows));
    end if;
  end if;
  update youssef_private.tg_outbox_v1 set phase = 'uncertain', finished_at = p_now
    where phase = 'sending' and claimed_at < p_now - interval '5 minutes';
  if exists (select 1 from youssef_private.tg_outbox_v1 where phase = 'queued') then
    perform youssef_private.tg_kick();
    return 'queued';
  end if;
  delete from youssef_private.tg_outbox_v1 where created_at < p_now - interval '60 days';
  return 'idle';
end $$;

create or replace function youssef_private.tg_tasks(p_staff text)
returns jsonb language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(x.b order by x.due nulls last, x.sent_at), '[]'::jsonb) from (
    select youssef_private.tg_body(i.sent, jsonb_build_object('id', i.id, 'state', i.staff_state,
      'v', floor(extract(epoch from i.sent_at) * 1000)::bigint)) b, i.sent->>'due_on' due, i.sent_at
    from public.youssef_items_v1 i
    where i.account_id = youssef_private.tg_owner() and i.assignee_staff_id = p_staff
      and i.status in ('open', 'doing') and i.staff_state <> 'done'
    order by i.sent_at desc limit 8) x
$$;

create or replace function youssef_private.tg_answer(p_staff text, p_item uuid, p_state text, p_note text)
returns boolean language plpgsql set search_path = ''
as $$
begin
  update public.youssef_items_v1 i set
    seen_at = coalesce(i.seen_at, now()), staff_state = p_state, staff_note = p_note, staff_at = now(),
    history = i.history || jsonb_build_object('at', now(), 'event', 'reply', 'name', i.sent->>'name',
      'reply', p_state, 'note', nullif(p_note, ''), 'via', 'telegram')
  where i.id = p_item and i.assignee_staff_id = p_staff and i.status in ('open', 'doing')
    and (i.staff_state, i.staff_note) is distinct from (p_state, p_note);
  return exists (select 1 from public.youssef_items_v1 i
    where i.id = p_item and i.assignee_staff_id = p_staff and i.status in ('open', 'doing'));
end $$;

-- باب دالة البوت الوحيد. المتصفح مايقدرش ينده عليه.
create or replace function public.youssef_tg_staff_v1(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_link youssef_private.tg_links_v1%rowtype;
  v_name text;
  v_note text;
  v_rows jsonb;
  v_ok boolean;
begin
  if p_action = 'claim' then
    delete from youssef_private.tg_tickets_v1 where hash = p_args->>'hash' and created_at > now() - interval '5 minutes';
    if not found then return null; end if;
    -- مقفولة: تجربة المالك على نفسه بس هي اللي بتعدي.
    if youssef_private.tg_owner() is null
      and not exists (select 1 from youssef_private.tg_outbox_v1 where phase = 'queued' and kind = 'test') then
      return jsonb_build_object('rows', '[]'::jsonb, 'setup', false);
    end if;
    -- اللي اتسحب أو اتعدل أو اتقفل قبل ما يطلع مابيتبعتش.
    update youssef_private.tg_outbox_v1 o set phase = 'skipped', finished_at = now()
    where o.phase = 'queued' and (
      (o.staff_id is not null and not exists (select 1 from youssef_private.tg_links_v1 l
        join public.staff_accounts a on a.staff_id = l.staff_id and coalesce(a.active, false) and coalesce(a.can_login, false)
        where l.staff_id = o.staff_id and l.chat_cipher is not null and l.broken_at is null))
      or (o.kind in ('task', 'remind', 'due', 'late', 'silent') and not exists (select 1 from public.youssef_items_v1 i
        where i.id = o.item_id and youssef_private.tg_ref(i.sent_at) = o.ref and i.status in ('open', 'doing')
          and (o.kind = 'task' or i.staff_state in ('new', 'doing')) and (o.kind not in ('remind', 'silent') or i.staff_state = 'new'))));
    with picked as (
      select o.id from youssef_private.tg_outbox_v1 o where o.phase = 'queued' and (o.kind = 'test' or youssef_private.tg_owner() is not null) order by o.id limit 20 for update skip locked
    ), taken as (
      update youssef_private.tg_outbox_v1 o set phase = 'sending', claimed_at = now(), attempt = o.attempt + 1
      from picked p where o.id = p.id returning o.*
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'body', t.body, 'item', t.item_id,
      'v', case when t.item_id is not null and t.kind in ('task', 'remind', 'due') then floor(t.ref::numeric * 1000)::bigint end,
      'staff', t.staff_id is not null, 'tag', l.chat_tag, 'cipher', l.chat_cipher,
      'quiet', extract(hour from now() at time zone 'Africa/Cairo') not between 9 and 22) order by t.id), '[]'::jsonb)
    into v_rows from taken t left join youssef_private.tg_links_v1 l on l.staff_id = t.staff_id;
    return jsonb_build_object('rows', v_rows, 'setup', not (select webhook_ok from youssef_private.tg_settings_v1));
  elsif p_action = 'webhook_ok' then
    update youssef_private.tg_settings_v1 set webhook_ok = true;
    return 'true'::jsonb;
  elsif p_action = 'result' then
    -- sent اتأكدت، blocked الموظف قفل البوت، refused تليجرام رفضها فتتعاد، وغير كده مانعرفش فمابتتعادش.
    update youssef_private.tg_outbox_v1 o set finished_at = now(), phase = case p_args->>'state'
      when 'sent' then 'sent' when 'blocked' then 'failed'
      when 'refused' then case when o.attempt < 3 then 'queued' else 'failed' end else 'uncertain' end
    where o.id = (p_args->>'id')::bigint and o.phase = 'sending';
    if p_args->>'state' = 'blocked' then
      update youssef_private.tg_links_v1 l set broken_at = now() from youssef_private.tg_outbox_v1 o
      where o.id = (p_args->>'id')::bigint and l.staff_id = o.staff_id;
    end if;
    return 'true'::jsonb;
  elsif p_action = 'link' then
    select l.* into v_link from youssef_private.tg_links_v1 l
    join public.staff_accounts a on a.staff_id = l.staff_id and coalesce(a.active, false) and coalesce(a.can_login, false)
    where l.code_hash = p_args->>'code' and l.code_until > now() for update of l;
    if not found then return jsonb_build_object('error', 'code'); end if;
    if exists (select 1 from youssef_private.tg_links_v1 l where l.chat_tag = p_args->>'tag' and l.staff_id <> v_link.staff_id) then
      return jsonb_build_object('error', 'taken');
    end if;
    update youssef_private.tg_links_v1 set code_hash = null, code_until = null, chat_tag = p_args->>'tag',
      chat_cipher = p_args->>'cipher', shown_name = left(p_args->>'shown', 80), linked_at = now(), broken_at = null,
      asking = null, asking_until = null
    where staff_id = v_link.staff_id;
    select btrim(s.name) into v_name from public.staff s where s.id::text = v_link.staff_id;
    if youssef_private.tg_owner() is not null then
      perform youssef_private.tg_put(null, null, 'linked', v_link.staff_id || ' ' || now()::text,
        jsonb_build_object('name', v_name, 'shown', left(p_args->>'shown', 80)));
      perform youssef_private.tg_kick();
    end if;
    return jsonb_build_object('name', v_name, 'tasks', youssef_private.tg_tasks(v_link.staff_id));
  end if;

  -- من هنا كلام موظف مربوط وحسابه شغال، وكل رسالة بتتنفذ مرة واحدة.
  if p_action not in ('message', 'press') then raise exception 'unknown action' using errcode = '22023'; end if;
  select l.* into v_link from youssef_private.tg_links_v1 l
  join public.staff_accounts a on a.staff_id = l.staff_id and coalesce(a.active, false) and coalesce(a.can_login, false)
  where l.chat_tag = p_args->>'tag' for update of l;
  if not found then return null; end if;
  if youssef_private.tg_owner() is null then return jsonb_build_object('off', true); end if;
  if v_link.last_update >= (p_args->>'update')::bigint then return jsonb_build_object('dup', true); end if;
  update youssef_private.tg_links_v1 set last_update = (p_args->>'update')::bigint, broken_at = null, asking = null, asking_until = null
  where staff_id = v_link.staff_id;

  if p_action = 'message' then
    v_note := left(btrim(coalesce(p_args->>'text', '')), 1000);
    if v_link.asking is not null and v_link.asking_until > now() and length(v_note) >= 2 then
      v_ok := youssef_private.tg_answer(v_link.staff_id, v_link.asking, 'blocked', v_note);
      return jsonb_build_object('done', case when v_ok then 'blocked' else 'gone' end);
    end if;
    return jsonb_build_object('tasks', youssef_private.tg_tasks(v_link.staff_id));
  end if;

  if p_args->>'state' not in ('doing', 'done', 'blocked') or not exists (select 1 from public.youssef_items_v1 i
    where i.id = (p_args->>'item')::uuid and i.account_id = youssef_private.tg_owner() and i.assignee_staff_id = v_link.staff_id and i.status in ('open', 'doing')
      and floor(extract(epoch from i.sent_at) * 1000)::bigint = (p_args->>'v')::bigint) then
    return jsonb_build_object('done', 'gone');
  end if;
  if p_args->>'state' = 'blocked' then
    update youssef_private.tg_links_v1 set asking = (p_args->>'item')::uuid, asking_until = now() + interval '1 hour'
    where staff_id = v_link.staff_id;
    return jsonb_build_object('ask', true);
  end if;
  perform youssef_private.tg_answer(v_link.staff_id, (p_args->>'item')::uuid, p_args->>'state', '');
  return jsonb_build_object('done', p_args->>'state');
end $$;

-- شاشة المالك.
create or replace function public.youssef_tg_state_v1()
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
begin
  perform public.youssef_actor_v1();
  return jsonb_build_object('enabled', (select enabled from youssef_private.tg_settings_v1),
    'people', coalesce((select jsonb_agg(jsonb_build_object('staff_id', l.staff_id, 'name', btrim(s.name), 'linked', l.chat_cipher is not null,
      'shown', l.shown_name, 'linked_at', l.linked_at, 'broken', l.broken_at is not null,
      'waiting', l.code_hash is not null and l.code_until > now()) order by s.name)
      from youssef_private.tg_links_v1 l join public.staff s on s.id::text = l.staff_id), '[]'::jsonb));
end $$;

create or replace function public.youssef_tg_switch_v1(p_on boolean)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  update youssef_private.tg_settings_v1 set enabled = coalesce(p_on, false), account_id = v_me;
  if p_on then perform youssef_private.tg_kick();
  else update youssef_private.tg_outbox_v1 set phase = 'skipped', finished_at = now() where phase = 'queued';
  end if;
end $$;

-- مهمة تجربة للمالك نفسه، حتى والخدمة مقفولة. مابتلمسش أي مهمة أو موظف.
create or replace function public.youssef_tg_test_v1()
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
begin
  perform public.youssef_actor_v1();
  if not exists (select 1 from public.youssef_telegram_binding_v1 where slot = 1 and owner_tag is not null
    and delivery_cipher is not null and not coalesce(disabled, false)) then
    raise exception 'حسابك مش مربوط ببوت يوسف على تليجرام' using errcode = '22023';
  end if;
  if exists (select 1 from youssef_private.tg_outbox_v1 where kind = 'test' and created_at > now() - interval '20 seconds') then
    raise exception 'لسه باعت تجربة حالًا. استنى شوية وجرّب تاني' using errcode = '22023';
  end if;
  update youssef_private.tg_outbox_v1 set phase = 'skipped', finished_at = now() where kind = 'test' and phase = 'queued';
  perform youssef_private.tg_put(null, null, 'test', youssef_private.tg_ref(clock_timestamp()), '{}'::jsonb);
  perform youssef_private.tg_kick();
end $$;

-- الرابط لمرة واحدة ولمدة يوم. الكود نفسه مابيتحفظش.
create or replace function public.youssef_tg_link_v1(p_staff_id text)
returns text language plpgsql security definer set search_path = public, pg_catalog
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_code text := replace(gen_random_uuid()::text, '-', '');
begin
  if not exists (select 1 from public.staff_accounts a join public.staff s on s.id::text = a.staff_id
    where a.staff_id = p_staff_id and a.id <> v_me and coalesce(a.active, false) and coalesce(a.can_login, false)) then
    raise exception 'الموظف ده مالوش حساب شغال على التطبيق' using errcode = '22023';
  end if;
  insert into youssef_private.tg_links_v1 as l (staff_id, code_hash, code_until)
  values (p_staff_id, encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), now() + interval '24 hours')
  on conflict (staff_id) do update set code_hash = excluded.code_hash, code_until = excluded.code_until;
  return v_code;
end $$;

create or replace function public.youssef_tg_unlink_v1(p_staff_id text)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
begin
  perform public.youssef_actor_v1();
  delete from youssef_private.tg_links_v1 where staff_id = p_staff_id;
end $$;

-- الحفظ بقى معاه ساعة اختيارية. النسخة القديمة بتتشال عشان الاسم مايبقاش على دالتين.
drop function if exists public.youssef_item_save_v1(uuid, text, text, text, text, text, date, uuid);
create or replace function public.youssef_item_save_v1(p_id uuid, p_kind text, p_title text, p_details text default '',
  p_owner_name text default '', p_branch text default null, p_due_on date default null, p_thread_id uuid default null,
  p_due_time time default null)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_time time := case when p_due_on is not null then p_due_time end;
begin
  if p_kind = 'reminder' and p_due_on is null then raise exception 'حدد يوم التذكير' using errcode = '22023'; end if;
  if p_thread_id is not null and not exists
    (select 1 from public.youssef_threads_v1 t where t.id = p_thread_id and t.account_id = v_me) then
    raise exception 'المحادثة مش موجودة' using errcode = 'P0002';
  end if;
  insert into public.youssef_items_v1 as i (id, account_id, thread_id, kind, title, details, owner_name, branch, due_on, due_time)
  values (p_id, v_me, p_thread_id, p_kind, btrim(p_title), btrim(coalesce(p_details, '')), btrim(coalesce(p_owner_name, '')),
    nullif(p_branch, ''), p_due_on, v_time)
  on conflict (id) do update set
    history = i.history || jsonb_build_object('at', now(), 'kind', i.kind, 'title', i.title, 'details', i.details,
      'owner_name', i.owner_name, 'branch', i.branch, 'due_on', i.due_on, 'due_time', i.due_time),
    kind = excluded.kind, title = excluded.title, details = excluded.details, owner_name = excluded.owner_name,
    branch = excluded.branch, due_on = excluded.due_on, due_time = excluded.due_time, updated_at = now()
  where i.account_id = v_me
    and (i.kind, i.title, i.details, i.owner_name, i.branch, i.due_on, i.due_time)
      is distinct from (excluded.kind, excluded.title, excluded.details, excluded.owner_name, excluded.branch, excluded.due_on, excluded.due_time);
  if not exists (select 1 from public.youssef_items_v1 i where i.id = p_id and i.account_id = v_me) then
    raise exception 'البند مش موجود' using errcode = 'P0002';
  end if;
end $$;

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
    v_sent := jsonb_build_object('name', v_name, 'title', v_item.title, 'details', v_item.details, 'due_on', v_item.due_on)
      || case when v_item.due_time is null then '{}'::jsonb else jsonb_build_object('due_time', to_char(v_item.due_time, 'HH24:MI')) end;
    -- إعادة نفس الإرسال بعد انقطاع النت مابتمسحش رد الموظف.
    if v_item.assignee_staff_id = p_staff_id and v_item.sent = v_sent then return; end if;
  end if;
  update public.youssef_items_v1 i set
    assignee_staff_id = p_staff_id, sent = v_sent, sent_at = case when p_staff_id is null then null else clock_timestamp() end,
    seen_at = null, staff_state = case when p_staff_id is null then null else 'new' end, staff_note = '', staff_at = null,
    updated_at = now(),
    history = i.history || jsonb_build_object('at', now(), 'event', case when p_staff_id is null then 'recalled' else 'sent' end,
      'name', coalesce(v_name, i.sent->>'name'), 'before', i.staff_state, 'note', nullif(i.staff_note, ''))
  where i.id = p_id;
end $$;

create or replace function public.youssef_items_list_v1(p_closed boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  return coalesce((select jsonb_agg((to_jsonb(x) - 'account_id') || jsonb_build_object('telegram',
      (select o.phase from youssef_private.tg_outbox_v1 o where o.item_id = x.id and o.kind = 'task' and o.ref = youssef_private.tg_ref(x.sent_at) limit 1))
    order by x.due_on nulls last, x.due_time nulls last, x.created_at desc) from (
    select * from public.youssef_items_v1 i
    where i.account_id = v_me and (i.status in ('done', 'cancelled')) = coalesce(p_closed, false)
    order by case when coalesce(p_closed, false) then null else i.due_on end nulls last, i.updated_at desc limit 200
  ) x), '[]'::jsonb);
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
    select i.id, i.sent->>'title' title, i.sent->>'details' details, i.sent->>'due_on' due_on, i.sent->>'due_time' due_time,
      i.sent_at, i.seen_at, i.staff_state state, i.staff_note note
    from public.youssef_items_v1 i
    where i.assignee_staff_id = v_staff and i.status in ('open', 'doing')
    order by i.sent_at desc limit 50) x), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['youssef_tg_state_v1()', 'youssef_tg_test_v1()', 'youssef_tg_switch_v1(boolean)', 'youssef_tg_link_v1(text)', 'youssef_tg_unlink_v1(text)',
    'youssef_item_save_v1(uuid, text, text, text, text, text, date, uuid, time)', 'youssef_item_send_v1(uuid, text)',
    'youssef_items_list_v1(boolean)', 'my_owner_tasks_v1()'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
  revoke all on function public.youssef_tg_staff_v1(text, jsonb) from public, anon, authenticated;
  grant execute on function public.youssef_tg_staff_v1(text, jsonb) to service_role;
  foreach f in array array['tg_owner()', 'tg_ref(timestamptz)', 'tg_private_text(text)', 'tg_body(jsonb, jsonb)', 'tg_kick()', 'tg_put(uuid, text, text, text, jsonb)', 'tg_on_item()',
    'tg_day_off(text, date)', 'tg_tick(timestamptz)', 'tg_tasks(text)', 'tg_answer(text, uuid, text, text)'] loop
    execute 'revoke all on function youssef_private.' || f || ' from public, anon, authenticated, service_role';
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('youssef-staff-telegram-v1', '*/10 7-20 * * *', 'select youssef_private.tg_tick();');
  end if;
end $$;
notify pgrst, 'reload schema';
