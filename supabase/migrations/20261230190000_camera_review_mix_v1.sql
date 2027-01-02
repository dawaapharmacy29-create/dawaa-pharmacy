-- Camera reviews, a mix of two halves (owner 2026-12-30).
--   * The program draws 6 cash invoices per batch (Wednesday and Saturday) for the customer-service lead,
--     one per doctor, the doctors with the fewest drawn reviews in the cycle first. The owner's own share
--     (about 3 per batch before) is now drawn next to them and stored, instead of being split by the id.
--   * She adds sales she watched herself: any branch and hour, at most 6 per doctor in a cycle.
--   * A drawn sale she could not find on the camera is swapped for another sale of the SAME doctor.
-- sales_invoices.invoice_datetime holds the branch wall clock labelled as UTC (its UTC day always equals sale_date),
-- so these functions read the invoice day and hour at 'UTC'. "Today" stays on the Cairo calendar.

alter table public.evaluation_review_samples_v1
  add column if not exists reviewer text check (reviewer in ('lead', 'owner'));

-- Samples from before this change (and drawn conversations) keep the old split by the id.
create or replace function public.dawaa_review_sample_reviewer_v1(p_id uuid, p_reviewer text)
returns text language sql immutable set search_path = 'public', 'pg_catalog'
as $function$
  select coalesce(p_reviewer, case when right(p_id::text, 1) in ('0', '1', '2', '3') then 'owner' else 'lead' end);
$function$;

create or replace function public.dawaa_review_candidates_v1(p_kind text, p_from date, p_to date)
returns table(invoice_id text, staff_id uuid, staff_name text, branch text, invoice_number text, invoice_at timestamptz, net numeric,
  items integer, customer_code text, customer_name text, customer_phone text, stratum text, has_chat boolean, sampled boolean)
language sql stable security definer set search_path = 'public', 'pg_catalog'
as $function$
  with base as (
    select si.id::text as invoice_id, si.staff_id::uuid as staff_id, si.branch, coalesce(si.invoice_number, si.invoice_no) as invoice_number,
           si.invoice_datetime as invoice_at, coalesce(si.net_amount, si.total_amount)::numeric as net, si.line_items_count as items,
           nullif(btrim(si.customer_code), '') as customer_code, si.customer_name,
           nullif(right(regexp_replace(coalesce(nullif(si.whatsapp_phone, ''), si.customer_phone, ''), '\D', '', 'g'), 10), '') as customer_phone
    from public.sales_invoices si
    join public.dawaa_review_sample_pool_v1() p on p.staff_id::text = si.staff_id
    where si.invoice_datetime >= (p_from::timestamp at time zone 'UTC')
      and si.invoice_datetime < ((p_to + 1)::timestamp at time zone 'UTC')
      and si.invoice_type = case when p_kind = 'invoice' then 'كاش' else 'توصيل منزلى' end
      and coalesce(si.invoice_category, '') not like 'internal%'
      and coalesce(si.customer_type, '') <> 'internal_account'
      and coalesce(btrim(si.customer_code), '') not in ('5', '10', '20', '54', '170', '4902', '12820')
      and coalesce(si.net_amount, si.total_amount, 0) > 0
  ), cuts as (
    select branch, percentile_cont(0.4) within group (order by net) as p40, percentile_cont(0.8) within group (order by net) as p80
    from base group by branch
  )
  select b.invoice_id, b.staff_id, st.name, b.branch, b.invoice_number, b.invoice_at, b.net, b.items, b.customer_code, b.customer_name, b.customer_phone,
         case when coalesce(b.items, 0) >= 4 or b.net >= c.p80 then 'big'
              when coalesce(b.items, 1) <= 2 and b.net <= c.p40 then 'small'
              else 'medium' end,
         case when p_kind = 'conversation' then exists (
           select 1 from public.whatsapp_review_sources w
           where w.deleted_at is null
             and ((b.customer_phone is not null and right(regexp_replace(coalesce(w.customer_phone, ''), '\D', '', 'g'), 10) = b.customer_phone)
               or (b.customer_code is not null and btrim(coalesce(w.customer_code, '')) = b.customer_code))
             and coalesce(w.conversation_ended_at, w.conversation_started_at, w.created_at) between b.invoice_at - interval '3 days' and b.invoice_at + interval '3 days')
         end,
         exists (select 1 from public.evaluation_review_samples_v1 x where x.kind = p_kind and x.invoice_id = b.invoice_id)
  from base b
  join cuts c on c.branch is not distinct from b.branch
  left join public.staff st on st.id = b.staff_id;
