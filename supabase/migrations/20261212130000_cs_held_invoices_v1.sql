-- الفواتير المعلقة (صاحب الصيدلية 2026-12-11): بتيجي في ملف المبيعات نفسه («النوع» = معلقة) وكانت بتتشال وقت الرفع.
-- ٥٠ ج بعد ٢٤ ساعة من غير ملحوظة (مرة)، و٥٠ ج عن كل يوم بعد ٥ أيام بإهمال. الخصم بموافقة المدير بس، وبحد أقصى ٢٥٠ ج للفاتورة.

create table if not exists public.cs_held_invoices (
  id uuid primary key default gen_random_uuid(),
  branch text not null,
  invoice_number text not null,
  invoice_day date not null,
  -- وقت القاهرة زي ما هو في الملف.
  invoice_at timestamp not null,
  customer_code text,
  customer_name text,
  net numeric not null default 0,
  seller_name text,
  staff_id uuid,
  delivery_staff text,
  note text,
  -- من إمتى والملحوظة دي زي ما هي.
  note_since timestamptz not null default now(),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- اللي ظهرت أول مرة وهي معدّية يوم بتاخد ٤٨ ساعة مهلة.
  grace_until timestamptz,
  state text not null default 'open' check (state in ('open', 'saved', 'gone')),
  closed_at timestamptz,
  -- المخالفات اللي اتشافت في ملف فعلًا: [{day, kind: no_note|late, note}]. اليوم اللي مااترفعش فيه ملف مفيهوش مخالفة.
  marks jsonb not null default '[]'::jsonb,
  decided_marks integer not null default 0,
  deducted_amount numeric not null default 0,
  decided_by_name text,
  decided_at timestamptz,
  unique (branch, invoice_number, invoice_day)
);
alter table public.cs_held_invoices enable row level security;
revoke all on public.cs_held_invoices from public, anon, authenticated;
create index if not exists cs_held_invoices_open_idx on public.cs_held_invoices (branch, state);

-- كل مخالفة ٥٠ ج، و٥ مخالفات بالكتير.
create or replace function public.dawaa_held_invoices_sync_v1(
  p_branch text, p_from date, p_to date, p_held jsonb, p_saved jsonb
) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_local timestamp := now() at time zone 'Africa/Cairo';
  v_held integer := 0;
  v_closed integer := 0;
