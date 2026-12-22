-- Doctors now pick their name from the branch list instead of typing a personal code (general manager's decision).
-- The site stays public, so each branch has a private link key: without it the site shows no names and records nothing.
-- Anyone holding the branch link can pick any name in that branch; the general manager can replace the link at any time.

create table public.campaign_branch_links (
  branch text primary key check (branch in ('فرع الشامي', 'فرع شكري')),
  link_key text not null check (link_key ~ '^[0-9a-f]{24}$'),
  issued_by uuid,
  issued_at timestamptz not null default now()
);
alter table public.campaign_branch_links enable row level security;
revoke all on public.campaign_branch_links from public, anon, authenticated;
insert into public.campaign_branch_links (branch, link_key)
select b, encode(extensions.gen_random_bytes(12), 'hex') from (values ('فرع الشامي'), ('فرع شكري')) x(b);

create function public.campaign_link_ok_v1(p_branch text, p_key text) returns boolean
language sql stable security definer set search_path to 'public', 'pg_catalog' as $$
  select exists (select 1 from public.campaign_branch_links l where l.branch = p_branch and l.link_key = p_key)
$$;

create function public.campaign_site_state_v2(p_branch text, p_key text) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare
  v_branch text := public.campaign_branch_v1(p_branch);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_linked boolean := public.campaign_link_ok_v1(v_branch, p_key);
begin
  if v_branch is null then return jsonb_build_object('ok', false, 'error', 'branch'); end if;
  return jsonb_build_object(
    'ok', true, 'day', v_today, 'linked', v_linked,
    'doctors', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', btrim(d.name)) order by btrim(d.name)), '[]'::jsonb)
                from public.campaign_doctors_v1(v_branch) d
                where v_linked),
    'stock_out', (select coalesce(jsonb_agg(s.product_code order by s.product_code), '[]'::jsonb)
                  from public.campaign_stock_v1(v_branch) s where s.known and s.qty <= 0),
    'marked_out', (select coalesce(jsonb_agg(jsonb_build_object('code', m.product_code, 'by', case when v_linked then m.doctor_name end)
                     order by m.marked_at), '[]'::jsonb)
                   from public.campaign_sold_out m where m.branch = v_branch and m.cleared_at is null),
    'published', (select coalesce(jsonb_agg(jsonb_build_object('slot', p.slot, 'by', case when v_linked then p.doctor_name end, 'at', p.published_at)
                    order by p.slot), '[]'::jsonb)
                  from public.campaign_publishes p where p.branch = v_branch and p.plan_day = v_today),
    'stock_day', (select u.snapshot_day from public.inventory_stock_uploads u
                  where u.id = public.dawaa_inventory_current_upload_v1(false)));
end $$;

create function public.campaign_site_action_v2(
  p_branch text, p_key text, p_staff uuid, p_action text, p_slot integer default null, p_product text default null
) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  v_branch text := public.campaign_branch_v1(p_branch);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_name text;
  v_qty numeric;
begin
  if v_branch is null then return jsonb_build_object('ok', false, 'error', 'branch'); end if;
  if not public.campaign_link_ok_v1(v_branch, p_key) then return jsonb_build_object('ok', false, 'error', 'link'); end if;
  select btrim(d.name) into v_name from public.campaign_doctors_v1(v_branch) d where d.id = p_staff;
  if not found then return jsonb_build_object('ok', false, 'error', 'doctor'); end if;

  if p_action = 'publish' then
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
  return public.campaign_site_state_v2(p_branch, p_key);
end $$;

create or replace function public.campaign_admin_state_v1() returns jsonb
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
      'link_key', (select l.link_key from public.campaign_branch_links l where l.branch = b.n),
      'slots', (select coalesce(jsonb_agg(jsonb_build_object('slot', i.slot, 'items', i.items, 'by', p.doctor_name,
                         'at', p.published_at) order by i.slot), '[]'::jsonb)
                from (select slot, count(*) items from public.campaign_plan_items
                      where plan_day = v_today and branch = b.n group by slot) i
                left join public.campaign_publishes p on p.plan_day = v_today and p.branch = b.n and p.slot = i.slot),
      'doctors', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', btrim(d.name)) order by btrim(d.name)), '[]'::jsonb)
                  from public.campaign_doctors_v1(b.n) d),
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

-- Replaces a branch's link; the old one stops working at once.
create function public.campaign_new_link_v1(p_branch text) returns void
language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare
  v_actor uuid := public.gm_daily_review_actor_v1();
begin
  update public.campaign_branch_links
     set link_key = encode(extensions.gen_random_bytes(12), 'hex'), issued_by = v_actor, issued_at = now()
   where branch = p_branch;
  if not found then raise exception 'invalid_branch'; end if;
end $$;

-- The personal codes are gone. None was ever issued; stop if that is no longer true.
do $$ begin
  if exists (select 1 from public.campaign_doctor_codes) then raise exception 'campaign_doctor_codes is not empty'; end if;
end $$;
drop function public.campaign_site_action_v1(text, uuid, text, text, integer, text);
drop function public.campaign_site_state_v1(text);
drop function public.campaign_issue_code_v1(uuid);
drop function public.campaign_check_code_v1(text, uuid, text);
drop table public.campaign_doctor_codes;

revoke all on function public.campaign_link_ok_v1(text, text) from public, anon, authenticated;
revoke all on function public.campaign_site_state_v2(text, text),
  public.campaign_site_action_v2(text, text, uuid, text, integer, text), public.campaign_new_link_v1(text) from public;
grant execute on function public.campaign_site_state_v2(text, text),
  public.campaign_site_action_v2(text, text, uuid, text, integer, text), public.campaign_new_link_v1(text) to anon, authenticated;
