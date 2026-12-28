-- يوسف: محادثات محفوظة، ومهام وقرارات وتذكيرات (صاحب الصيدلية 2026-12-29).
-- كل حاجة هنا لحساب المدير العام نفسه بس. الجداول مقفولة، والقراءة والكتابة من الدوال دي وبس.
-- مفيش هنا أي خصم أو مكافأة ولا رسالة لموظف: اسم المسئول ملحوظة للمالك مش إسناد في نظام مهام الموظفين.

create table if not exists public.youssef_threads_v1 (
  id uuid primary key,
  account_id uuid not null references public.staff_accounts(id),
  title text not null check (length(btrim(title)) between 1 and 120),
  context jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object' and pg_column_size(context) <= 16384),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists youssef_threads_v1_recent on public.youssef_threads_v1 (account_id, archived, updated_at desc);

create table if not exists public.youssef_messages_v1 (
  id uuid primary key,
  thread_id uuid not null references public.youssef_threads_v1(id) on delete cascade,
  seq bigint generated always as identity,
  role text not null check (role in ('owner', 'youssef')),
  body text not null check (length(body) <= 12000),
  extra jsonb not null default '{}'::jsonb check (jsonb_typeof(extra) = 'object' and pg_column_size(extra) <= 65536),
  created_at timestamptz not null default now()
);
create index if not exists youssef_messages_v1_thread on public.youssef_messages_v1 (thread_id, seq desc);

create table if not exists public.youssef_items_v1 (
  id uuid primary key,
  account_id uuid not null references public.staff_accounts(id),
  thread_id uuid references public.youssef_threads_v1(id) on delete set null,
  kind text not null check (kind in ('task', 'decision', 'reminder')),
  title text not null check (length(btrim(title)) between 2 and 300),
  details text not null default '' check (length(details) <= 3000),
  owner_name text not null default '' check (length(owner_name) <= 120),
  branch text check (branch in ('فرع شكري', 'فرع الشامي')),
  due_on date,
  status text not null default 'open' check (status in ('open', 'doing', 'done', 'cancelled')),
  -- كل تعديل بيتسجل بوقته، عشان القرار القديم مايضيعش لما يتغير.
  history jsonb not null default '[]'::jsonb check (jsonb_typeof(history) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists youssef_items_v1_open on public.youssef_items_v1 (account_id, status, due_on);

alter table public.youssef_threads_v1 enable row level security;
alter table public.youssef_messages_v1 enable row level security;
alter table public.youssef_items_v1 enable row level security;
revoke all on public.youssef_threads_v1, public.youssef_messages_v1, public.youssef_items_v1 from public, anon, authenticated;

create or replace function public.youssef_actor_v1()
returns uuid language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare v_id uuid;
begin
  select a.id into v_id from public.staff_accounts a
  where a.id = public.dawaa_current_staff_account_id_strict()
    and coalesce(a.active, false) and coalesce(a.can_login, false)
    and lower(btrim(coalesce(a.role, ''))) = 'general_manager';
  if v_id is null then raise exception 'يوسف متاح لحساب المدير العام بس' using errcode = '42501'; end if;
  return v_id;
end $$;
revoke all on function public.youssef_actor_v1() from public, anon, authenticated;

create or replace function public.youssef_threads_list_v1(p_search text default null, p_archived boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if length(v_q) > 100 then raise exception 'كلمة البحث طويلة' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
      select t.id, t.title, t.archived, t.created_at, t.updated_at,
        (select count(*) from public.youssef_messages_v1 m where m.thread_id = t.id) messages,
        (select left(m.body, 140) from public.youssef_messages_v1 m where m.thread_id = t.id order by m.seq desc limit 1) preview
      from public.youssef_threads_v1 t
      where t.account_id = v_me and t.archived = coalesce(p_archived, false)
        and (v_q is null or strpos(lower(t.title), lower(v_q)) > 0
          or exists (select 1 from public.youssef_messages_v1 m where m.thread_id = t.id and strpos(lower(m.body), lower(v_q)) > 0))
      order by t.updated_at desc limit 60
    ) x), '[]'::jsonb);
end $$;

create or replace function public.youssef_thread_open_v1(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare
  v_me uuid := public.youssef_actor_v1();
  v_out jsonb;
begin
  select jsonb_build_object('id', t.id, 'title', t.title, 'context', t.context, 'archived', t.archived,
    'total', (select count(*) from public.youssef_messages_v1 m where m.thread_id = t.id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'body', m.body,
        'extra', m.extra, 'created_at', m.created_at) order by m.seq)
      from (select * from public.youssef_messages_v1 where thread_id = t.id order by seq desc limit 200) m), '[]'::jsonb))
  into v_out from public.youssef_threads_v1 t where t.id = p_id and t.account_id = v_me;
  if v_out is null then raise exception 'المحادثة مش موجودة' using errcode = 'P0002'; end if;
  return v_out;
end $$;