begin
  if p_branch is null or p_branch not in ('فرع شكري', 'فرع الشامي') then raise exception 'unknown_branch'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'bad_period'; end if;
  if jsonb_array_length(coalesce(p_held, '[]')) > 500 then raise exception 'too_many'; end if;
  perform pg_advisory_xact_lock(hashtextextended('held_invoices:' || p_branch, 0));

  create temp table if not exists _held_in (n text, d date, at timestamp, code text, name text, net numeric, seller text, driver text, note text) on commit drop;
  truncate _held_in;
  insert into _held_in
  select distinct on (btrim(x.n), (x.at)::date) btrim(x.n), (x.at)::date, x.at, nullif(btrim(x.code), ''), nullif(btrim(x.name), ''),
         coalesce(x.net, 0), nullif(btrim(x.seller), ''), nullif(btrim(x.driver), ''), nullif(btrim(x.note), '')
  from jsonb_to_recordset(coalesce(p_held, '[]')) as x(n text, at timestamp, code text, name text, net numeric, seller text, driver text, note text)
  where btrim(coalesce(x.n, '')) <> '' and x.at is not null and x.at <= v_local + interval '1 hour';

  -- ملف قديم اترفع تاني: اللي اتحفظت في المبيعات خلاص ماترجعش معلقة.
  delete from _held_in h
  where exists (select 1 from public.sales_invoices s
                where s.invoice_number = h.n and s.branch = p_branch
                  and s.invoice_date >= (h.d - 1)::timestamp at time zone 'UTC'
                  and s.invoice_date < (h.d + 2)::timestamp at time zone 'UTC');

  insert into public.cs_held_invoices as c (branch, invoice_number, invoice_day, invoice_at, customer_code, customer_name, net,
    seller_name, staff_id, delivery_staff, note, grace_until)
  select p_branch, h.n, h.d, h.at, h.code, h.name, h.net, h.seller,
         (select st.id from public.sales_invoices s join public.staff st on st.id::text = s.staff_id and coalesce(st.active, false)
          where s.seller_name = h.seller and s.invoice_date >= now() - interval '60 days'
          order by s.invoice_date desc limit 1),
         h.driver, h.note,
         case when v_local - h.at >= interval '24 hours' then now() + interval '48 hours' end
  from _held_in h
  on conflict (branch, invoice_number, invoice_day) do update set
    net = excluded.net, customer_code = excluded.customer_code, customer_name = excluded.customer_name,
    seller_name = excluded.seller_name, staff_id = coalesce(excluded.staff_id, c.staff_id), delivery_staff = excluded.delivery_staff,
    note_since = case when c.note is distinct from excluded.note then now() else c.note_since end,
    note = excluded.note, last_seen_at = now(), state = 'open', closed_at = null;
  get diagnostics v_held = row_count;

  update public.cs_held_invoices c set marks = c.marks || m.mark
  from (
    select h.id, jsonb_build_object('day', v_local::date, 'note', h.note, 'kind',
             case when v_local - h.invoice_at >= interval '5 days' then 'late' else 'no_note' end) mark
    from public.cs_held_invoices h
    join _held_in i on i.n = h.invoice_number and i.d = h.invoice_day
    where h.branch = p_branch
      and coalesce(h.grace_until, '-infinity') <= now()
      and jsonb_array_length(h.marks) < 5
      and not h.marks @> jsonb_build_array(jsonb_build_object('day', v_local::date))
      and (case when v_local - h.invoice_at >= interval '5 days'
             -- ٥ أيام: إهمال لو مفيش ملحوظة، أو الملحوظة زي ما هي من ٣ أيام.
             then h.note is null or h.note_since <= now() - interval '3 days'
             else v_local - h.invoice_at >= interval '24 hours' and h.note is null
                  and not h.marks @> '[{"kind":"no_note"}]' end)
  ) m where m.id = c.id;

  -- اللي كانت معلقة والملف بيغطي يومها: اتحفظت، أو اختفت (اتلغت). اللي الملف مايغطيهاش بتتساب.
  update public.cs_held_invoices c
     set state = case when s.n is not null then 'saved' else 'gone' end, closed_at = now()
  from public.cs_held_invoices c2
  left join (select distinct btrim(v->>0) n, (v->>1)::date d from jsonb_array_elements(coalesce(p_saved, '[]')) v) s
    on s.n = c2.invoice_number and s.d = c2.invoice_day
  where c.id = c2.id and c2.branch = p_branch and c2.state = 'open'
    and c2.invoice_day between p_from and p_to
    and not exists (select 1 from _held_in h where h.n = c2.invoice_number and h.d = c2.invoice_day);
  get diagnostics v_closed = row_count;
  return jsonb_build_object('held', v_held, 'closed', v_closed);
end;
$function$;

create or replace function public.dawaa_held_invoices_list_v1()
returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_local timestamp := now() at time zone 'Africa/Cairo';
  v_manager boolean := public.dawaa_cs_is_top_manager_v1(a);
begin
  return jsonb_build_object(
    'can_decide', v_manager,
    'staff', case when v_manager then (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]')
      from public.staff s where coalesce(s.active, false)) else '[]'::jsonb end,
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', h.id, 'branch', h.branch, 'number', h.invoice_number, 'day', h.invoice_day, 'at', h.invoice_at, 'code', h.customer_code,
        'customer', h.customer_name, 'net', h.net, 'seller', h.seller_name,
        'staff_id', case when st.active then st.id end, 'staff_name', st.name, 'driver', h.delivery_staff, 'note', h.note,
        'note_days', floor(extract(epoch from now() - h.note_since) / 86400),
        'hours', floor(extract(epoch from v_local - h.invoice_at) / 3600),
        'seen_at', h.last_seen_at, 'grace_until', h.grace_until, 'state', h.state, 'marks', h.marks,
        'pending', jsonb_array_length(h.marks) - h.decided_marks, 'deducted', h.deducted_amount)
        order by h.invoice_at), '[]')
      from public.cs_held_invoices h left join public.staff st on st.id = h.staff_id
      where h.state = 'open' or jsonb_array_length(h.marks) > h.decided_marks)
  );
