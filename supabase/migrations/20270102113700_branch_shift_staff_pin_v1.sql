-- Branch handover page, second step (owner, 2026-12-31): whoever hands over or withdraws a shift picks
-- their name and confirms with their own app PIN; missing handovers show who was punched in; the page knows each
-- branch's real closing hours so it can remind them.
-- Owner, 2027-01-02: the handover starts with the morning shift of 2 January in both branches, what was missed
-- between the last Base44 handover and then is let go, and nobody signs for receiving a shift.

-- Wrong PINs per employee on this page. Only this page is held after five; signing in to the app is not touched.
create table if not exists public.branch_shift_pin_failures_v1 (
  id bigint generated always as identity primary key,
  staff_id uuid not null,
  branch_account_id uuid not null,
  failed_at timestamptz not null default now()
);
create index if not exists branch_shift_pin_failures_v1_staff_idx on public.branch_shift_pin_failures_v1 (staff_id, failed_at desc);
alter table public.branch_shift_pin_failures_v1 enable row level security;
revoke all on public.branch_shift_pin_failures_v1 from public, anon, authenticated;

-- Closing hours from the start of the shift's day (an evening closes after midnight).
create or replace function public.branch_shift_closes_v1(p_branch text)
returns table(shift_type text, close_hour integer) language sql immutable set search_path to 'public', 'pg_catalog'
as $function$
  select v.shift_type, case p_branch when 'فرع شكري' then v.shokry else v.shami end
  from (values ('ليلي', 9, 8), ('صباحي', 18, 16), ('مسائي', 26, 24)) v(shift_type, shokry, shami);
$function$;

