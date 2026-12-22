-- Campaign site link (doctors' publishing site on GitHub Pages).
-- The site is public, so it only ever receives: doctor names of a branch, item codes that are out of stock, and which
-- of today's three batches were published. No quantities, prices or customer data leave through these functions.
-- A doctor proves who they are with a personal 6-digit code that the general manager issues; five wrong codes lock that
-- doctor for 15 minutes.

create table public.campaign_plan_items (
  plan_day date not null,
  branch text not null check (branch in ('فرع الشامي', 'فرع شكري')),
  slot smallint not null check (slot between 0 and 5),
  product_code text not null,
  title text not null,
  primary key (plan_day, branch, product_code)
);

create table public.campaign_doctor_codes (
  staff_id uuid primary key references public.staff(id) on delete cascade,
  code_hash text not null,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  issued_by uuid,
  issued_at timestamptz not null default now()
);

create table public.campaign_publishes (
  plan_day date not null,
  branch text not null,
  slot smallint not null,
  staff_id uuid not null references public.staff(id),
  doctor_name text not null,
  published_at timestamptz not null default now(),
  primary key (plan_day, branch, slot)
);

-- «خلص»: baseline_qty is the stock the app knew when the doctor pressed it. The mark ends on its own when a later stock
-- file shows more than the baseline.
create table public.campaign_sold_out (
  id bigint generated always as identity primary key,
  branch text not null,
  product_code text not null,
  staff_id uuid not null references public.staff(id),
  doctor_name text not null,
  baseline_qty numeric not null,
  marked_at timestamptz not null default now(),
  cleared_at timestamptz,
  cleared_reason text check (cleared_reason in ('doctor', 'restocked'))
);
create unique index campaign_sold_out_open_idx on public.campaign_sold_out (branch, product_code) where cleared_at is null;

alter table public.campaign_plan_items enable row level security;
alter table public.campaign_doctor_codes enable row level security;
alter table public.campaign_publishes enable row level security;
alter table public.campaign_sold_out enable row level security;
revoke all on public.campaign_plan_items, public.campaign_doctor_codes, public.campaign_publishes, public.campaign_sold_out
  from public, anon, authenticated;

create function public.campaign_branch_v1(p_branch text) returns text
language sql immutable set search_path to 'public', 'pg_catalog' as $$
  select case p_branch when 'shami' then 'فرع الشامي' when 'shukri' then 'فرع شكري' end
$$;

create function public.campaign_doctors_v1(p_branch text) returns setof public.staff
language sql stable security definer set search_path to 'public', 'pg_catalog' as $$
  select s.* from public.staff s
  where s.branch = p_branch and s.role in ('pharmacist', 'صيدلاني', 'branch_manager')
    and coalesce(s.is_active, true) and coalesce(s.active, true)
    and coalesce(s.status, 'active') not in ('inactive', 'archived', 'terminated')
$$;

-- Stock of the planned items in the newest finished file. `known` is false when that file lacks the branch's stores, so
-- a partial file never hides the whole branch.
create function public.campaign_stock_v1(p_branch text) returns table (product_code text, qty numeric, known boolean)
language sql stable security definer set search_path to 'public', 'pg_catalog' as $$
  with up as (select public.dawaa_inventory_current_upload_v1(false) id),
  stores as (
    select count(distinct b.store_kind) = 2 ok from public.inventory_stock_batches b, up
    where b.upload_id = up.id and b.branch = p_branch and b.store_kind in ('main', 'doctor')
  ),
  codes as (select distinct i.product_code from public.campaign_plan_items i where i.branch = p_branch),
  q as (
    select b.product_code, sum(b.qty) qty from public.inventory_stock_batches b, up
    where b.upload_id = up.id and b.branch = p_branch and b.store_kind in ('main', 'doctor')
      and b.product_code in (select c.product_code from codes c)
    group by 1
  )
  select c.product_code, coalesce(q.qty, 0), stores.ok from codes c cross join stores left join q using (product_code)
$$;

create function public.campaign_site_state_v1(p_branch text) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare
  v_branch text := public.campaign_branch_v1(p_branch);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if v_branch is null then return jsonb_build_object('ok', false, 'error', 'branch'); end if;
  return jsonb_build_object(
    'ok', true, 'day', v_today,
    'doctors', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', btrim(d.name)) order by btrim(d.name)), '[]'::jsonb)
                from public.campaign_doctors_v1(v_branch) d
                where exists (select 1 from public.campaign_doctor_codes c where c.staff_id = d.id)),
    'stock_out', (select coalesce(jsonb_agg(s.product_code order by s.product_code), '[]'::jsonb)
                  from public.campaign_stock_v1(v_branch) s where s.known and s.qty <= 0),
    'marked_out', (select coalesce(jsonb_agg(jsonb_build_object('code', m.product_code, 'by', m.doctor_name)
                     order by m.marked_at), '[]'::jsonb)
                   from public.campaign_sold_out m where m.branch = v_branch and m.cleared_at is null),
    'published', (select coalesce(jsonb_agg(jsonb_build_object('slot', p.slot, 'by', p.doctor_name, 'at', p.published_at)
                    order by p.slot), '[]'::jsonb)
                  from public.campaign_publishes p where p.branch = v_branch and p.plan_day = v_today),
    'stock_day', (select u.snapshot_day from public.inventory_stock_uploads u
                  where u.id = public.dawaa_inventory_current_upload_v1(false)));