$function$;

-- The draw. Conversations: unchanged (up to 3 per doctor a week). Invoices: 6 for the lead + 3 for the owner.
create or replace function public.generate_evaluation_review_batch_v1(p_kind text, p_batch_start date, p_batch_end date)
returns integer language plpgsql security definer set search_path = 'public', 'pg_catalog'
as $function$
declare
  c_lead_quota constant integer := 6;
  c_owner_quota constant integer := 3;
  -- Invoices: only days the cameras still keep (invoice day + 4 >= today).
  v_from date := case when p_kind = 'invoice'
    then greatest(p_batch_start, (now() at time zone 'Africa/Cairo')::date - 4) else p_batch_start end;
  v_cycle date := public.dawaa_review_cycle_start_v1(p_batch_start);
  v_lead uuid;
  v_seller record;
  v_stratum text;
  v_pick record;
  v_added integer := 0;
begin
  if not coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules', 'evaluation_camera_reviews']), false) then
    raise exception 'review_samples_not_authorized' using errcode = '42501';
  end if;
  if p_kind not in ('invoice', 'conversation') or p_batch_end < p_batch_start or p_batch_end - p_batch_start > 6
     or p_batch_end >= (now() at time zone 'Africa/Cairo')::date then
    raise exception 'review_samples_invalid_batch' using errcode = '22023';
  end if;
  insert into public.evaluation_review_batches_v1 (kind, batch_start, batch_end, created_by)
  values (p_kind, p_batch_start, p_batch_end, public.dawaa_current_staff_account_id_strict()::text)
  on conflict (kind, batch_start) do nothing;
  if not found then
    return 0;
  end if;

  drop table if exists pg_temp.review_draw_candidates;
  drop table if exists pg_temp.review_draw_plan;
  create temporary table review_draw_candidates on commit drop as
  select c.*, md5(c.invoice_id || '|' || p_batch_start::text) as rnd
  from public.dawaa_review_candidates_v1(p_kind, v_from, p_batch_end) c
  where not c.sampled and (p_kind = 'invoice' or coalesce(c.has_chat, false));
  create temporary table review_draw_plan (staff_id uuid, slots integer, reviewer text) on commit drop;

  if p_kind = 'conversation' then
    insert into review_draw_plan
    select c.staff_id, least(3, count(distinct (c.invoice_at at time zone 'UTC')::date))::integer, null
    from review_draw_candidates c group by c.staff_id;
  else
    select a.staff_id::uuid into v_lead
    from public.customer_service_daily_task_settings t
    join public.staff_accounts a on a.id::text = t.lead_staff_account_id::text
    where t.id = 1;
    insert into review_draw_plan
    select d.staff_id, 1, 'lead'
    from (select distinct c.staff_id from review_draw_candidates c where c.staff_id is distinct from v_lead) d
    order by (select count(*) from public.evaluation_review_samples_v1 x
              where x.kind = 'invoice' and x.cycle_start = v_cycle and x.staff_id = d.staff_id and x.excluded_at is null and x.origin <> 'manual'
                and public.dawaa_review_sample_reviewer_v1(x.id, x.reviewer) = 'lead'),
             md5(d.staff_id::text || p_batch_start::text)
    limit c_lead_quota;
    insert into review_draw_plan
    select d.staff_id, 1, 'owner'
    from (select distinct c.staff_id from review_draw_candidates c
          where not exists (select 1 from review_draw_plan p where p.staff_id = c.staff_id)) d
    order by (select count(*) from public.evaluation_review_samples_v1 x
              where x.kind = 'invoice' and x.cycle_start = v_cycle and x.staff_id = d.staff_id and x.excluded_at is null and x.origin <> 'manual'
                and public.dawaa_review_sample_reviewer_v1(x.id, x.reviewer) = 'owner'),
             md5(d.staff_id::text || p_batch_start::text)
    limit c_owner_quota;
  end if;

  for v_seller in select * from review_draw_plan loop
    for i in 1..v_seller.slots loop
      -- The stratum this seller has least of in the cycle (small first, so small invoices are never skipped).
      select s.k into v_stratum
      from (values ('small', 1), ('big', 2), ('medium', 3)) as s(k, o)
      where exists (select 1 from review_draw_candidates c where c.staff_id = v_seller.staff_id and c.stratum = s.k
                      and not exists (select 1 from public.evaluation_review_samples_v1 x where x.kind = p_kind and x.invoice_id = c.invoice_id))
      order by (select count(*) from public.evaluation_review_samples_v1 x
                where x.kind = p_kind and x.cycle_start = v_cycle and x.staff_id = v_seller.staff_id and x.stratum = s.k), s.o
      limit 1;
      exit when v_stratum is null;
      select c.* into v_pick
      from review_draw_candidates c
      where c.staff_id = v_seller.staff_id and c.stratum = v_stratum
        and not exists (select 1 from public.evaluation_review_samples_v1 x where x.kind = p_kind and x.invoice_id = c.invoice_id)
      -- A customer already sampled for this seller in the cycle goes last.
      order by exists (select 1 from public.evaluation_review_samples_v1 x
                       where x.kind = p_kind and x.cycle_start = v_cycle and x.staff_id = v_seller.staff_id
                         and ((c.customer_code is not null and x.customer_code = c.customer_code)
                           or (c.customer_phone is not null and x.customer_phone = c.customer_phone))),
               c.rnd
      limit 1;
      exit when not found;
      insert into public.evaluation_review_samples_v1 (kind, batch_start, cycle_start, staff_id, branch, invoice_id, invoice_number,
        invoice_at, net, items, stratum, customer_code, customer_name, customer_phone, deadline, reviewer)
      values (p_kind, p_batch_start, v_cycle, v_pick.staff_id, v_pick.branch, v_pick.invoice_id, v_pick.invoice_number,
        v_pick.invoice_at, v_pick.net, v_pick.items, v_pick.stratum, v_pick.customer_code, v_pick.customer_name, v_pick.customer_phone,
        case when p_kind = 'invoice' then (v_pick.invoice_at at time zone 'UTC')::date + 4
             else (now() at time zone 'Africa/Cairo')::date + 7 end, v_seller.reviewer)
      on conflict (kind, invoice_id) do nothing;
      if found then v_added := v_added + 1; end if;
    end loop;
  end loop;

  update public.evaluation_review_batches_v1 set samples = v_added where kind = p_kind and batch_start = p_batch_start;
  return v_added;
