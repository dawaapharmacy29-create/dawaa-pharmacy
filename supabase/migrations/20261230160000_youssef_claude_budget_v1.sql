-- عداد صرف Claude ليوسف. المبالغ بالمايكرو دولار. نفس مفتاح الإيقاف بتاع يوسف بيوقف القناتين.
-- دفتر منفصل عن OpenAI لأن الفاتورة عند شركة تانية.
create table youssef_private.claude_ledger_v1 (
  request_key text primary key,
  bill_day date not null,
  booked_at timestamptz not null default clock_timestamp(),
  input_tokens integer, output_tokens integer, cache_write_tokens integer, cache_read_tokens integer,
  cost_micro integer not null default 9000 check (cost_micro >= 0),
  settled boolean not null default false
);
create index claude_ledger_day_v1 on youssef_private.claude_ledger_v1(bill_day);
alter table youssef_private.claude_ledger_v1 enable row level security;
revoke all on youssef_private.claude_ledger_v1 from public, anon, authenticated, service_role;

create function public.youssef_claude_meter_v1(
  p_op text, p_key text default null, p_input integer default null, p_output integer default null,
  p_cache_write integer default 0, p_cache_read integer default 0
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_hold constant integer := 9000;        -- أقصى تكلفة متوقعة لسؤال من ٣ نداءات
  c_month constant integer := 2000000;    -- 2 دولار في الشهر
  c_calls constant integer := 60;         -- سؤال في اليوم
  cfg youssef_private.ai_switch_v1%rowtype;
  d date; m date; n integer; month_spend bigint; cost integer; totals jsonb;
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
  if p_op = 'reserve' then
    if not cfg.enabled then return jsonb_build_object('result', 'paused'); end if;
    if exists (select 1 from youssef_private.claude_ledger_v1 where request_key = p_key) then
      return jsonb_build_object('result', 'duplicate');
    end if;
    select count(*) filter (where bill_day = d), coalesce(sum(cost_micro), 0) into n, month_spend
      from youssef_private.claude_ledger_v1 where bill_day between m and d;
    if n >= c_calls or month_spend + c_hold > c_month then return jsonb_build_object('result', 'limit'); end if;
    insert into youssef_private.claude_ledger_v1(request_key, bill_day) values (p_key, d);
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
    'month_calls', count(*)
  ) into totals from youssef_private.claude_ledger_v1 where bill_day between m and d;
  return totals || jsonb_build_object('result', 'ok', 'day', d, 'enabled', cfg.enabled,
    'month_cap', c_month, 'day_cap', c_calls);
end $$;
revoke all on function public.youssef_claude_meter_v1(text, text, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.youssef_claude_meter_v1(text, text, integer, integer, integer, integer) to service_role;