end $$;

-- Returns null when the code is right, otherwise the error key. It returns instead of raising so that the failed
-- attempt is kept.
create function public.campaign_check_code_v1(p_branch text, p_staff uuid, p_code text) returns text
language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  c public.campaign_doctor_codes;
begin
  if not exists (select 1 from public.campaign_doctors_v1(p_branch) d where d.id = p_staff) then return 'code'; end if;
  select * into c from public.campaign_doctor_codes where staff_id = p_staff for update;
  if not found then return 'code'; end if;
  if c.locked_until > now() then return 'locked'; end if;
  if p_code ~ '^\d{6}$' and extensions.crypt(p_code, c.code_hash) = c.code_hash then
    update public.campaign_doctor_codes set failed_attempts = 0, locked_until = null where staff_id = p_staff;
    return null;
  end if;
  update public.campaign_doctor_codes
     set failed_attempts = case when failed_attempts >= 4 then 0 else failed_attempts + 1 end,
         locked_until = case when failed_attempts >= 4 then now() + interval '15 minutes' end
   where staff_id = p_staff;
  return case when c.failed_attempts >= 4 then 'locked' else 'code' end;
end $$;

-- p_action: login | publish | unpublish (p_slot) | sold_out | back (p_product)
create function public.campaign_site_action_v1(
  p_branch text, p_staff uuid, p_code text, p_action text, p_slot integer default null, p_product text default null
) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  v_branch text := public.campaign_branch_v1(p_branch);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_error text;
  v_name text;
  v_qty numeric;
begin
  if v_branch is null then return jsonb_build_object('ok', false, 'error', 'branch'); end if;
  v_error := public.campaign_check_code_v1(v_branch, p_staff, p_code);
  if v_error is not null then return jsonb_build_object('ok', false, 'error', v_error); end if;
  select btrim(name) into v_name from public.staff where id = p_staff;

  if p_action = 'login' then
    null;
  elsif p_action = 'publish' then
    if not exists (select 1 from public.campaign_plan_items where plan_day = v_today and branch = v_branch and slot = p_slot) then
      return jsonb_build_object('ok', false, 'error', 'plan');
    end if;
    -- The first doctor to press keeps the record.
    insert into public.campaign_publishes (plan_day, branch, slot, staff_id, doctor_name)
    values (v_today, v_branch, p_slot, p_staff, v_name) on conflict do nothing;
  elsif p_action = 'unpublish' then
    delete from public.campaign_publishes
     where plan_day = v_today and branch = v_branch and slot = p_slot and staff_id = p_staff;
    if not found then return jsonb_build_object('ok', false, 'error', 'owner'); end if;
  elsif p_action = 'sold_out' then
    select s.qty into v_qty from public.campaign_stock_v1(v_branch) s where s.product_code = p_product;
    if not found then return jsonb_build_object('ok', false, 'error', 'plan'); end if;
    insert into public.campaign_sold_out (branch, product_code, staff_id, doctor_name, baseline_qty)
    values (v_branch, p_product, p_staff, v_name, v_qty) on conflict do nothing;
  elsif p_action = 'back' then
    update public.campaign_sold_out set cleared_at = now(), cleared_reason = 'doctor'
     where branch = v_branch and product_code = p_product and cleared_at is null;
  else
    return jsonb_build_object('ok', false, 'error', 'action');
  end if;
  return public.campaign_site_state_v1(p_branch);
