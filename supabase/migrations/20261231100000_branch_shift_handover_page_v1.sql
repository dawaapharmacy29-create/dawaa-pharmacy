-- «تسليم الشيفت» for each branch (owner, 2026-12-30): the Base44 app stopped on 2026-12-29, so the doctors
-- hand the shift over here, from one shared account per branch that opens this page and nothing else.
-- Handovers stay in shift_handovers (one source for the owner's page, the coverage and the cash audit);
-- rows typed here have source = 'app'. Nothing in this file deducts money from anyone.

alter table public.shift_handovers
  add column if not exists source text not null default 'base44',
  add column if not exists checklist jsonb,
  add column if not exists submitted_account_id uuid,
  add column if not exists received_by text,
  add column if not exists received_by_staff_id uuid,
  add column if not exists received_at timestamptz,
  add column if not exists receive_note text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text;

create unique index if not exists shift_handovers_app_slot_key
  on public.shift_handovers (branch, shift_date, shift_type) where source = 'app' and not is_archived;

-- The two shared accounts and the branch each one is locked to.
create table if not exists public.branch_shift_accounts_v1 (
  staff_account_id uuid primary key references public.staff_accounts(id) on delete cascade,
  branch text not null unique check (branch in ('فرع شكري', 'فرع الشامي'))
);
alter table public.branch_shift_accounts_v1 enable row level security;
revoke all on public.branch_shift_accounts_v1 from public, anon, authenticated;

-- Targets by cycle. branch_sales_targets holds one row per branch without a cycle and December's payroll still
-- reads it, so January's approved targets live here; a cycle with no row falls back to branch_sales_targets.
create table if not exists public.branch_shift_page_targets_v1 (
  cycle_start date not null check (extract(day from cycle_start) = 26),
  branch text not null check (branch in ('فرع شكري', 'فرع الشامي')),
  sales_target numeric not null check (sales_target > 0),
  primary key (cycle_start, branch)
);
alter table public.branch_shift_page_targets_v1 enable row level security;
revoke all on public.branch_shift_page_targets_v1 from public, anon, authenticated;
insert into public.branch_shift_page_targets_v1 (cycle_start, branch, sales_target) values
  ('2026-12-26', 'فرع شكري', 1750000),
  ('2026-12-26', 'فرع الشامي', 1250000)
on conflict do nothing;

-- No password: nobody can sign in until the owner sets the PIN from «حسابات الفريق». The accounts are not
-- employees, so staff_id is their own id and matches no row of staff (payroll and attendance read staff).
insert into public.staff_accounts (id, username, staff_id, staff_name, name, role, staff_role, role_label, branch,
  job_title, active, is_active, can_login, visible_in_admin, must_change_password, permissions, password_status)
values
  ('b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a01', 'shokry', 'b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a01', 'تسليم شيفت شكري',
   'تسليم شيفت شكري', 'branch_shift', 'حساب فرع', 'حساب فرع', 'فرع شكري', 'حساب تسليم الشيفت', true, true, true, true, false, '{}', 'لم تُحدد'),
  ('b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a02', 'shami', 'b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a02', 'تسليم شيفت الشامي',
   'تسليم شيفت الشامي', 'branch_shift', 'حساب فرع', 'حساب فرع', 'فرع الشامي', 'حساب تسليم الشيفت', true, true, true, true, false, '{}', 'لم تُحدد')
on conflict do nothing;
insert into public.branch_shift_accounts_v1 (staff_account_id, branch) values
  ('b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a01', 'فرع شكري'),
  ('b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a02', 'فرع الشامي')
on conflict do nothing;

-- The branch the caller may work on: a shared account gets its own whatever it asks for, the owner any branch.
create or replace function public.branch_shift_scope_v1(p_branch text)
returns text language plpgsql stable security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_actor uuid := public.dawaa_current_staff_account_id_strict();
  v_branch text;
begin
  if v_actor is null then raise exception 'not_authorized' using errcode = '42501'; end if;
  select b.branch into v_branch from public.branch_shift_accounts_v1 b where b.staff_account_id = v_actor;
  if v_branch is not null then return v_branch; end if;
  if exists (select 1 from public.staff_accounts sa where sa.id = v_actor
              and lower(btrim(coalesce(sa.role, ''))) in ('general_manager', 'admin'))
     and p_branch in ('فرع شكري', 'فرع الشامي') then
    return p_branch;
  end if;
  raise exception 'not_authorized' using errcode = '42501';
end;
$function$;

-- Who can hand over or receive in a branch: its doctors, and whoever closed a shift there in the last 60 days.
create or replace function public.branch_shift_people_v1(p_branch text)
returns table(staff_id uuid, name text) language sql stable security definer set search_path to 'public', 'pg_catalog'
as $function$
  select s.id, btrim(s.name)
  from public.staff s
  where coalesce(s.active, s.is_active, true) and s.name not like '%سجل مكرر%'
    and ((s.branch = p_branch and (s.role = 'pharmacist' or exists (
            select 1 from public.staff_accounts a where a.staff_id = s.id::text and a.role = 'pharmacist')))
      or exists (select 1 from public.shift_handovers h
                  where h.submitted_by_staff_id = s.id and h.branch = p_branch
                    and h.shift_date >= current_date - 60))
  order by 2;
$function$;

create or replace function public.get_branch_shift_page_v1(p_branch text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_branch text := public.branch_shift_scope_v1(p_branch);
  v_names text[] := array[v_branch, replace(v_branch, 'فرع ', '')];
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_start date := (date_trunc('month', v_today - 25) + interval '25 days')::date;
  v_end date := (v_start + interval '1 month - 1 day')::date;
  v_prev date := (v_start - interval '1 month')::date;
  v_sales jsonb;
  v_prev_avg numeric;
begin
  with days as (
    select i.invoice_date::date as day, count(*) as n,
           sum(coalesce(nullif(i.net_total, 0), nullif(i.net_amount, 0), nullif(i.discounted_amount, 0),
                        nullif(i.total_amount, 0), nullif(i.amount, 0), 0)) as total,
           max(i.created_at) as added
    from public.dawaa_sales_invoices_dashboard_v1 i
    where i.branch = any(v_names) and i.invoice_date >= v_start and i.invoice_date < v_end + 1
    group by 1)
  select jsonb_build_object('total', round(coalesce(sum(total), 0)), 'invoices', coalesce(sum(n), 0),
           'last_day', max(day), 'updated_at', max(added),
           'days', coalesce(jsonb_agg(jsonb_build_object('day', day, 'total', round(total), 'invoices', n) order by day), '[]'))
    into v_sales from days;

  select round(sum(coalesce(nullif(i.net_total, 0), nullif(i.net_amount, 0), nullif(i.discounted_amount, 0),
                            nullif(i.total_amount, 0), nullif(i.amount, 0), 0)) / nullif(count(*), 0))
    into v_prev_avg
  from public.dawaa_sales_invoices_dashboard_v1 i
  where i.branch = any(v_names) and i.invoice_date >= v_prev and i.invoice_date < v_start;

  return jsonb_build_object(
    'branch', v_branch, 'today', v_today, 'cycle_start', v_start, 'cycle_end', v_end,
    'sales_target', coalesce(
      (select t.sales_target from public.branch_shift_page_targets_v1 t where t.branch = v_branch and t.cycle_start = v_start),
      (select t.target_amount from public.branch_sales_targets t where t.active and t.branch_name = any(v_names)
        order by t.updated_at desc limit 1)),
    'sales', v_sales,
    'previous_average', v_prev_avg,
    'followups', (select jsonb_build_object('count', count(*) filter (where l.request_day >= v_start), 'last_day', max(l.request_day))
                    from public.doctor_followup_request_log_v1 l where l.branch = v_branch and l.request_day >= v_prev),
    'losses', (select jsonb_build_object('stock_shortage', l.stock_shortage, 'expired_value', l.expired_value, 'entered_at', l.entered_at)
                 from public.branch_cycle_losses_v1 l where l.cycle_start = v_start
                  and l.branch_key = case v_branch when 'فرع شكري' then 'shokry' else 'elshamy' end),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.staff_id, 'name', p.name)), '[]') from public.branch_shift_people_v1(v_branch) p),
    'handovers', (select coalesce(jsonb_agg(to_jsonb(x) order by x.recorded_at desc), '[]') from (
        select h.id, h.source, h.shift_type, h.shift_date, h.submitted_by, h.submitted_by_staff_id, h.recorded_at,
               h.total_sales, h.total_expenses, h.cash_sales, h.cash_handover, h.notes, h.checklist,
               h.received_by, h.received_at, h.receive_note
        from public.shift_handovers h
        where h.branch = v_branch and not h.is_archived and h.shift_date >= v_today - 4) x));
