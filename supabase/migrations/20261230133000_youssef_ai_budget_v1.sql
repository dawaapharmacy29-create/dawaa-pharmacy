-- Only closed, owner-bound traffic via the Edge service. All monetary values are
-- micro-USD. Unsettled calls keep their entire reservation, including on timeout.
create table youssef_private.ai_switch_v1 (
  singleton boolean primary key default true check (singleton),
  owner_id uuid not null,
  enabled boolean not null default true
);
insert into youssef_private.ai_switch_v1(owner_id)
values ((select id from public.staff_accounts where active and can_login and lower(btrim(role))='general_manager'));
create table youssef_private.ai_ledger_v1 (
  request_key text primary key,
  bill_day date not null,
  channel text not null check (channel in ('app','telegram')),
  booked_at timestamptz not null default clock_timestamp(),
  input_tokens integer, output_tokens integer,
  cost_micro integer not null default 1500 check(cost_micro>=0),
  settled boolean not null default false
);
create index ai_ledger_day_v1 on youssef_private.ai_ledger_v1(bill_day);
alter table youssef_private.ai_switch_v1 enable row level security;
alter table youssef_private.ai_ledger_v1 enable row level security;
revoke all on youssef_private.ai_switch_v1,youssef_private.ai_ledger_v1 from public,anon,authenticated,service_role;

-- A staff session must resolve to the single pinned manager. No IDs are returned.
create function public.youssef_ai_manager_v1() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.youssef_actor_v1();
begin
  return me is not null and me is not distinct from public.dawaa_session_account_id_v1()
    and exists(select 1 from youssef_private.ai_switch_v1 where owner_id=me);
end $$;
revoke all on function public.youssef_ai_manager_v1() from public,anon,authenticated;
grant execute on function public.youssef_ai_manager_v1() to anon,authenticated;

create function public.youssef_ai_meter_v1(
 p_op text, p_channel text default null, p_key text default null,
 p_input integer default null, p_output integer default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 cfg youssef_private.ai_switch_v1%rowtype;
 d date; m date; n integer; spend bigint; month_spend bigint;
 cost integer; result text := 'ok'; totals jsonb;
begin
 -- Serialize both clients, including simultaneous reservations and stop.
 select * into strict cfg from youssef_private.ai_switch_v1 where singleton for update;
 d := (clock_timestamp() at time zone 'Africa/Cairo')::date;
 m := date_trunc('month',d::timestamp)::date;
 if not exists(select 1 from public.staff_accounts where id=cfg.owner_id and active and can_login
   and lower(btrim(role))='general_manager') and p_op is distinct from 'settle' then
   return jsonb_build_object('result','disabled','enabled',false);
 end if;
 if p_op in ('reserve','settle') and (p_channel is null or p_channel not in ('app','telegram')
     or p_key is null or p_key !~ '^[a-f0-9]{64}$') then raise exception 'invalid request'; end if;
 if p_op='reserve' then
   if not cfg.enabled then return jsonb_build_object('result','paused'); end if;
   if exists(select 1 from youssef_private.ai_ledger_v1 where request_key=p_key) then
     return jsonb_build_object('result','duplicate');
   end if;
   select count(*) filter(where bill_day=d), coalesce(sum(cost_micro) filter(where bill_day=d),0),
          coalesce(sum(cost_micro),0) into n,spend,month_spend
     from youssef_private.ai_ledger_v1 where bill_day between m and d;
   if n>=20 or spend+1500>30000 or month_spend+1500>1000000 then
     return jsonb_build_object('result','limit');
   end if;
   insert into youssef_private.ai_ledger_v1(request_key,bill_day,channel) values(p_key,d,p_channel);
   return jsonb_build_object('result','reserved','day',d);
 elsif p_op='settle' then
   if p_input is null or p_output is null or p_input not between 1 and 1000000 or p_output not between 0 and 1000000
     then raise exception 'invalid usage'; end if;
   -- Standard Luna short text $0.10 / $0.50 per million. Round up, never assume a cache hit.
   cost := (p_input+5*p_output+9)/10;
   update youssef_private.ai_ledger_v1 set cost_micro=cost,input_tokens=p_input,output_tokens=p_output,settled=true
     where request_key=p_key and channel=p_channel and not settled;
   if not found then return jsonb_build_object('result','duplicate'); end if;
   if cost>1500 or p_input>11000 or p_output>800 then
     update youssef_private.ai_switch_v1 set enabled=false;
     cfg.enabled:=false;
   end if;
 elsif p_op in ('pause','resume') then
   update youssef_private.ai_switch_v1 set enabled=(p_op='resume') returning enabled into cfg.enabled;
 elsif p_op is distinct from 'status' then raise exception 'bad operation'; end if;
 select jsonb_build_object(
   'today',count(*) filter(where bill_day=d),
   'app',count(*) filter(where bill_day=d and channel='app'),
   'telegram',count(*) filter(where bill_day=d and channel='telegram'),
   'cost',coalesce(sum(cost_micro) filter(where bill_day=d and settled),0),
   'held',coalesce(sum(cost_micro) filter(where bill_day=d and not settled),0),
   'yesterday',count(*) filter(where bill_day=d-1),
   'yCost',coalesce(sum(cost_micro) filter(where bill_day=d-1 and settled),0),
   'yHeld',coalesce(sum(cost_micro) filter(where bill_day=d-1 and not settled),0),
   'monthly',coalesce(sum(cost_micro) filter(where bill_day>=m and settled),0),
   'mHeld',coalesce(sum(cost_micro) filter(where bill_day>=m and not settled),0),
   'monthCalls',count(*) filter(where bill_day>=m)
 ) into totals from youssef_private.ai_ledger_v1 where bill_day between least(d-1,m) and d;
 return totals || jsonb_build_object('result',result,'day',d,'enabled',cfg.enabled,'lastCost',cost);
end $$;
revoke all on function public.youssef_ai_meter_v1(text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.youssef_ai_meter_v1(text,text,text,integer,integer) to service_role;