end $$;

-- After each finished stock file: a mark ends when stock went above its baseline; otherwise the baseline follows the
-- lower stock down, so the next delivery is noticed. A failure here must never stop the stock upload itself.
create function public.campaign_stock_uploaded_v1() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
begin
  if new.id is distinct from public.dawaa_inventory_current_upload_v1(false) then return new; end if;
  begin
    with s as (
      select b.branch, x.* from (values ('فرع الشامي'), ('فرع شكري')) b(branch), public.campaign_stock_v1(b.branch) x
      where x.known
    )
    update public.campaign_sold_out m
       set cleared_at = case when s.qty > m.baseline_qty then now() end,
           cleared_reason = case when s.qty > m.baseline_qty then 'restocked' end,
           baseline_qty = least(m.baseline_qty, s.qty)
      from s
     where m.cleared_at is null and m.branch = s.branch and m.product_code = s.product_code;
  exception when others then
    raise warning 'campaign_stock_uploaded_v1: %', sqlerrm;
  end;
  return new;
end $$;
create trigger campaign_stock_uploaded_v1 after update of status on public.inventory_stock_uploads
  for each row when (new.status = 'ready' and old.status is distinct from 'ready')
  execute function public.campaign_stock_uploaded_v1();

-- ---------------------------------------------------------------------------------------------------- general manager
create function public.campaign_issue_code_v1(p_staff uuid) returns text
language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  v_actor uuid := public.gm_daily_review_actor_v1();
  v_bytes bytea := extensions.gen_random_bytes(4);
  v_code text;
begin
  if not exists (select 1 from (values ('فرع الشامي'), ('فرع شكري')) b(n), public.campaign_doctors_v1(b.n) d where d.id = p_staff) then
    raise exception 'invalid_doctor';
  end if;
  v_code := lpad(((get_byte(v_bytes, 0)::bigint * 16777216 + get_byte(v_bytes, 1) * 65536
                   + get_byte(v_bytes, 2) * 256 + get_byte(v_bytes, 3)) % 1000000)::text, 6, '0');
  insert into public.campaign_doctor_codes (staff_id, code_hash, issued_by)
  values (p_staff, extensions.crypt(v_code, extensions.gen_salt('bf', 8)), v_actor)
  on conflict (staff_id) do update set code_hash = excluded.code_hash, issued_by = excluded.issued_by, issued_at = now(),
    failed_attempts = 0, locked_until = null;
  return v_code;
end $$;

