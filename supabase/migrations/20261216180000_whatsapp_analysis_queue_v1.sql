-- One-at-a-time queue for the server analysis of saved WhatsApp conversations.
-- Bulk uploads used to start every analysis at once and exhausted the database (16 Dec 2026).
-- The browser now only saves and enqueues; pg_cron wakes one worker that takes one job at a time.

create table if not exists public.whatsapp_analysis_queue (
  source_id uuid primary key references public.whatsapp_review_sources(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed')),
  priority smallint not null default 0,          -- 0 = new upload, 1 = bulk re-analysis
  attempts integer not null default 0,
  requested_at timestamptz not null default clock_timestamp(),
  requested_by text,
  next_attempt_at timestamptz not null default clock_timestamp(),
  started_at timestamptz,
  lease_until timestamptz,
  claim_hash text,
  finished_at timestamptz,
  outcome text,
  last_error text
);
create index if not exists whatsapp_analysis_queue_due_idx
  on public.whatsapp_analysis_queue (priority, next_attempt_at) where status in ('pending', 'running');
alter table public.whatsapp_analysis_queue enable row level security;
revoke all on public.whatsapp_analysis_queue from public, anon, authenticated;
grant select on public.whatsapp_analysis_queue to service_role;

-- Single row: short-lived worker token (hash only) and the claim lock.
create table if not exists public.whatsapp_analysis_worker (
  id boolean primary key default true check (id),
  token_hash text,
  token_expires_at timestamptz
);
insert into public.whatsapp_analysis_worker(id) values (true) on conflict do nothing;
alter table public.whatsapp_analysis_worker enable row level security;
revoke all on public.whatsapp_analysis_worker from public, anon, authenticated;

-- Called by the refresh API after it has authorized the staff member for every source.
create or replace function public.enqueue_whatsapp_analysis_v1(p_source_ids uuid[], p_requested_by text, p_bulk boolean default false)
returns integer language plpgsql security definer set search_path to '' as $function$
declare v_count integer;
begin
  if coalesce(cardinality(p_source_ids), 0) > 500 then
    raise exception 'whatsapp_analysis_queue_too_many_sources' using errcode = '22023';
  end if;
  insert into public.whatsapp_analysis_queue as q (source_id, priority, requested_by)
  select s.id, case when p_bulk then 1 else 0 end, p_requested_by
  from public.whatsapp_review_sources s
  where s.id = any(p_source_ids) and s.deleted_at is null
  order by s.id
  on conflict (source_id) do update set
    -- A running job keeps its lease; the newer requested_at makes finish() run it once more.
    status = case when q.status = 'running' then 'running' else 'pending' end,
    priority = case when q.status in ('pending', 'running') then least(q.priority, excluded.priority) else excluded.priority end,
    attempts = case when q.status = 'running' then q.attempts else 0 end,
    requested_at = clock_timestamp(),
    requested_by = excluded.requested_by,
    next_attempt_at = case when q.status = 'running' then q.next_attempt_at else clock_timestamp() end,
    last_error = case when q.status = 'running' then q.last_error else null end;
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

create or replace function public.claim_whatsapp_analysis_job_v1(p_token text)
returns uuid language plpgsql security definer set search_path to '' as $function$
declare
  v_hash text := encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  v_id uuid;
begin
  -- The row lock makes every claim wait its turn, so two workers can never run two jobs.
  perform 1 from public.whatsapp_analysis_worker w
  where w.token_hash = v_hash and w.token_expires_at > clock_timestamp() for update;
  if not found then
    raise exception 'whatsapp_analysis_worker_token_invalid' using errcode = '42501';
  end if;

  update public.whatsapp_analysis_queue q set
    status = case when q.attempts >= 5 then 'failed' else 'pending' end,
    next_attempt_at = clock_timestamp() + interval '2 minutes',
    lease_until = null, claim_hash = null, last_error = 'worker_stopped_before_finish',
    finished_at = case when q.attempts >= 5 then clock_timestamp() end
  where q.status = 'running' and q.lease_until <= clock_timestamp();

  if exists (select 1 from public.whatsapp_analysis_queue q where q.status = 'running') then return null; end if;

  select q.source_id into v_id from public.whatsapp_analysis_queue q
  where q.status = 'pending' and q.next_attempt_at <= clock_timestamp()
  order by q.priority, q.next_attempt_at, q.source_id limit 1 for update;
  if v_id is null then return null; end if;

  update public.whatsapp_analysis_queue q set
    status = 'running', attempts = q.attempts + 1, started_at = clock_timestamp(),
    lease_until = clock_timestamp() + interval '6 minutes', claim_hash = v_hash, finished_at = null
  where q.source_id = v_id;
  return v_id;
end;
$function$;

create or replace function public.finish_whatsapp_analysis_job_v1(p_token text, p_source_id uuid, p_ok boolean, p_outcome text, p_error text default null)
returns text language plpgsql security definer set search_path to '' as $function$
declare v_status text;
begin
  update public.whatsapp_analysis_queue q set
    status = case
      when q.requested_at > q.started_at then 'pending'
      when p_ok then 'done'
      when q.attempts >= 5 then 'failed'
      else 'pending' end,
    attempts = case when q.requested_at > q.started_at then 0 else q.attempts end,
    next_attempt_at = case
      when q.requested_at > q.started_at then clock_timestamp()
      else clock_timestamp() + make_interval(mins => 2 * (1 << least(q.attempts, 5))) end,
    lease_until = null, claim_hash = null, finished_at = clock_timestamp(),
    outcome = left(p_outcome, 200), last_error = case when p_ok then null else left(p_error, 1000) end
  where q.source_id = p_source_id and q.status = 'running'
    and q.claim_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
  returning q.status into v_status;
  return coalesce(v_status, 'stale_claim');
end;
$function$;

-- Every minute: wake the worker only when there is work, nobody is working and the database is calm.
create or replace function public.dispatch_whatsapp_analysis_queue_v1()
returns text language plpgsql security definer set search_path to '' as $function$
declare v_token text;
begin
  if not exists (
    select 1 from public.whatsapp_analysis_queue q
    where (q.status = 'pending' and q.next_attempt_at <= clock_timestamp())
       or (q.status = 'running' and q.lease_until <= clock_timestamp())
  ) then return 'idle'; end if;
  if exists (
    select 1 from public.whatsapp_analysis_queue q where q.status = 'running' and q.lease_until > clock_timestamp()
  ) then return 'working'; end if;
  if (select count(*) from pg_catalog.pg_stat_activity a
      where a.state = 'active' and a.backend_type = 'client backend' and a.pid <> pg_catalog.pg_backend_pid()) >= 5
  then return 'database_busy'; end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.whatsapp_analysis_worker set
    token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'),
    token_expires_at = clock_timestamp() + interval '3 minutes'
  where id;
  perform net.http_post(
    url := 'https://dawaa-pharmacy.vercel.app/api/sales-intelligence-refresh-source',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-dawaa-queue-token', v_token),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  return 'dispatched';
end;
$function$;

-- Counts only, for the upload page.
create or replace function public.get_whatsapp_analysis_queue_status_v1()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if not coalesce(public.dawaa_current_actor_can(array['edit_reviews', 'approve_reviews', 'manage_conversation_evaluations']), false) then
    raise exception 'whatsapp_analysis_queue_not_authorized' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'pending', count(*) filter (where q.status = 'pending'),
    'running', count(*) filter (where q.status = 'running'),
    'retrying', count(*) filter (where q.status = 'pending' and q.last_error is not null),
    'failed', count(*) filter (where q.status = 'failed'),
    'done_today', count(*) filter (where q.status = 'done'
      and q.finished_at >= (date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo')))
    from public.whatsapp_analysis_queue q);
end;
$function$;

revoke all on function public.enqueue_whatsapp_analysis_v1(uuid[], text, boolean) from public, anon, authenticated;
revoke all on function public.claim_whatsapp_analysis_job_v1(text) from public, anon, authenticated;
revoke all on function public.finish_whatsapp_analysis_job_v1(text, uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.dispatch_whatsapp_analysis_queue_v1() from public, anon, authenticated;
revoke all on function public.get_whatsapp_analysis_queue_status_v1() from public;
grant execute on function public.enqueue_whatsapp_analysis_v1(uuid[], text, boolean) to service_role;
grant execute on function public.claim_whatsapp_analysis_job_v1(text) to service_role;
grant execute on function public.finish_whatsapp_analysis_job_v1(text, uuid, boolean, text, text) to service_role;
grant execute on function public.get_whatsapp_analysis_queue_status_v1() to anon, authenticated, service_role;

select cron.schedule('whatsapp-analysis-queue-v1', '* * * * *', 'select public.dispatch_whatsapp_analysis_queue_v1();');
