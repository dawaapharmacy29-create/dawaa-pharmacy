-- Owner 2026-12-03: د علياء runs customer service (team tasks, chats, camera review of sales invoices) while
-- staying a doctor. She gets the customer service management keys, a narrow key for the camera reviews
-- (not manage_evaluation_rules, which also edits the evaluation rules and branch targets), and a daily
-- checklist whose ticks the general manager can see.

-- 1) Camera reviews: the sample RPCs accept evaluation_camera_reviews too. Branch targets stay management only.
do $$
declare
  v_fn text;
  v_def text;
  v_new text;
begin
  foreach v_fn in array array[
    'list_evaluation_review_samples_v1',
    'generate_evaluation_review_batch_v1',
    'search_evaluation_review_candidates_v1',
    'add_evaluation_review_sample_v1',
    'exclude_evaluation_review_sample_v1',
    'save_evaluation_invoice_review_v1'
  ] loop
    select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_fn;
    if v_def is null then raise exception 'function % not found', v_fn; end if;
    v_new := replace(v_def, 'array[''manage_evaluation_rules'']', 'array[''manage_evaluation_rules'', ''evaluation_camera_reviews'']');
    if v_new = v_def then raise exception 'permission check not found in %', v_fn; end if;
    execute v_new;
  end loop;
end $$;

-- A reviewer who is also a doctor in the evaluation never rates or drops her own sample.
create or replace function public.dawaa_review_sample_is_own_v1(p_staff_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_catalog'
as $$
  select p_staff_id is not null
    and p_staff_id = public.dawaa_current_staff_subject_uuid_v1()
    and not coalesce(public.dawaa_current_actor_can(array['manage_evaluation_rules']), false);
$$;
revoke all on function public.dawaa_review_sample_is_own_v1(uuid) from public;

do $$
declare
  v_fn text;
  v_def text;
  v_new text;
  v_anchor text := E'    raise exception ''review_sample_not_found'' using errcode = ''P0002'';\n  end if;\n';
begin
  foreach v_fn in array array['exclude_evaluation_review_sample_v1', 'save_evaluation_invoice_review_v1'] loop
    select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = v_fn;
    v_new := replace(v_def, v_anchor, v_anchor ||
      E'  if public.dawaa_review_sample_is_own_v1(v_sample.staff_id) then\n' ||
      E'    raise exception ''review_own_sample'' using errcode = ''42501'';\n  end if;\n');
    if v_new = v_def then raise exception 'sample lookup not found in %', v_fn; end if;
    execute v_new;
  end loop;
end $$;

-- 2) The customer service lead's daily checklist: one row per ticked item and day.
create table if not exists public.cs_lead_checklist_v1 (
  day date not null,
  staff_account_id uuid not null references public.staff_accounts(id),
  item_key text not null check (item_key ~ '^[a-z0-9_]{2,40}$'),
  done_at timestamptz not null default now(),
  note text check (note is null or length(note) <= 500),
  primary key (day, staff_account_id, item_key)
);
alter table public.cs_lead_checklist_v1 enable row level security;
revoke all on public.cs_lead_checklist_v1 from anon, authenticated;

-- The day's ticks: her own, or everyone's for top management.
create or replace function public.dawaa_cs_lead_checklist_v1(p_day date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'auth', 'pg_catalog'
as $$
declare
  a public.staff_accounts;
  v_day date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  v_all boolean;
begin
  a := public.dawaa_cs_tasks_actor_v1(true);
  v_all := lower(coalesce(a.role, '')) in ('general_manager', 'executive_manager', 'admin');
  return jsonb_build_object(
    'day', v_day,
    'me', a.id,
    'rows', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'staff_account_id', c.staff_account_id, 'name', sa.name, 'item_key', c.item_key,
        'done_at', c.done_at, 'note', c.note) order by sa.name, c.done_at), '[]'::jsonb)
      from public.cs_lead_checklist_v1 c
      join public.staff_accounts sa on sa.id = c.staff_account_id
      where c.day = v_day and (v_all or c.staff_account_id = a.id)
    )
  );
end;
$$;

-- Tick or untick an item of today.
create or replace function public.dawaa_cs_lead_checklist_mark_v1(p_item_key text, p_done boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path to 'public', 'auth', 'pg_catalog'
as $$
declare
  a public.staff_accounts;
  v_day date := (now() at time zone 'Africa/Cairo')::date;
begin
  a := public.dawaa_cs_tasks_actor_v1(true);
  if p_item_key is null or p_item_key !~ '^[a-z0-9_]{2,40}$' then
    raise exception 'بند غير معروف' using errcode = '22023';
  end if;
  if coalesce(p_done, false) then
    insert into public.cs_lead_checklist_v1 (day, staff_account_id, item_key, note)
    values (v_day, a.id, p_item_key, nullif(left(trim(coalesce(p_note, '')), 500), ''))
    on conflict (day, staff_account_id, item_key) do update set done_at = now(), note = excluded.note;
  else
    delete from public.cs_lead_checklist_v1 where day = v_day and staff_account_id = a.id and item_key = p_item_key;
  end if;
end;
$$;

revoke all on function public.dawaa_cs_lead_checklist_v1(date) from public;
revoke all on function public.dawaa_cs_lead_checklist_mark_v1(text, boolean, text) from public;
grant execute on function public.dawaa_cs_lead_checklist_v1(date) to anon, authenticated;
grant execute on function public.dawaa_cs_lead_checklist_mark_v1(text, boolean, text) to anon, authenticated;

-- 3) د علياء's account (staff_accounts 6e7d3c6d…, still a pharmacist): customer service management, customer
-- requests and the camera reviews. No purchases keys.
insert into public.staff_permission_overrides (staff_account_id, permission_key, allowed, reason)
select '6e7d3c6d-b643-4f95-94a6-c7e49ce0292b'::uuid, k, true, 'مسئولة خدمة العملاء (صاحب الصيدلية 2026-12-03)'
from unnest(array[
  'customer_service_daily_tasks',
  'customer_service_daily_tasks_manage',
  'evaluation_camera_reviews',
  'view_customer_requests',
  'view_reviews'
]) k
where exists (select 1 from public.staff_accounts where id = '6e7d3c6d-b643-4f95-94a6-c7e49ce0292b'::uuid)
on conflict (staff_account_id, permission_key) do update set allowed = true, reason = excluded.reason;