end;
$function$;

-- Internal insert: now stores who reviews it.
drop function if exists public.dawaa_add_review_sample_v1(text, text, text, date);
create or replace function public.dawaa_add_review_sample_v1(p_kind text, p_invoice_id text, p_origin text, p_batch_start date, p_reviewer text)
returns uuid language plpgsql security definer set search_path = 'public', 'pg_catalog'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_pick record;
  v_day date;
  v_id uuid;
begin
  select c.* into v_pick
  from public.dawaa_review_candidates_v1(p_kind, public.dawaa_review_pick_from_v1(p_kind), v_today) c
  where c.invoice_id = p_invoice_id;
  if not found then
    raise exception 'review_invoice_not_available' using errcode = 'P0002';
  end if;
  if public.dawaa_review_sample_is_own_v1(v_pick.staff_id) then
    raise exception 'review_own_sample' using errcode = '42501';
  end if;
  if v_pick.sampled then
    raise exception 'review_invoice_already_sampled' using errcode = '23505';
  end if;
  if p_kind = 'conversation' and not coalesce(v_pick.has_chat, false) then
    raise exception 'review_chat_not_captured' using errcode = 'P0002';
  end if;
  v_day := (v_pick.invoice_at at time zone 'UTC')::date;
  if p_kind = 'invoice' and p_origin = 'manual' and p_reviewer = 'lead' and (
    select count(*) from public.evaluation_review_samples_v1 x
    where x.kind = 'invoice' and x.origin = 'manual' and x.reviewer = 'lead' and x.excluded_at is null
      and x.staff_id = v_pick.staff_id and x.cycle_start = public.dawaa_review_cycle_start_v1(v_day)) >= 6 then
    raise exception 'review_pick_cap_reached' using errcode = '22023';
  end if;
  insert into public.evaluation_review_samples_v1 (kind, batch_start, cycle_start, staff_id, branch, invoice_id, invoice_number,
    invoice_at, net, items, stratum, customer_code, customer_name, customer_phone, deadline, origin, reviewer)
  values (p_kind, coalesce(p_batch_start, v_day), public.dawaa_review_cycle_start_v1(v_day), v_pick.staff_id, v_pick.branch, v_pick.invoice_id,
    v_pick.invoice_number, v_pick.invoice_at, v_pick.net, v_pick.items, v_pick.stratum, v_pick.customer_code, v_pick.customer_name,
    v_pick.customer_phone, case when p_kind = 'invoice' then v_day + 4 else v_today + 7 end, p_origin, p_reviewer)
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.add_evaluation_review_sample_v1(p_kind text, p_invoice_id text)
returns uuid language plpgsql security definer set search_path = 'public', 'pg_catalog'
as $function$
begin
  if not coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules', 'evaluation_camera_reviews']), false) then
    raise exception 'review_samples_not_authorized' using errcode = '42501';
  end if;
  if p_kind not in ('invoice', 'conversation') then
    raise exception 'review_samples_invalid_batch' using errcode = '22023';
  end if;
  return public.dawaa_add_review_sample_v1(p_kind, p_invoice_id, 'manual', null,
    case when coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules']), false) then 'owner' else 'lead' end);
end;
$function$;

create or replace function public.exclude_evaluation_review_sample_v1(p_sample_id uuid, p_auto_replace boolean default true, p_note text default null)
returns uuid language plpgsql security definer set search_path = 'public', 'pg_catalog'
as $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_sample public.evaluation_review_samples_v1%rowtype;
  v_from date;
  v_to date;
  v_pick text;
begin
  if not coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules', 'evaluation_camera_reviews']), false) then
    raise exception 'review_samples_not_authorized' using errcode = '42501';
  end if;
  select * into v_sample from public.evaluation_review_samples_v1 where id = p_sample_id and excluded_at is null for update;
  if not found then
    raise exception 'review_sample_not_found' using errcode = 'P0002';
  end if;
  if public.dawaa_review_sample_is_own_v1(v_sample.staff_id) then
    raise exception 'review_own_sample' using errcode = '42501';
  end if;
  if exists (select 1 from public.evaluation_invoice_reviews_v1 r where r.sample_id = p_sample_id)
     or (v_sample.kind = 'conversation' and exists (
       select 1 from public.conversation_sales_reviews_official_v1 v
       where v.whatsapp_review_source_id = public.dawaa_review_sample_source_v1(p_sample_id))) then
    raise exception 'review_sample_already_reviewed' using errcode = '22023';
  end if;
  update public.evaluation_review_samples_v1
  set excluded_at = now(), excluded_by = public.dawaa_current_staff_account_id_strict()::text, excluded_note = left(p_note, 500)
  where id = p_sample_id;
  if not coalesce(p_auto_replace, true) then
    return null;
  end if;

  -- Same window as the sample's batch (a picked sample: its own day), still on the cameras for invoices.
  select b.batch_start, b.batch_end into v_from, v_to
  from public.evaluation_review_batches_v1 b where b.kind = v_sample.kind and b.batch_start = v_sample.batch_start;
  if not found or v_sample.origin <> 'random' then
    v_from := (v_sample.invoice_at at time zone 'UTC')::date;
    v_to := v_from;
  end if;
  v_from := greatest(v_from, public.dawaa_review_pick_from_v1(v_sample.kind));
  v_to := least(v_to, v_today);
  if v_from > v_to then
    return null;
  end if;
  select c.invoice_id into v_pick
  from public.dawaa_review_candidates_v1(v_sample.kind, v_from, v_to) c
  where c.staff_id = v_sample.staff_id and not c.sampled and (v_sample.kind = 'invoice' or coalesce(c.has_chat, false))
  order by (c.stratum = v_sample.stratum) desc, md5(c.invoice_id || '|' || p_sample_id::text)
  limit 1;
  if v_pick is null then
    return null;
  end if;
  return public.dawaa_add_review_sample_v1(v_sample.kind, v_pick, 'replacement', v_sample.batch_start,
    public.dawaa_review_sample_reviewer_v1(v_sample.id, v_sample.reviewer));
end;
$function$;

-- Swap in one step: the drawn sale leaves only when its replacement (same doctor) is in.
create or replace function public.swap_evaluation_review_sample_v1(p_sample_id uuid, p_invoice_id text, p_note text)
returns uuid language plpgsql security definer set search_path = 'public', 'pg_catalog'
as $function$
declare
  v_sample public.evaluation_review_samples_v1%rowtype;
begin
  if not coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules', 'evaluation_camera_reviews']), false) then
    raise exception 'review_samples_not_authorized' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'review_swap_reason_required' using errcode = '22023';
  end if;
  select * into v_sample from public.evaluation_review_samples_v1 where id = p_sample_id and excluded_at is null;
  if not found then
    raise exception 'review_sample_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.sales_invoices si where si.id::text = p_invoice_id and si.staff_id = v_sample.staff_id::text) then
    raise exception 'review_swap_other_doctor' using errcode = '22023';
  end if;
  perform public.exclude_evaluation_review_sample_v1(p_sample_id, false, p_note);
  return public.dawaa_add_review_sample_v1(v_sample.kind, p_invoice_id,
    case when v_sample.origin = 'manual' then 'manual' else 'replacement' end, v_sample.batch_start,
    public.dawaa_review_sample_reviewer_v1(v_sample.id, v_sample.reviewer));
end;
$function$;

-- Search by branch, day and hour (within one hour, nearest first), so a sale seen on the camera is found quickly.
create or replace function public.search_evaluation_review_candidates_v2(p_kind text, p_query text default null, p_branch text default null,
  p_day date default null, p_time time default null, p_staff_id uuid default null)
returns table(invoice_id text, staff_id uuid, staff_name text, branch text, invoice_number text, invoice_at timestamptz, net numeric, items integer,
  customer_name text, customer_phone text, stratum text, has_chat boolean, sampled boolean)
language plpgsql stable security definer set search_path = 'public', 'pg_catalog'
as $function$
declare
  v_q text := nullif(btrim(coalesce(p_query, '')), '');
  v_branch text := nullif(btrim(coalesce(p_branch, '')), '');
  v_from date := public.dawaa_review_pick_from_v1(p_kind);
  v_to date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules', 'evaluation_camera_reviews']), false) then
    raise exception 'review_samples_not_authorized' using errcode = '42501';
  end if;
  if p_kind not in ('invoice', 'conversation') then
    raise exception 'review_samples_invalid_batch' using errcode = '22023';
  end if;
  if p_day is not null then
    v_from := greatest(v_from, p_day);
    v_to := least(v_to, p_day);
  end if;
  return query
  select c.invoice_id, c.staff_id, c.staff_name, c.branch, c.invoice_number, c.invoice_at, c.net, c.items, c.customer_name, c.customer_phone,
         c.stratum, c.has_chat, c.sampled
  from public.dawaa_review_candidates_v1(p_kind, v_from, v_to) c
  where (p_staff_id is null or c.staff_id = p_staff_id)
    and (v_branch is null or c.branch like '%' || v_branch || '%')
    and (p_time is null or abs(extract(epoch from (c.invoice_at at time zone 'UTC')::time - p_time)) <= 3600)
    and (v_q is null
      or c.invoice_number ilike '%' || v_q || '%'
      or c.customer_name ilike '%' || v_q || '%'
      or c.staff_name ilike '%' || v_q || '%'
      or c.customer_code = v_q
      or (length(regexp_replace(v_q, '\D', '', 'g')) >= 4 and c.customer_phone like '%' || regexp_replace(v_q, '\D', '', 'g') || '%'))
  order by case when p_time is null then 0 else abs(extract(epoch from (c.invoice_at at time zone 'UTC')::time - p_time)) end, c.invoice_at desc
  limit 60;
end;
$function$;

drop function if exists public.list_evaluation_review_samples_v1(date);
create function public.list_evaluation_review_samples_v1(p_cycle_start date)
returns table(id uuid, kind text, batch_start date, staff_id uuid, staff_name text, branch text, invoice_id text, invoice_number text,
  invoice_at timestamptz, net numeric, items integer, stratum text, customer_code text, customer_name text, customer_phone text, deadline date,
  status text, score numeric, criteria jsonb, notes text, reviewed_at timestamptz, source_id uuid, official_review_id uuid, origin text, reviewer text)
language plpgsql stable security definer set search_path = 'public', 'pg_catalog'
as $function$
begin
  if not coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules', 'evaluation_camera_reviews']), false) then
    raise exception 'review_samples_not_authorized' using errcode = '42501';
  end if;
  return query
  with src as (
    select s.id as sample_id, public.dawaa_review_sample_source_v1(s.id) as source_id
    from public.evaluation_review_samples_v1 s
    where s.cycle_start = p_cycle_start and s.kind = 'conversation' and s.excluded_at is null
  )
  select s.id, s.kind, s.batch_start, s.staff_id, st.name, s.branch, s.invoice_id, s.invoice_number, s.invoice_at, s.net, s.items,
    s.stratum, s.customer_code, s.customer_name, s.customer_phone, s.deadline,
    case
      when s.kind = 'invoice' and r.sample_id is not null then case when r.skipped then 'skipped' else 'reviewed' end
      when s.kind = 'invoice' and (now() at time zone 'Africa/Cairo')::date > s.deadline then 'expired'
      when s.kind = 'invoice' then 'pending'
      when o.id is not null then 'reviewed'
      when src.source_id is not null then 'to_review'
      else 'not_captured' end,
    case when s.kind = 'invoice' then case when r.skipped then null else r.score end else o.final_score end,
    r.criteria, r.notes, coalesce(r.reviewed_at, o.reviewed_at), src.source_id, o.id, s.origin,
    public.dawaa_review_sample_reviewer_v1(s.id, s.reviewer)
  from public.evaluation_review_samples_v1 s
  left join public.staff st on st.id = s.staff_id
  left join public.evaluation_invoice_reviews_v1 r on r.sample_id = s.id
  left join src on src.sample_id = s.id
  left join lateral (
    select v.id, v.final_score, v.reviewed_at from public.conversation_sales_reviews_official_v1 v
    where src.source_id is not null and v.whatsapp_review_source_id = src.source_id
    order by v.reviewed_at desc nulls last limit 1
  ) o on true
  where s.cycle_start = p_cycle_start and s.excluded_at is null
  order by s.batch_start desc, st.name, s.invoice_at;
end;
$function$;

revoke all on function public.dawaa_review_sample_reviewer_v1(uuid, text) from public, anon, authenticated;
revoke all on function public.dawaa_add_review_sample_v1(text, text, text, date, text) from public, anon, authenticated;
revoke all on function public.swap_evaluation_review_sample_v1(uuid, text, text) from public;
revoke all on function public.search_evaluation_review_candidates_v2(text, text, text, date, time, uuid) from public;
revoke all on function public.list_evaluation_review_samples_v1(date) from public;
-- The app calls these as anon with its session token; each function checks the actor's permission itself.
grant execute on function public.swap_evaluation_review_sample_v1(uuid, text, text) to anon, authenticated;
grant execute on function public.search_evaluation_review_candidates_v2(text, text, text, date, time, uuid) to anon, authenticated;
grant execute on function public.list_evaluation_review_samples_v1(date) to anon, authenticated;