-- A handover exists for this shift. An evening Base44 saved on the new day after midnight belongs to the day before.
create or replace function public.branch_shift_taken_v1(p_branch text, p_day date, p_type text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_catalog'
as $function$
  select exists (
    select 1 from public.shift_handovers h
    cross join lateral (select h.source <> 'app' and h.shift_type = 'مسائي'
        and (h.recorded_at at time zone 'Africa/Cairo')::date = h.shift_date
        and extract(hour from h.recorded_at at time zone 'Africa/Cairo') < 20 as misdated) m
    where h.branch = p_branch and h.shift_type = p_type and not h.is_archived
      and h.shift_date = p_day + case when coalesce(m.misdated, false) then 1 else 0 end);
$function$;

-- Doctors and assistants of both branches (a doctor may cover the other branch), this branch's own first, and
-- whoever closed a shift here in the last 60 days.
create or replace function public.branch_shift_people_v2(p_branch text)
returns table(staff_id uuid, name text, here boolean, has_pin boolean)
language sql stable security definer set search_path to 'public', 'pg_catalog'
as $function$
  select s.id, btrim(s.name), s.branch = p_branch or r.closed_here,
    exists (select 1 from public.staff_accounts a
             where a.staff_id = s.id::text and coalesce(a.active, true) and coalesce(a.can_login, true)
               and coalesce(nullif(a.temporary_password, ''), nullif(a.password_hash, ''), nullif(a.password_pin, ''), nullif(a.password, '')) is not null)
  from public.staff s
  cross join lateral (select exists (select 1 from public.shift_handovers h
      where h.submitted_by_staff_id = s.id and h.branch = p_branch and h.shift_date >= current_date - 60) as closed_here) r
  where coalesce(s.active, s.is_active, true) and s.name not like '%سجل مكرر%'
    and (r.closed_here
      or lower(btrim(coalesce(s.role, ''))) in ('pharmacist', 'صيدلاني', 'assistant', 'مساعد صيدلي', 'مساعد'));
$function$;

-- 'ok', 'wrong_pin', 'pin_locked' (five wrong in fifteen minutes) or 'no_pin'. The PIN is the employee's own app
-- PIN, checked by the same function that signs them in, and it is never stored or logged here.
create or replace function public.branch_shift_check_pin_v1(p_staff_id uuid, p_pin text)
returns text language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  a record;
  v_any boolean := false;
begin
  perform pg_advisory_xact_lock(hashtext('branch_shift_pin'), hashtext(p_staff_id::text));
  if (select count(*) from public.branch_shift_pin_failures_v1 f
       where f.staff_id = p_staff_id and f.failed_at > now() - interval '15 minutes') >= 5 then
    return 'pin_locked';
  end if;
  for a in select sa.id, sa.username from public.staff_accounts sa
            where sa.staff_id = p_staff_id::text and coalesce(sa.active, true) and coalesce(sa.can_login, true)
              and coalesce(nullif(sa.temporary_password, ''), nullif(sa.password_hash, ''), nullif(sa.password_pin, ''), nullif(sa.password, '')) is not null
  loop
    v_any := true;
    if exists (select 1 from public.staff_account_login(a.username, p_pin) l where l.id = a.id) then
      delete from public.branch_shift_pin_failures_v1 f where f.staff_id = p_staff_id;
      return 'ok';
    end if;
  end loop;
  if not v_any then return 'no_pin'; end if;
  insert into public.branch_shift_pin_failures_v1 (staff_id, branch_account_id)
  values (p_staff_id, public.dawaa_current_staff_account_id_strict());
  return 'wrong_pin';
end;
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
    -- Stock shortage is whatever the branch sells to customer code 5 (owner, 2027-01-02), from the same uploaded invoices.
    'shortage', (with s as (
        select i.invoice_date::date as day, i.invoice_number, i.seller_name,
               coalesce(nullif(i.net_total, 0), nullif(i.net_amount, 0), nullif(i.discounted_amount, 0),
                        nullif(i.total_amount, 0), nullif(i.amount, 0), 0) as amount
        from public.sales_invoices i
        where i.customer_code = '5' and i.branch = any(v_names) and i.invoice_date >= v_prev and i.invoice_date < v_end + 1
          and lower(coalesce(i.save_status, '')) !~ '(معلق|قيد|pending|draft|غير محفوظ)'
          and lower(coalesce(i.invoice_type, '')) !~ '(معلق|pending|draft)')
      select jsonb_build_object(
        'total', coalesce(sum(amount) filter (where day >= v_start), 0),
        'invoices', count(*) filter (where day >= v_start and amount <> 0),
        'previous', coalesce(sum(amount) filter (where day < v_start), 0),
        'rows', (select coalesce(jsonb_agg(to_jsonb(r) order by r.day desc, r.invoice_number desc), '[]') from (
                   select * from s where day >= v_start and amount <> 0 order by day desc, invoice_number desc limit 10) r))
      from s),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.staff_id, 'name', p.name, 'here', p.here, 'has_pin', p.has_pin)
                 order by p.here desc, p.name), '[]') from public.branch_shift_people_v2(v_branch) p),
    'closes', (select jsonb_object_agg(c.shift_type, c.close_hour) from public.branch_shift_closes_v1(v_branch) c),
    'missing', (select coalesce(jsonb_agg(jsonb_build_object('day', m.day, 'shift', m.shift_type, 'people',
          (with duty as (
             select e->>'name' as name, e->>'kind' as kind, o.at
             from jsonb_array_elements(public.shift_on_duty_doctors_v1(v_branch, m.close_at)) with ordinality o(e, at)
             -- Worked the shift: the night doctor who comes in before the evening is handed over did not.
             where coalesce((e->>'first_in')::timestamptz, m.close_at - interval '8 hours') <= m.close_at - interval '3 hours')
           select coalesce(jsonb_agg(d.name order by d.at), '[]') from duty d
            where d.kind in ('doctor', 'manager') or not exists (select 1 from duty x where x.kind in ('doctor', 'manager')))
        ) order by m.close_at), '[]') from (
        select d.day, c.shift_type, x.close_at
        from (select v_today - g as day from generate_series(0, 2) g) d
        cross join public.branch_shift_closes_v1(v_branch) c
        cross join lateral (select (d.day::timestamp + make_interval(hours => c.close_hour)) at time zone 'Africa/Cairo' as close_at) x
        where x.close_at + interval '1 hour' <= now()
          and x.close_at > timestamp '2027-01-02 12:00' at time zone 'Africa/Cairo'
          and not public.branch_shift_taken_v1(v_branch, d.day, c.shift_type)) m),
    'handovers', (select coalesce(jsonb_agg(to_jsonb(x) order by x.recorded_at desc), '[]') from (
        select h.id, h.source, h.shift_type, h.shift_date, h.submitted_by, h.submitted_by_staff_id, h.recorded_at,
               h.total_sales, h.total_expenses, h.cash_sales, h.cash_handover, h.notes, h.checklist
        from public.shift_handovers h
        where h.branch = v_branch and not h.is_archived and h.shift_date >= v_today - 4) x));
end;
$function$;

