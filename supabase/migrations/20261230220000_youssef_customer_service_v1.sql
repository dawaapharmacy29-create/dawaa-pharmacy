-- يوسف لمسئولة خدمة العملاء (صاحب الصيدلية 2026-12-30).
-- محادثاتها لوحدها ومحادثات المدير لوحدها. المدير بيقرا محادثاتها، وهي مابتشوفش حاجة من عنده.
-- مهام يوسف وقراراته وأرقام المبيعات فاضلين على youssef_actor_v1، يعني للمدير العام بس.
-- الحساب المسموح هو المسئولة المسجلة في إعدادات مهام خدمة العملاء، ولازم تكون لسه معاها الصلاحية.

create or replace function public.youssef_is_cs_lead_v1()
returns boolean language sql stable security definer set search_path = public, pg_catalog
as $$
  select exists (
    select 1 from public.staff_accounts a
    join public.customer_service_daily_task_settings s on s.id = 1 and s.lead_staff_account_id = a.id::text
    where a.id = public.dawaa_current_staff_account_id_strict()
      and coalesce(a.active, false) and coalesce(a.can_login, false)
      and lower(btrim(coalesce(a.role, ''))) <> 'general_manager'
      and public.dawaa_jsonb_has_true_any(public.get_user_permissions(a.id), array['customer_service_daily_tasks_manage']));
$$;
revoke all on function public.youssef_is_cs_lead_v1() from public, anon, authenticated;

-- صاحب المحادثة: المدير العام أو مسئولة خدمة العملاء، وكل واحد على محادثاته بس.
create or replace function public.youssef_chat_actor_v1()
returns uuid language plpgsql stable security definer set search_path = public, pg_catalog
as $$
begin
  if public.youssef_is_cs_lead_v1() then return public.dawaa_current_staff_account_id_strict(); end if;
  return public.youssef_actor_v1();
end $$;
revoke all on function public.youssef_chat_actor_v1() from public, anon, authenticated;

-- السيرفر بيسأل مين اللي بيكلم Claude، ومابيصدقش أي حاجة جاية من المتصفح.
create or replace function public.youssef_ai_scope_v1()
returns text language sql stable security definer set search_path = public, pg_catalog
as $$
  -- الترتيب مهم: فحص المدير بيرفض أي حساب تاني بخطأ.
  select case when public.youssef_is_cs_lead_v1() then 'customer_service'
    when public.youssef_ai_manager_v1() then 'manager' end;
$$;

create or replace function public.youssef_threads_list_v1(p_search text default null, p_archived boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare
  v_me uuid := public.youssef_chat_actor_v1();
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
  v_me uuid := public.youssef_chat_actor_v1();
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
declare v_me uuid := public.youssef_chat_actor_v1();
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
declare v_me uuid := public.youssef_chat_actor_v1();
begin
  update public.youssef_threads_v1 t set
    title = coalesce(nullif(left(btrim(coalesce(p_title, '')), 120), ''), t.title),
    archived = coalesce(p_archived, t.archived)
  where t.id = p_id and t.account_id = v_me;
  if not found then raise exception 'المحادثة مش موجودة' using errcode = 'P0002'; end if;
end $$;

-- المسح النهائي (youssef_thread_delete_v1) فاضل للمدير بس، عشان المحادثة ماتختفيش من عنده. هي بتأرشف.

-- قراءة بس: مفيش تعديل ولا رد ولا مسح من هنا.
create or replace function public.youssef_team_threads_v1(p_search text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform public.youssef_actor_v1();
  if length(v_q) > 100 then raise exception 'كلمة البحث طويلة' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
      select t.id, a.name as person, t.title, t.archived, t.created_at, t.updated_at,
        (select count(*) from public.youssef_messages_v1 m where m.thread_id = t.id) messages,
        (select left(m.body, 140) from public.youssef_messages_v1 m where m.thread_id = t.id and m.role = 'owner' order by m.seq desc limit 1) preview
      from public.youssef_threads_v1 t join public.staff_accounts a on a.id = t.account_id
      where lower(btrim(coalesce(a.role, ''))) <> 'general_manager'
        and (v_q is null or strpos(lower(t.title), lower(v_q)) > 0
          or exists (select 1 from public.youssef_messages_v1 m where m.thread_id = t.id and strpos(lower(m.body), lower(v_q)) > 0))
      order by t.updated_at desc limit 60
    ) x), '[]'::jsonb);
end $$;

create or replace function public.youssef_team_thread_v1(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog
as $$
declare v_out jsonb;
begin
  perform public.youssef_actor_v1();
  select jsonb_build_object('id', t.id, 'person', a.name, 'title', t.title, 'archived', t.archived,
    'total', (select count(*) from public.youssef_messages_v1 m where m.thread_id = t.id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'body', m.body,
        'extra', m.extra, 'created_at', m.created_at) order by m.seq)
      from (select * from public.youssef_messages_v1 where thread_id = t.id order by seq desc limit 200) m), '[]'::jsonb))
  into v_out from public.youssef_threads_v1 t join public.staff_accounts a on a.id = t.account_id
  where t.id = p_id and lower(btrim(coalesce(a.role, ''))) <> 'general_manager';
  if v_out is null then raise exception 'المحادثة مش موجودة' using errcode = 'P0002'; end if;
  return v_out;
end $$;