create function public.campaign_admin_state_v1() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform public.gm_daily_review_actor_v1();
  return jsonb_build_object(
    'day', v_today,
    'stock_day', (select u.snapshot_day from public.inventory_stock_uploads u
                  where u.id = public.dawaa_inventory_current_upload_v1(false)),
    'plan_until', (select max(plan_day) from public.campaign_plan_items),
    'branches', (select jsonb_agg(jsonb_build_object(
      'name', b.n,
      'slots', (select coalesce(jsonb_agg(jsonb_build_object('slot', i.slot, 'items', i.items, 'by', p.doctor_name,
                         'at', p.published_at) order by i.slot), '[]'::jsonb)
                from (select slot, count(*) items from public.campaign_plan_items
                      where plan_day = v_today and branch = b.n group by slot) i
                left join public.campaign_publishes p on p.plan_day = v_today and p.branch = b.n and p.slot = i.slot),
      'doctors', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', btrim(d.name), 'has_code', c.staff_id is not null,
                           'locked', coalesce(c.locked_until > now(), false)) order by btrim(d.name)), '[]'::jsonb)
                  from public.campaign_doctors_v1(b.n) d left join public.campaign_doctor_codes c on c.staff_id = d.id),
      'out', (select coalesce(jsonb_agg(jsonb_build_object('code', o.product_code, 'title', o.title, 'next_day', o.next_day,
                       'by', o.doctor_name, 'at', o.marked_at) order by o.next_day, o.product_code), '[]'::jsonb)
              from (select s.product_code, max(i.title) title, min(i.plan_day) next_day, max(m.doctor_name) doctor_name, max(m.marked_at) marked_at
                    from public.campaign_stock_v1(b.n) s
                    join public.campaign_plan_items i on i.branch = b.n and i.product_code = s.product_code and i.plan_day >= v_today
                    left join public.campaign_sold_out m on m.branch = b.n and m.product_code = s.product_code and m.cleared_at is null
                    where (s.known and s.qty <= 0) or m.id is not null
                    group by s.product_code) o)) order by b.n)
      from (values ('فرع الشامي'), ('فرع شكري')) b(n)),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('day', g.d::date,
                  'done', (select count(*) from public.campaign_publishes p where p.plan_day = g.d::date),
                  'total', (select count(distinct (branch, slot)) from public.campaign_plan_items i where i.plan_day = g.d::date))
                  order by g.d desc), '[]'::jsonb)
                from generate_series(v_today - 6, v_today, interval '1 day') g(d)));
end $$;

-- The «الاستوريز» item of the general manager's daily review: done once both branches published every batch of the day.
create function public.campaign_review_detail_v1(p_day date) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_catalog' as $$
  select jsonb_agg(jsonb_build_object('branch', b.k, 'slots_total', t.total, 'slots_done', t.done,
           'state', case when t.total > 0 and t.done = t.total then 'done' end, 'marked_by', t.names) order by b.k)
  from (values ('shokry', 'فرع شكري'), ('elshamy', 'فرع الشامي')) b(k, n)
  cross join lateral (
    select count(*) total, count(p.slot) done, string_agg(distinct p.doctor_name, '، ') names
    from (select distinct slot from public.campaign_plan_items where plan_day = p_day and branch = b.n) i
    left join public.campaign_publishes p on p.plan_day = p_day and p.branch = b.n and p.slot = i.slot
  ) t
$$;

do $migration$
declare
  v_def text := pg_get_functiondef('public.get_gm_daily_review_v1()'::regprocedure);
  v_from integer;
  v_to integer;
  v_start text := $$  select jsonb_agg(jsonb_build_object('branch', b.k, 'state', m.state, 'note', m.note, 'marked_at', m.marked_at,$$;
  v_end text := $$  v_items := v_items || jsonb_build_object('key', 'stories',$$;
begin
  if array_length(string_to_array(v_def, v_start), 1) <> 2 or array_length(string_to_array(v_def, v_end), 1) <> 2 then
    raise exception 'get_gm_daily_review_v1: stories block not found once';
  end if;
  v_from := strpos(v_def, v_start);
  v_to := strpos(v_def, v_end);
  if v_to < v_from or v_to - v_from > 900 then raise exception 'get_gm_daily_review_v1: unexpected stories block'; end if;
  execute left(v_def, v_from - 1) || $$  v_detail := public.campaign_review_detail_v1(v_today);
  v_ok := (select bool_and(coalesce(x->>'state' = 'done', false)) from jsonb_array_elements(v_detail) x);
$$ || substr(v_def, v_to);
end $migration$;

revoke all on function public.campaign_branch_v1(text), public.campaign_doctors_v1(text), public.campaign_stock_v1(text),
  public.campaign_check_code_v1(text, uuid, text), public.campaign_stock_uploaded_v1(), public.campaign_review_detail_v1(date)
  from public, anon, authenticated;
revoke all on function public.campaign_site_state_v1(text), public.campaign_site_action_v1(text, uuid, text, text, integer, text),
  public.campaign_issue_code_v1(uuid), public.campaign_admin_state_v1() from public;
grant execute on function public.campaign_site_state_v1(text), public.campaign_site_action_v1(text, uuid, text, text, integer, text),
  public.campaign_issue_code_v1(uuid), public.campaign_admin_state_v1() to anon, authenticated;
