-- الفواتير المعلقة: الملحوظة واضحة ولا ناقصة (القراءة في heldNote.ts)، وميعادها، واللي اتقفلت النهارده راحت فين.
alter table public.cs_held_invoices add column if not exists note_kind text, add column if not exists note_due date;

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

  drop table if exists _held_in;
  create temp table _held_in (n text, d date, at timestamp, code text, name text, net numeric, seller text, driver text, note text, kind text, due date) on commit drop;
  insert into _held_in
  select distinct on (btrim(x.n), (x.at)::date) btrim(x.n), (x.at)::date, x.at, nullif(btrim(x.code), ''), nullif(btrim(x.name), ''),
         coalesce(x.net, 0), nullif(btrim(x.seller), ''), nullif(btrim(x.driver), ''), nullif(btrim(x.note), ''), coalesce(x.note_kind, case when nullif(btrim(x.note), '') is not null and not (x.j ? 'note_kind') then 'weak' end), x.note_due
  from (select r.*, e.j from jsonb_array_elements(coalesce(p_held, '[]')) e(j)
        cross join lateral jsonb_to_record(e.j) as r(n text, at timestamp, code text, name text, net numeric, seller text, driver text, note text, note_kind text, note_due date)) x
  where btrim(coalesce(x.n, '')) <> '' and x.at is not null and x.at <= v_local + interval '1 hour';

  -- ملف قديم اترفع تاني: اللي اتحفظت في المبيعات خلاص ماترجعش معلقة.
  delete from _held_in h
  where exists (select 1 from public.sales_invoices s
                where s.invoice_number = h.n and s.branch = p_branch
                  and s.invoice_date >= (h.d - 1)::timestamp at time zone 'UTC'
                  and s.invoice_date < (h.d + 2)::timestamp at time zone 'UTC');

  insert into public.cs_held_invoices as c (branch, invoice_number, invoice_day, invoice_at, customer_code, customer_name, net,
    seller_name, staff_id, delivery_staff, note, note_kind, note_due, grace_until)
  select p_branch, h.n, h.d, h.at, h.code, h.name, h.net, h.seller,
         (select st.id from public.sales_invoices s join public.staff st on st.id::text = s.staff_id and coalesce(st.active, false)
          where s.seller_name = h.seller and s.invoice_date >= now() - interval '60 days'
          order by s.invoice_date desc limit 1),
         h.driver, h.note, h.kind, h.due,
         case when v_local - h.at >= interval '24 hours' then now() + interval '48 hours' end
  from _held_in h
  on conflict (branch, invoice_number, invoice_day) do update set
    net = excluded.net, customer_code = excluded.customer_code, customer_name = excluded.customer_name,
    seller_name = excluded.seller_name, staff_id = coalesce(excluded.staff_id, c.staff_id), delivery_staff = excluded.delivery_staff,
    note_since = case when c.note is distinct from excluded.note then now() else c.note_since end,
    -- «بكرة» بتتحسب من أول يوم اتقرت فيه، مش من كل رفعة.
    note_kind = case when c.note is distinct from excluded.note or c.note_kind is null then excluded.note_kind else c.note_kind end,
    note_due = case when c.note is distinct from excluded.note or c.note_kind is null then excluded.note_due else c.note_due end,
    note = excluded.note, last_seen_at = now(), state = 'open', closed_at = null;
  get diagnostics v_held = row_count;

  update public.cs_held_invoices c set marks = c.marks || m.mark
  from (
    select h.id, jsonb_build_object('day', v_local::date, 'note', h.note, 'kind',
             case when v_local - h.invoice_at >= interval '5 days' then 'late' when h.note_kind is null then 'no_note'
                  when h.note_kind = 'clear' then 'overdue' else 'weak' end) mark
    from public.cs_held_invoices h
    join _held_in i on i.n = h.invoice_number and i.d = h.invoice_day
    where h.branch = p_branch
      and coalesce(h.grace_until, '-infinity') <= now()
      and jsonb_array_length(h.marks) < 5
      and not h.marks @> jsonb_build_array(jsonb_build_object('day', v_local::date))
      and (case when v_local - h.invoice_at >= interval '5 days'
             -- ٥ أيام: إهمال لو مفيش ملحوظة واضحة ميعادها لسه جاي.
             then h.note_kind is distinct from 'clear' or h.note_due < v_local::date
             else v_local - h.invoice_at >= interval '24 hours' and jsonb_array_length(h.marks) = 0
                  and (h.note_kind is null
                       or (h.note_kind = 'clear' and h.note_due < v_local::date)
                       -- الملحوظة الناقصة: يوم كامل يكمّلها بعد ما اتشافت (أقل شوية عشان ساعة الرفع بتتغير).
                       or (h.note_kind = 'weak' and h.note_since <= now() - interval '20 hours')) end)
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
        'staff_id', case when st.active then st.id end, 'staff_name', st.name, 'driver', h.delivery_staff, 'note', h.note, 'note_kind', h.note_kind, 'note_due', h.note_due, 'closed_at', h.closed_at,
        'note_days', floor(extract(epoch from now() - h.note_since) / 86400),
        'hours', floor(extract(epoch from coalesce(h.closed_at at time zone 'Africa/Cairo', v_local) - h.invoice_at) / 3600),
        'seen_at', h.last_seen_at, 'grace_until', h.grace_until, 'state', h.state, 'marks', h.marks,
        'pending', jsonb_array_length(h.marks) - h.decided_marks, 'deducted', h.deducted_amount)
        order by h.invoice_at), '[]')
      from public.cs_held_invoices h left join public.staff st on st.id = h.staff_id
      where h.state = 'open'
         -- اللي اتقفلت النهارده، واللي اختفت من الملف بتفضل ٣ أيام عشان حد يسأل عنها.
         or (h.closed_at at time zone 'Africa/Cairo')::date >= v_local::date - case when h.state = 'gone' then 3 else 0 end
         or jsonb_array_length(h.marks) > h.decided_marks)
  );
end;
$function$;

notify pgrst, 'reload schema';
