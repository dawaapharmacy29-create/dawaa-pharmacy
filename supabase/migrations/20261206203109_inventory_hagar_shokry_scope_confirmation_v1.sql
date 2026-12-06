-- Inventory-only branch confirmation; does not modify HR, payroll, or account access.
create table if not exists public.inventory_counter_scope_confirmations_v1 (
 staff_account_id uuid primary key references public.inventory_counters(staff_account_id),
 staff_id uuid not null references public.staff(id),
 branch_scope text not null check(branch_scope in ('shokry','elshamy')),
 hr_branch text not null,
 account_branch text not null,
 confirmed_on date not null,
 confirmed_at timestamptz not null default now(),
 note text not null
);
alter table public.inventory_counter_scope_confirmations_v1 enable row level security;
revoke all on public.inventory_counter_scope_confirmations_v1 from public,anon,authenticated;
-- Owner's explicit confirmation of Hagar in Shokry; exception ends automatically if either source branch changes.
do $$
declare n integer;
begin
 insert into public.inventory_counter_scope_confirmations_v1(staff_account_id,staff_id,branch_scope,hr_branch,account_branch,confirmed_on,note)
 select a.id,s.id,c.branch_scope,s.branch,a.branch,(now() at time zone 'Africa/Cairo')::date,'تأكيد الإدارة: هاجر أصبحت في شكري؛ يخص تكليفات الجرد فقط'
 from public.inventory_counters c join public.staff_accounts a on a.id=c.staff_account_id join public.staff s on s.id::text=a.staff_id
 where btrim(s.name)='هاجر' and c.branch_scope='shokry' and c.active and a.active and a.can_login and s.active and s.is_active
 and s.branch='المخزن' and a.branch='المخزن'
 on conflict(staff_account_id) do update set staff_id=excluded.staff_id,branch_scope=excluded.branch_scope,hr_branch=excluded.hr_branch,account_branch=excluded.account_branch,confirmed_on=excluded.confirmed_on,confirmed_at=now(),note=excluded.note;
 get diagnostics n=row_count;
 if n<>1 then raise exception 'expected one confirmed counter'; end if;
end $$;
CREATE OR REPLACE FUNCTION public.inventory_daily_counter_allowed_v1(p_account uuid, p_scope text, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
select exists(select 1 from public.inventory_counters c join public.staff_accounts a on a.id=c.staff_account_id
join public.staff s on s.id::text=a.staff_id
where c.staff_account_id=p_account and c.branch_scope=p_scope and c.active and a.active and a.can_login
and coalesce(s.active,false) and coalesce(s.is_active,false)
and lower(btrim(coalesce(s.status,''))) not in ('inactive','terminated','resigned','suspended','موقوف','غير نشط','ترك العمل','استقال')
and (p_scope='ALL' or (public.dawaa_customer_request_branch_key(s.branch)=p_scope and public.dawaa_customer_request_branch_key(a.branch)=p_scope)
or exists(select 1 from public.inventory_counter_scope_confirmations_v1 x
where x.staff_account_id=a.id and x.staff_id=s.id and x.branch_scope=p_scope
and x.hr_branch is not distinct from s.branch and x.account_branch is not distinct from a.branch
and x.confirmed_on<=p_day)
or exists(select 1 from public.staff_branch_coverage b where b.staff_id=s.id and b.active and b.start_date<=p_day and (b.end_date is null or b.end_date>=p_day) and public.dawaa_customer_request_branch_key(b.covering_branch)=p_scope)));
$function$
;
revoke all on function public.inventory_daily_counter_allowed_v1(uuid,text,date) from public,anon,authenticated;