do $$
declare f text;
begin
  foreach f in array array['youssef_ai_scope_v1()', 'youssef_team_threads_v1(text)', 'youssef_team_thread_v1(uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;

-- عداد Claude: نفس الدفتر ونفس الـ 2 دولار، وجوه منهم نصيب محدود لخدمة العملاء عشان مايخلصش على المدير.
alter table youssef_private.claude_ledger_v1 add column if not exists scope text not null default 'manager'
  check (scope in ('manager', 'customer_service'));
drop function public.youssef_claude_meter_v1(text, text, integer, integer, integer, integer);
create function public.youssef_claude_meter_v1(
  p_op text, p_key text default null, p_input integer default null, p_output integer default null,
  p_cache_write integer default 0, p_cache_read integer default 0, p_scope text default 'manager'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_hold constant integer := 9000;        -- أقصى تكلفة متوقعة لسؤال من ٣ نداءات
  c_month constant integer := 2000000;    -- 2 دولار في الشهر
  c_calls constant integer := 60;         -- سؤال في اليوم
  c_cs_calls constant integer := 20;      -- منهم لخدمة العملاء
  c_cs_month constant integer := 700000;  -- 0.70 دولار من الـ 2
  cfg youssef_private.ai_switch_v1%rowtype;
  d date; m date; n integer; month_spend bigint; cs_n integer; cs_spend bigint; cost integer; totals jsonb;
begin
  -- قفل واحد عشان سؤالين في نفس اللحظة مايعدوش الحد.
  select * into strict cfg from youssef_private.ai_switch_v1 where singleton for update;
  d := (clock_timestamp() at time zone 'Africa/Cairo')::date;
  m := date_trunc('month', d::timestamp)::date;
  if p_op is distinct from 'settle' and not exists (
    select 1 from public.staff_accounts where id = cfg.owner_id and active and can_login
      and lower(btrim(role)) = 'general_manager') then
    return jsonb_build_object('result', 'disabled', 'enabled', false);
  end if;
  if p_op in ('reserve', 'settle') and (p_key is null or p_key !~ '^[a-f0-9]{64}$') then
    raise exception 'invalid request';
  end if;
  if p_scope is null or p_scope not in ('manager', 'customer_service')
    or (p_scope <> 'manager' and p_op not in ('reserve', 'settle')) then raise exception 'bad scope'; end if;
  if p_op = 'reserve' then
    if not cfg.enabled then return jsonb_build_object('result', 'paused'); end if;
    if exists (select 1 from youssef_private.claude_ledger_v1 where request_key = p_key) then
      return jsonb_build_object('result', 'duplicate');
    end if;
    select count(*) filter (where bill_day = d), coalesce(sum(cost_micro), 0),
        count(*) filter (where bill_day = d and scope = 'customer_service'),
        coalesce(sum(cost_micro) filter (where scope = 'customer_service'), 0)
      into n, month_spend, cs_n, cs_spend
      from youssef_private.claude_ledger_v1 where bill_day between m and d;
    if n >= c_calls or month_spend + c_hold > c_month then return jsonb_build_object('result', 'limit'); end if;
    if p_scope = 'customer_service' and (cs_n >= c_cs_calls or cs_spend + c_hold > c_cs_month) then
      return jsonb_build_object('result', 'limit');
    end if;
    insert into youssef_private.claude_ledger_v1(request_key, bill_day, scope) values (p_key, d, p_scope);
    return jsonb_build_object('result', 'reserved');
  elsif p_op = 'settle' then
    if p_input is null or p_output is null or p_input not between 0 and 1000000 or p_output not between 1 and 1000000
      or p_cache_write is null or p_cache_write not between 0 and 1000000
      or p_cache_read is null or p_cache_read not between 0 and 1000000 then raise exception 'invalid usage'; end if;
    -- Haiku 5.5 لكل مليون: إدخال 0.10، إخراج 0.50، كتابة كاش 0.125، قراءة كاش 0.01. التقريب لفوق.
    cost := ceil(p_input * 0.1 + p_output * 0.5 + p_cache_write * 0.125 + p_cache_read * 0.01);
    update youssef_private.claude_ledger_v1 set cost_micro = cost, input_tokens = p_input, output_tokens = p_output,
      cache_write_tokens = p_cache_write, cache_read_tokens = p_cache_read, settled = true
      where request_key = p_key and not settled;
    if not found then return jsonb_build_object('result', 'duplicate'); end if;
    -- سؤال أغلى من المتوقع معناه إن الحساب غلط، فنقف ونراجع.
    if cost > c_hold then
      update youssef_private.ai_switch_v1 set enabled = false;
      cfg.enabled := false;
    end if;
  elsif p_op in ('pause', 'resume') then
    update youssef_private.ai_switch_v1 set enabled = (p_op = 'resume') returning enabled into cfg.enabled;
  elsif p_op is distinct from 'status' then raise exception 'bad operation';
  end if;
  select jsonb_build_object(
    'today', count(*) filter (where bill_day = d),
    'cost', coalesce(sum(cost_micro) filter (where bill_day = d and settled), 0),
    'held', coalesce(sum(cost_micro) filter (where bill_day = d and not settled), 0),
    'monthly', coalesce(sum(cost_micro) filter (where settled), 0),
    'month_held', coalesce(sum(cost_micro) filter (where not settled), 0),
    'month_calls', count(*),
    'cs_today', count(*) filter (where bill_day = d and scope = 'customer_service')
  ) into totals from youssef_private.claude_ledger_v1 where bill_day between m and d;
  return totals || jsonb_build_object('result', 'ok', 'day', d, 'enabled', cfg.enabled,
    'month_cap', c_month, 'day_cap', c_calls, 'cs_cap', c_cs_calls);
end $$;
revoke all on function public.youssef_claude_meter_v1(text, text, integer, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.youssef_claude_meter_v1(text, text, integer, integer, integer, integer, text) to service_role;
