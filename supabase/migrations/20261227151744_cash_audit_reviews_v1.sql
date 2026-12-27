-- Management annotations only. Accountant imports replace their snapshots, so keep
-- evidence independently and revalidate it on every read. Never post to the book.
set local lock_timeout = '5s';
create schema cash_review_private;
revoke all on schema cash_review_private from public;
grant usage on schema cash_review_private to anon, authenticated;
create table public.cash_audit_reviews (
  id uuid primary key,
  vault text not null check (vault in ('shamy','shokry')),
  subject jsonb not null,
  day date not null,
  kind text not null,
  peer jsonb,
  peer_day date,
  entry_id text,
  entry_day date,
  evidence jsonb,
  cents bigint not null check (cents between 0 and 9007199254740991),
  note text not null check (char_length(btrim(note)) between 1 and 500),
  actor uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  voided_by uuid,
  voided_at timestamptz,
  check ((cents = 0 and entry_id is null and evidence is null and peer is null)
      or (cents > 0 and entry_id is not null and entry_day is not null and evidence is not null))
);
create index cash_reviews_day on public.cash_audit_reviews(day,vault,kind);
create index cash_reviews_peer on public.cash_audit_reviews(peer_day,vault,kind) where peer_day is not null;
create index cash_reviews_ledger on public.cash_audit_reviews(entry_id) where voided_at is null;
create index cash_reviews_evidence_date on public.cash_audit_reviews(entry_day);
alter table public.cash_audit_reviews enable row level security;
create policy cash_reviews_no_direct_access on public.cash_audit_reviews
  as restrictive for all to anon,authenticated using(false) with check(false);
revoke all on public.cash_audit_reviews from public, anon, authenticated;

create function cash_review_private.cash_review_evidence_v1(t public.accountant_transactions)
returns jsonb language sql stable strict set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('id',t.base44_id,'vault',t.vault_code,'date',t.tx_date,
    'direction',t.direction,'cents',round(t.amount*100),'classification',t.classification,
    'category',t.category_name,'description',t.description)
$$;
revoke all on function cash_review_private.cash_review_evidence_v1(public.accountant_transactions) from public,anon,authenticated;

create function cash_review_private.get_cash_audit_reviews_v1(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare result jsonb; who uuid := public.purchase_review_actor_v1();
begin
  if exists(select 1 from public.accountant_report_vault_only_v1 o where o.staff_account_id=who)
    or public.dawaa_current_actor_can(array['view_purchases']) is not true then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if p_from is null or p_to is null or p_from>p_to or p_to-p_from>365 then
    raise exception 'invalid_period';
  end if;
  -- Include reservations for entries in this period even if allocated to an earlier shift.
  with bounded as materialized (
    select r.* from public.cash_audit_reviews r
    where r.day between p_from and p_to or r.peer_day between p_from and p_to
       or (r.voided_at is null and r.entry_day between p_from and p_to)
    limit 10001
  )
  select jsonb_build_object('reviews',coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'vault',r.vault,'subject',r.subject,'peer',r.peer,'entry',r.evidence,
    'cents',r.cents,'note',r.note,'actor',coalesce(a.name,'الإدارة'),'created',r.created_at,
    'voided',r.voided_at,'voidedBy',b.name,
    'valid',case when r.cents=0 then true else coalesce(v.is_active and t.tx_date>=v.opening_date
      and not t.is_offset_pair and cash_review_private.cash_review_evidence_v1(t)=r.evidence,false) end
  ) order by r.created_at desc,r.id),'[]'::jsonb)) into result
  from bounded r left join public.accountant_transactions t on t.base44_id=r.entry_id
    left join public.accountant_vaults v on v.code=t.vault_code
    left join public.staff_accounts a on a.id=r.actor
    left join public.staff_accounts b on b.id=r.voided_by;
  if jsonb_array_length(result->'reviews')>10000 then raise exception 'shorter_period_required'; end if;
  return result;
end $$;

-- The signed discrepancies and their source versions are reviewed snapshots from
-- dailyCashAudit, not a second calculation of handovers or an adjustment to sales.
create function cash_review_private.save_cash_audit_review_v1(p_action jsonb)
returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  who uuid := public.purchase_review_actor_v1();
  rid uuid := (p_action->>'id')::uuid;
  branch text := p_action->>'vault';
  item jsonb := p_action->'subject';
  counterpart jsonb := nullif(p_action->'peer','null'::jsonb);
  evidence jsonb := nullif(p_action->'entry','null'::jsonb);
  n bigint := (p_action->>'cents')::bigint;
  reason text := btrim(p_action->>'note');
  today date := (now() at time zone 'Africa/Cairo')::date;
  target jsonb;
  d date;
  k text;
  signed_gap bigint;
  used numeric;
  stale boolean;
  tx public.accountant_transactions%rowtype;
  seen jsonb;