end;
$function$;

create or replace function public.submit_branch_shift_v1(p_branch text, p_shift jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_branch text := public.branch_shift_scope_v1(p_branch);
  v_actor uuid := public.dawaa_current_staff_account_id_strict();
  v_shared boolean := exists (select 1 from public.branch_shift_accounts_v1 b where b.staff_account_id = v_actor);
  v_type text := p_shift->>'shift_type';
  v_date date;
  v_staff uuid;
  v_name text;
  v_amounts numeric[];
  v_total numeric;
  v_expenses jsonb := coalesce(p_shift->'expenses', '[]'::jsonb);
  v_spent numeric;
  v_opens timestamptz;
  v_id uuid;
begin
  if v_type is null or v_type not in ('ليلي', 'صباحي', 'مسائي') then raise exception 'invalid_shift'; end if;
  begin
    v_date := (p_shift->>'shift_date')::date;
    v_staff := (p_shift->>'staff_id')::uuid;
    v_amounts := array[(p_shift->>'cash')::numeric, (p_shift->>'visa')::numeric, (p_shift->>'insta')::numeric,
                       (p_shift->>'vodafone')::numeric, (p_shift->>'other')::numeric];
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'invalid_amount';
  end;
  if v_date is null then raise exception 'invalid_shift'; end if;
  if exists (select 1 from unnest(v_amounts) a where a is null or a = 'NaN' or a < 0 or a > 1000000) then
    raise exception 'invalid_amount';
  end if;

  select p.name into v_name from public.branch_shift_people_v1(v_branch) p where p.staff_id = v_staff;
  if v_name is null then raise exception 'invalid_person'; end if;

  -- A shift opens for handover near its end, and stays open three days (45 for the owner, to fill old gaps).
  v_opens := (v_date::timestamp + make_interval(hours => case v_type when 'ليلي' then 5 when 'صباحي' then 13 else 20 end))
             at time zone 'Africa/Cairo';
  if now() < v_opens then raise exception 'too_early'; end if;
  if v_opens < now() - make_interval(days => case when v_shared then 3 else 45 end) then raise exception 'too_old'; end if;

  if jsonb_typeof(v_expenses) <> 'array' or jsonb_array_length(v_expenses) > 30 then raise exception 'invalid_expense'; end if;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('category', btrim(e->>'category'), 'description', left(btrim(coalesce(e->>'description', '')), 200),
             'amount', (e->>'amount')::numeric, 'payment_source', 'cash')), '[]'),
           coalesce(sum((e->>'amount')::numeric), 0)
      into v_expenses, v_spent
    from jsonb_array_elements(v_expenses) e;
  exception when invalid_text_representation then raise exception 'invalid_expense';
  end;
  if exists (select 1 from jsonb_array_elements(v_expenses) e
              where e->>'amount' is null or (e->>'amount')::numeric = 'NaN' or (e->>'amount')::numeric <= 0
                 or coalesce(e->>'category', '') not in ('سلف', 'مشتريات', 'أخرى') or e->>'description' = '') then
    raise exception 'invalid_expense';
  end if;
  if v_spent > v_amounts[1] then raise exception 'expenses_over_cash'; end if;

  if jsonb_typeof(p_shift->'checklist') is distinct from 'object'
     or exists (select 1 from unnest(array['devices', 'scanner', 'shelves', 'cash_recorded']) k
                 where jsonb_typeof(p_shift->'checklist'->k) is distinct from 'boolean') then
    raise exception 'invalid_checklist';
  end if;

  -- An evening Base44 saved on the new day after midnight belongs to the day before (readHandovers).
  if exists (select 1 from public.shift_handovers h
              where h.branch = v_branch and h.shift_date = v_date and h.shift_type = v_type and not h.is_archived
                and not (h.source <> 'app' and h.shift_type = 'مسائي'
                         and (h.recorded_at at time zone 'Africa/Cairo')::date = h.shift_date
                         and extract(hour from h.recorded_at at time zone 'Africa/Cairo') < 20)) then
    raise exception 'already_submitted';
  end if;

  select sum(a) into v_total from unnest(v_amounts) a;
  begin
    insert into public.shift_handovers (source, branch, shift_type, shift_date, calculation_date, submitted_by,
      submitted_by_staff_id, submitted_account_id, total_sales, total_expenses, net_amount, expenses, status, recorded_at,
      cash_sales, visa_sales, insta_sales, vodafone_sales, other_sales, cash_handover, cash_variance, notes, checklist, is_archived)
    values ('app', v_branch, v_type, v_date, v_date, v_name, v_staff, v_actor, v_total, v_spent, v_total - v_spent,
      v_expenses, 'مؤكد', now(), v_amounts[1], v_amounts[2], v_amounts[3], v_amounts[4], v_amounts[5],
      v_amounts[1] - v_spent, 0, nullif(left(btrim(coalesce(p_shift->>'notes', '')), 1000), ''),
      jsonb_build_object('devices', p_shift->'checklist'->'devices', 'scanner', p_shift->'checklist'->'scanner',
        'shelves', p_shift->'checklist'->'shelves', 'cash_recorded', p_shift->'checklist'->'cash_recorded'), false)
    returning id into v_id;
  exception when unique_violation then raise exception 'already_submitted';
  end;
  return jsonb_build_object('id', v_id);