end;
$function$;

create or replace function public.dawaa_held_invoice_decide_v1(p_id uuid, p_action text, p_staff_id uuid, p_pending integer, p_note text)
returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_actor uuid := public.purchase_review_actor_v1();
  v_account public.staff_accounts;
  v_by text;
  h public.cs_held_invoices;
  v_target public.staff;
  v_count integer;
  v_amount numeric;
  v_label constant text := 'فاتورة معلقة من غير متابعة';
begin
  select * into v_account from public.staff_accounts where id = v_actor;
  v_by := coalesce(nullif(btrim(v_account.staff_name), ''), nullif(btrim(v_account.name), ''), v_account.username);
  select * into h from public.cs_held_invoices where id = p_id for update;
  if not found then raise exception 'unknown_invoice'; end if;
  v_count := jsonb_array_length(h.marks) - h.decided_marks;
  -- اللي المدير شافه هو اللي بيتنفذ: لو العدد اتغير من وقت ما فتح الصفحة يحدّث الأول.
  if v_count <= 0 or v_count is distinct from p_pending then raise exception 'already_decided'; end if;
  if p_action is null or p_action not in ('deduct', 'dismiss') then raise exception 'invalid_outcome'; end if;

  if p_action = 'deduct' then
    select * into v_target from public.staff where id = p_staff_id and coalesce(active, false);
    if not found then raise exception 'unknown_staff'; end if;
    if exists (select 1 from public.payroll_finalized_snapshots_v2 f
               where f.staff_id = v_target.id and f.month_cycle = public.dawaa_current_points_cycle_label_v1()) then
      raise exception 'payroll_closed';
    end if;
    v_amount := 50 * v_count;
    insert into public.employee_transactions (
      staff_id, employee_id, employee_name, type, title, reason, amount, points, points_delta,
      source, source_id, transaction_date, created_at, description, month_cycle, branch,
      status, category, employee_visible, created_by, metadata)
    values (
      v_target.id, v_target.id, v_target.name, 'penalty', v_label, v_label, v_amount, 0, 0,
      'held_sales_invoice', gen_random_uuid(), (now() at time zone 'Africa/Cairo')::date, now(),
      concat_ws(' — ', 'فاتورة ' || h.invoice_number || ' يوم ' || to_char(h.invoice_day, 'DD/MM'), h.customer_name,
                nullif(btrim(p_note), '')),
      public.dawaa_current_points_cycle_label_v1(), h.branch, 'active', 'فواتير معلقة', true, v_by,
      jsonb_build_object('held_invoice_id', h.id, 'marks', v_count));
  end if;

  update public.cs_held_invoices
     set decided_marks = jsonb_array_length(marks), deducted_amount = deducted_amount + coalesce(v_amount, 0),
         decided_by_name = v_by, decided_at = now()
   where id = p_id;
  return jsonb_build_object('ok', true, 'amount', coalesce(v_amount, 0));
end;
$function$;

revoke all on function public.dawaa_held_invoices_sync_v1(text, date, date, jsonb, jsonb) from public;
revoke all on function public.dawaa_held_invoices_list_v1() from public;
revoke all on function public.dawaa_held_invoice_decide_v1(uuid, text, uuid, integer, text) from public;
grant execute on function public.dawaa_held_invoices_sync_v1(text, date, date, jsonb, jsonb) to anon, authenticated;
grant execute on function public.dawaa_held_invoices_list_v1() to anon, authenticated;
grant execute on function public.dawaa_held_invoice_decide_v1(uuid, text, uuid, integer, text) to anon, authenticated;