begin
  if exists(select 1 from public.accountant_report_vault_only_v1 o where o.staff_account_id=who)
    or public.dawaa_current_actor_can(array['view_purchases']) is not true
     or public.dawaa_current_actor_can(array['manage_purchases']) is not true then
    raise exception 'not_authorized' using errcode='42501';
  end if;
  if rid is null or branch is null or branch not in ('shamy','shokry') then raise exception 'bad_review'; end if;
  -- All allocations and reversals of one vault serialize, including split deposits.
  perform pg_advisory_xact_lock(271226,case branch when 'shamy' then 1 else 2 end);
  if p_action->>'op'='void' then
    update public.cash_audit_reviews set voided_at=clock_timestamp(),voided_by=who
      where id=rid and vault=branch and voided_at is null;
    if not found then raise exception 'review_conflict'; end if;
    return rid;
  end if;
  if p_action->>'op' is distinct from 'add' or coalesce(jsonb_typeof(item),'')<>'object' or n is null or n<0
     or reason is null or char_length(reason) not between 1 and 500
     or (n=0 and (evidence is not null or counterpart is not null)) then raise exception 'bad_review'; end if;
  if n>0 then
    select t.* into tx from public.accountant_transactions t
    join public.accountant_vaults v on v.code=t.vault_code and v.is_active and t.tx_date>=v.opening_date
    where t.base44_id=evidence->>'id' and t.vault_code=branch and t.tx_date<=today
      and not t.is_offset_pair and t.amount>0 and t.amount=round(t.amount,2) for share of t,v;
    if not found or cash_review_private.cash_review_evidence_v1(tx) is distinct from evidence then raise exception 'entry_changed'; end if;
    select coalesce(sum(r.cents),0),bool_or(r.evidence<>(p_action->'entry'))
      into used,stale from public.cash_audit_reviews r
      where r.entry_id=tx.base44_id and r.voided_at is null;
    if stale or used+n>round(tx.amount*100) then raise exception 'entry_used'; end if;
  end if;
  if counterpart is not null and (tx.direction is distinct from 'in'
    or counterpart->>'kind' is distinct from item->>'kind'
    or (item->>'kind') not in ('wallet','insta','card','cash')
    or (item->>'gap')::bigint<=0 or (counterpart->>'gap')::bigint>=0
    or (counterpart->>'date')::date is distinct from tx.tx_date
    or (item->>'date')::date=tx.tx_date) then raise exception 'bad_pair'; end if;
  for target in select value from jsonb_array_elements(jsonb_build_array(item,counterpart)) where value <> 'null'::jsonb loop
    d := (target->>'date')::date;
    k := target->>'kind';
    signed_gap := (target->>'gap')::bigint;
    if d is null or d>today or k is null or k not in ('wallet','insta','card','cash','other','invoices','drawer','check')
       or signed_gap is null or abs(signed_gap)>9007199254740991
       or (target->>'date')<>to_char(d,'YYYY-MM-DD')
       or jsonb_typeof(target->'gap') is distinct from 'number'
       or jsonb_typeof(target->'basis') is distinct from 'string' or octet_length(target::text)>65536
       or coalesce(char_length(target->>'basis'),0) not between 1 and 32000
       or (n>0 and (k='check' or abs(tx.tx_date-d)>365 or signed_gap=0)) then raise exception 'bad_review'; end if;
    select coalesce(sum(r.cents),0),bool_or(r.cents>0 and
        (case when r.day=d then r.subject else r.peer end)<>target),
        coalesce(jsonb_agg(r.id order by r.id),'[]'::jsonb)
      into used,stale,seen from public.cash_audit_reviews r
      where r.vault=branch and r.kind=k and (r.day=d or r.peer_day=d) and r.voided_at is null;
    if seen is distinct from (case when target=item then p_action->'seen' else p_action->'peerSeen' end)
       or (n>0 and (stale or used+n>abs(signed_gap))) then raise exception 'review_conflict'; end if;
  end loop;
  insert into public.cash_audit_reviews(id,vault,subject,day,kind,peer,peer_day,entry_id,entry_day,evidence,cents,note,actor)
    values(rid,branch,item,(item->>'date')::date,item->>'kind',counterpart,(counterpart->>'date')::date,
      tx.base44_id,tx.tx_date,evidence,n,reason,who);
  return rid;
end $$;
revoke all on function cash_review_private.get_cash_audit_reviews_v1(date,date) from public,anon,authenticated;
revoke all on function cash_review_private.save_cash_audit_review_v1(jsonb) from public,anon,authenticated;
grant execute on function cash_review_private.get_cash_audit_reviews_v1(date,date) to anon,authenticated;
grant execute on function cash_review_private.save_cash_audit_review_v1(jsonb) to anon,authenticated;

-- PostgREST exposes only the invoker wrappers. Both private functions require the
-- project's verified staff session, including for authenticated Supabase users.
create function public.get_cash_audit_reviews_v1(p_from date,p_to date) returns jsonb
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select cash_review_private.get_cash_audit_reviews_v1(p_from,p_to)
$$;
create function public.save_cash_audit_review_v1(p_action jsonb) returns uuid
language sql security invoker set search_path=pg_catalog,pg_temp as $$
 select cash_review_private.save_cash_audit_review_v1(p_action)
$$;
revoke all on function public.get_cash_audit_reviews_v1(date,date) from public,anon,authenticated;
revoke all on function public.save_cash_audit_review_v1(jsonb) from public,anon,authenticated;
grant execute on function public.get_cash_audit_reviews_v1(date,date) to anon,authenticated;
grant execute on function public.save_cash_audit_review_v1(jsonb) to anon,authenticated;
notify pgrst, 'reload schema';