create or replace function public.submit_branch_shift_v2(p_branch text, p_shift jsonb, p_pin text)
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
  v_pin text;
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

  select p.name into v_name from public.branch_shift_people_v2(v_branch) p where p.staff_id = v_staff;
  if v_name is null then raise exception 'invalid_person'; end if;

  -- A shift opens for handover near its end, and stays open three days (45 for the owner, to fill old gaps).
  v_opens := (v_date::timestamp + make_interval(hours => case v_type when 'ليلي' then 5 when 'صباحي' then 13 else 20 end))
             at time zone 'Africa/Cairo';
  if now() < v_opens then raise exception 'too_early'; end if;
  if v_shared and v_opens < timestamp '2027-01-02 12:00' at time zone 'Africa/Cairo' then raise exception 'too_old'; end if;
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

  if public.branch_shift_taken_v1(v_branch, v_date, v_type) then raise exception 'already_submitted'; end if;

  -- Last, so a mistake in the form never costs an attempt. The answer is returned, not raised: raising would
  -- undo the count of wrong attempts.
  if v_shared then
    v_pin := public.branch_shift_check_pin_v1(v_staff, p_pin);
    if v_pin <> 'ok' then return jsonb_build_object('error', v_pin); end if;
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

-- Withdrawing takes the PIN of whoever handed the shift over.
create or replace function public.cancel_branch_shift_v2(p_handover_id uuid, p_reason text, p_pin text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  h public.shift_handovers;
  v_pin text;
begin
  select * into h from public.shift_handovers where id = p_handover_id for update;
  if h.id is null or h.source <> 'app' or h.is_archived
     or public.branch_shift_scope_v1(h.branch) <> h.branch then raise exception 'not_found'; end if;
  if h.recorded_at < now() - interval '3 hours' then raise exception 'too_old'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'reason_required'; end if;
  if exists (select 1 from public.branch_shift_accounts_v1 b where b.staff_account_id = public.dawaa_current_staff_account_id_strict()) then
    v_pin := public.branch_shift_check_pin_v1(h.submitted_by_staff_id, p_pin);
    if v_pin <> 'ok' then return jsonb_build_object('error', v_pin); end if;
  end if;
  update public.shift_handovers set is_archived = true, cancelled_at = now(), cancel_reason = left(btrim(p_reason), 300) where id = h.id;
  return jsonb_build_object('id', h.id);
end;
$function$;

-- The first versions took a name without a PIN. No handover was ever saved through them.
drop function if exists public.submit_branch_shift_v1(text, jsonb);
drop function if exists public.receive_branch_shift_v1(uuid, uuid, text);
drop function if exists public.cancel_branch_shift_v1(uuid, text);
drop function if exists public.branch_shift_people_v1(text);

-- The owner's daily review stops asking for the shifts that were let go (evening 29 December to night 2 January).
create or replace function public.shift_handover_due_v1(p_at timestamp with time zone)
 returns table(branch text, shift_date date, shift_type text, due_at timestamp with time zone, closed boolean)
 language sql stable security definer set search_path to 'public', 'pg_catalog'
as $function$
  select b.name, d.day, s.type, x.due_at,
         exists (select 1 from public.shift_handovers h
                  where h.branch = b.name and h.shift_date = d.day and h.shift_type = s.type and not h.is_archived)
  from (values ('فرع شكري'), ('فرع الشامي')) b(name)
  cross join (select ((p_at at time zone 'Africa/Cairo')::date - g)::date as day from generate_series(0, 2) g) d
  cross join (values ('ليلي', 10), ('صباحي', 19), ('مسائي', 27)) s(type, due_hour)
  cross join lateral (select (d.day::timestamp + make_interval(hours => s.due_hour)) at time zone 'Africa/Cairo' as due_at) x
  where x.due_at <= p_at and x.due_at > p_at - interval '48 hours'
    and x.due_at not between (timestamp '2026-12-30 03:00' at time zone 'Africa/Cairo')
                         and (timestamp '2027-01-02 10:00' at time zone 'Africa/Cairo');
$function$;

revoke all on function public.branch_shift_closes_v1(text) from public, anon, authenticated;
revoke all on function public.branch_shift_taken_v1(text, date, text) from public, anon, authenticated;
revoke all on function public.branch_shift_people_v2(text) from public, anon, authenticated;
revoke all on function public.branch_shift_check_pin_v1(uuid, text) from public, anon, authenticated;
revoke all on function public.submit_branch_shift_v2(text, jsonb, text) from public;
revoke all on function public.cancel_branch_shift_v2(uuid, text, text) from public;
grant execute on function public.submit_branch_shift_v2(text, jsonb, text) to anon, authenticated;
grant execute on function public.cancel_branch_shift_v2(uuid, text, text) to anon, authenticated;