-- الخصم ينزل في المرتب زي خصم فواتير المشتريات بالظبط.
CREATE OR REPLACE FUNCTION public.dawaa_invoice_deduction_payroll_trigger_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
begin
  if coalesce(new.source, '') in ('purchase_invoice_entry_review', 'held_sales_invoice')
     or coalesce(old.source, '') in ('purchase_invoice_entry_review', 'held_sales_invoice') then
    perform public.dawaa_sync_invoice_deduction_to_payroll_v1(coalesce(new.id, old.id));
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_sync_invoice_deduction_to_payroll_v1(p_transaction_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_tx public.employee_transactions%rowtype;
  v_open public.staff_payroll_manual_entries_v1%rowtype;
  v_has_open boolean;
  v_want boolean := false;
  v_cycle text;
  v_actor uuid := coalesce(public.dawaa_current_staff_account_id_strict(), '00000000-0000-0000-0000-000000000000'::uuid);
  v_actor_name text;
begin
  perform pg_advisory_xact_lock(hashtextextended('invoice_deduction_payroll:' || p_transaction_id::text, 0));

  select * into v_tx from public.employee_transactions where id = p_transaction_id;
  if found then
    v_want := v_tx.source in ('purchase_invoice_entry_review', 'held_sales_invoice') and v_tx.type = 'penalty'
      and coalesce(v_tx.status, 'active') in ('active', 'approved') and coalesce(v_tx.amount, 0) > 0
      and v_tx.staff_id is not null;
    v_cycle := case
      when coalesce(v_tx.month_cycle, '') ~ '^\d{4}-(0[1-9]|1[0-2])$' then v_tx.month_cycle
      else (select b.month_cycle from public.dawaa_pay_cycle_bounds_v1(coalesce(v_tx.transaction_date, current_date)) b)
    end;
    v_actor_name := coalesce(nullif(trim(v_tx.created_by), ''), 'خدمة العملاء');
  end if;

  select e.* into v_open
  from public.staff_payroll_manual_entries_v1 e
  where e.metadata->>'employee_transaction_id' = p_transaction_id::text
    and e.reversal_of is null and e.entry_kind = 'deduction'
    and not exists (select 1 from public.staff_payroll_manual_entries_v1 r where r.reversal_of = e.id)
  order by e.created_at desc
  limit 1;
  v_has_open := found;

  if v_has_open and v_want and v_open.staff_id = v_tx.staff_id and v_open.month_cycle = v_cycle
     and v_open.amount = round(v_tx.amount, 2) then
    return;
  end if;

  if v_has_open then
    if exists (select 1 from public.payroll_finalized_snapshots_v2 f
               where f.staff_id = v_open.staff_id and f.month_cycle = v_open.month_cycle) then
      raise notice 'invoice deduction % stays in finalized payroll %/%', p_transaction_id, v_open.staff_id, v_open.month_cycle;
      return;
    end if;
    insert into public.staff_payroll_manual_entries_v1 (
      staff_id, month_cycle, entry_kind, category, amount, signed_amount, reason, reference_note, reversal_of,
      created_by, created_by_name, metadata)
    values (
      v_open.staff_id, v_open.month_cycle, 'adjustment', v_open.category, abs(v_open.signed_amount),
      round(-v_open.signed_amount, 2), 'إلغاء خصم خطأ فاتورة بعد تعديله', 'reversal', v_open.id,
      v_actor, coalesce(v_actor_name, 'خدمة العملاء'),
      jsonb_build_object('ledger_version', 1, 'source', 'reversal', 'reversal_of', v_open.id,
        'employee_transaction_id', p_transaction_id));
  end if;

  if not v_want then
    return;
  end if;
  if exists (select 1 from public.payroll_finalized_snapshots_v2 f
             where f.staff_id = v_tx.staff_id and f.month_cycle = v_cycle) then
    raise notice 'invoice deduction % not added: payroll %/% is finalized', p_transaction_id, v_tx.staff_id, v_cycle;
    return;
  end if;

  insert into public.staff_payroll_manual_entries_v1 (
    staff_id, month_cycle, entry_kind, category, amount, signed_amount, reason, reference_note,
    created_by, created_by_name, metadata)
  values (
    v_tx.staff_id, v_cycle, 'deduction', 'individual', round(v_tx.amount, 2), round(-v_tx.amount, 2),
    coalesce(nullif(trim(v_tx.title), ''), 'خصم خطأ إدخال فاتورة'),
    nullif(trim(coalesce(v_tx.description, '')), ''),
    v_actor, v_actor_name,
    jsonb_build_object('ledger_version', 1, 'source', v_tx.source,
      'employee_transaction_id', v_tx.id, 'invoice_error_id', v_tx.metadata->>'invoice_error_id'));
end;
$function$;

notify pgrst, 'reload schema';