create or replace function public.youssef_thread_save_v1(p_id uuid, p_title text, p_context jsonb, p_messages jsonb)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  if p_id is null or jsonb_typeof(p_messages) is distinct from 'array' or jsonb_array_length(p_messages) not between 1 and 60 then
    raise exception 'رسايل المحادثة غير صالحة' using errcode = '22023';
  end if;
  insert into public.youssef_threads_v1 as t (id, account_id, title, context)
  values (p_id, v_me, left(btrim(p_title), 120), coalesce(p_context, '{}'::jsonb))
  on conflict (id) do update set context = excluded.context, updated_at = now() where t.account_id = v_me;
  if not found then raise exception 'المحادثة مش موجودة' using errcode = 'P0002'; end if;
  -- إعادة نفس الحفظ بعد انقطاع النت مابتكررش الرسالة.
  insert into public.youssef_messages_v1 (id, thread_id, role, body, extra)
  select (e.v->>'id')::uuid, p_id, e.v->>'role', e.v->>'body', coalesce(e.v->'extra', '{}'::jsonb)
  from jsonb_array_elements(p_messages) with ordinality e(v, n) order by e.n
  on conflict (id) do nothing;
end $$;

create or replace function public.youssef_thread_update_v1(p_id uuid, p_title text default null, p_archived boolean default null)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  update public.youssef_threads_v1 t set
    title = coalesce(nullif(left(btrim(coalesce(p_title, '')), 120), ''), t.title),
    archived = coalesce(p_archived, t.archived)
  where t.id = p_id and t.account_id = v_me;
  if not found then raise exception 'المحادثة مش موجودة' using errcode = 'P0002'; end if;
end $$;

create or replace function public.youssef_thread_delete_v1(p_id uuid)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  delete from public.youssef_threads_v1 t where t.id = p_id and t.account_id = v_me;
  if not found then raise exception 'المحادثة مش موجودة' using errcode = 'P0002'; end if;
end $$;

create or replace function public.youssef_items_list_v1(p_closed boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  return coalesce((select jsonb_agg(to_jsonb(x) - 'account_id' order by x.due_on nulls last, x.created_at desc) from (
    select * from public.youssef_items_v1 i
    where i.account_id = v_me and (i.status in ('done', 'cancelled')) = coalesce(p_closed, false)
    order by case when coalesce(p_closed, false) then null else i.due_on end nulls last, i.updated_at desc limit 200
  ) x), '[]'::jsonb);
end $$;

create or replace function public.youssef_item_save_v1(
  p_id uuid, p_kind text, p_title text, p_details text default '', p_owner_name text default '',
  p_branch text default null, p_due_on date default null, p_thread_id uuid default null)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  if p_kind = 'reminder' and p_due_on is null then raise exception 'حدد يوم التذكير' using errcode = '22023'; end if;
  if p_thread_id is not null and not exists
    (select 1 from public.youssef_threads_v1 t where t.id = p_thread_id and t.account_id = v_me) then
    raise exception 'المحادثة مش موجودة' using errcode = 'P0002';
  end if;
  insert into public.youssef_items_v1 as i (id, account_id, thread_id, kind, title, details, owner_name, branch, due_on)
  values (p_id, v_me, p_thread_id, p_kind, btrim(p_title), btrim(coalesce(p_details, '')), btrim(coalesce(p_owner_name, '')),
    nullif(p_branch, ''), p_due_on)
  on conflict (id) do update set
    history = i.history || jsonb_build_object('at', now(), 'kind', i.kind, 'title', i.title, 'details', i.details,
      'owner_name', i.owner_name, 'branch', i.branch, 'due_on', i.due_on),
    kind = excluded.kind, title = excluded.title, details = excluded.details, owner_name = excluded.owner_name,
    branch = excluded.branch, due_on = excluded.due_on, updated_at = now()
  where i.account_id = v_me
    and (i.kind, i.title, i.details, i.owner_name, i.branch, i.due_on)
      is distinct from (excluded.kind, excluded.title, excluded.details, excluded.owner_name, excluded.branch, excluded.due_on);
  if not exists (select 1 from public.youssef_items_v1 i where i.id = p_id and i.account_id = v_me) then
    raise exception 'البند مش موجود' using errcode = 'P0002';
  end if;
end $$;

create or replace function public.youssef_item_status_v1(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  update public.youssef_items_v1 i set
    history = case when i.status = p_status then i.history else i.history || jsonb_build_object('at', now(), 'status', i.status) end,
    status = p_status, updated_at = now()
  where i.id = p_id and i.account_id = v_me;
  if not found then raise exception 'البند مش موجود' using errcode = 'P0002'; end if;
end $$;

-- يوم اتقفل، بس آخر رفع لفواتيره كان في نفس اليوم: الرقم غالبًا ناقص بقية اليوم.
create or replace function public.youssef_sales_upload_state_v1(p_day date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
begin
  perform public.youssef_actor_v1();
  return (select jsonb_agg(jsonb_build_object('branch', b.name, 'uploaded_at', u.at,
      'complete', u.at is not null and (u.at at time zone 'Africa/Cairo')::date > p_day))
    from (values ('فرع شكري'), ('فرع الشامي')) b(name)
    left join lateral (select max(s.created_at) at from public.sales_invoices s
      where s.branch = b.name and s.invoice_date >= p_day::timestamp at time zone 'UTC'
        and s.invoice_date < (p_day + 1)::timestamp at time zone 'UTC') u on true);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'youssef_threads_list_v1(text, boolean)', 'youssef_thread_open_v1(uuid)', 'youssef_thread_save_v1(uuid, text, jsonb, jsonb)',
    'youssef_thread_update_v1(uuid, text, boolean)', 'youssef_thread_delete_v1(uuid)', 'youssef_items_list_v1(boolean)',
    'youssef_item_save_v1(uuid, text, text, text, text, text, date, uuid)', 'youssef_item_status_v1(uuid, text)',
    'youssef_sales_upload_state_v1(date)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