end;
$function$;

create or replace function public.receive_branch_shift_v1(p_handover_id uuid, p_staff_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  h public.shift_handovers;
  v_name text;
begin
  select * into h from public.shift_handovers where id = p_handover_id for update;
  -- Same answer for another branch's handover and a missing one.
  if h.id is null or h.source <> 'app' or h.is_archived
     or public.branch_shift_scope_v1(h.branch) <> h.branch then raise exception 'not_found'; end if;
  if h.received_at is not null then raise exception 'already_received'; end if;
  if h.submitted_by_staff_id = p_staff_id then raise exception 'same_person'; end if;
  select p.name into v_name from public.branch_shift_people_v1(h.branch) p where p.staff_id = p_staff_id;
  if v_name is null then raise exception 'invalid_person'; end if;
  update public.shift_handovers set received_by = v_name, received_by_staff_id = p_staff_id, received_at = now(),
         receive_note = nullif(left(btrim(coalesce(p_note, '')), 1000), '')
   where id = h.id;
end;
$function$;

-- A typing mistake: withdraw the handover before the next doctor confirms it, within three hours. The row stays.
create or replace function public.cancel_branch_shift_v1(p_handover_id uuid, p_reason text)
returns void language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  h public.shift_handovers;
begin
  select * into h from public.shift_handovers where id = p_handover_id for update;
  if h.id is null or h.source <> 'app' or h.is_archived
     or public.branch_shift_scope_v1(h.branch) <> h.branch then raise exception 'not_found'; end if;
  if h.received_at is not null then raise exception 'already_received'; end if;
  if h.recorded_at < now() - interval '3 hours' then raise exception 'too_old'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  update public.shift_handovers set is_archived = true, cancelled_at = now(), cancel_reason = left(btrim(p_reason), 300) where id = h.id;
end;
$function$;

revoke all on function public.branch_shift_scope_v1(text) from public, anon, authenticated;
revoke all on function public.branch_shift_people_v1(text) from public, anon, authenticated;
revoke all on function public.get_branch_shift_page_v1(text) from public;
revoke all on function public.submit_branch_shift_v1(text, jsonb) from public;
revoke all on function public.receive_branch_shift_v1(uuid, uuid, text) from public;
revoke all on function public.cancel_branch_shift_v1(uuid, text) from public;
-- The app signs in with its own session token, so its requests reach the database as anon.
grant execute on function public.get_branch_shift_page_v1(text) to anon, authenticated;
grant execute on function public.submit_branch_shift_v1(text, jsonb) to anon, authenticated;
grant execute on function public.receive_branch_shift_v1(uuid, uuid, text) to anon, authenticated;
grant execute on function public.cancel_branch_shift_v1(uuid, text) to anon, authenticated;
