-- 1) A worked shift the daily summary cannot hold (it keeps one row per date) is paid as normal base hours.
-- 2) The delivery app's sync time is not payroll data, so it no longer makes a prepared snapshot stale.
create table if not exists public.delivery_payroll_extra_hours_v1 (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  work_date date not null,
  hours numeric not null check (hours > 0 and hours <= 24),
  counts_as_day boolean not null default false,
  first_in timestamptz,
  last_out timestamptz,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (staff_id, work_date, counts_as_day)
);
alter table public.delivery_payroll_extra_hours_v1 enable row level security;
revoke all on public.delivery_payroll_extra_hours_v1 from anon, authenticated;

do $mig$
declare v text; o text;
begin
  select pg_get_functiondef('public.dawaa_delivery_hours_truth_v1(uuid,text)'::regprocedure) into v;
  if v not like '%delivery_payroll_extra_hours_v1%' then
    o:=v; v:=replace(v,'v_unresolved_ot int:=0;','v_unresolved_ot int:=0; v_extra_hours numeric:=0; v_extra_days int:=0; v_extra jsonb:=''[]''::jsonb;');
    if v=o then raise exception 'anchor_declare'; end if;
    o:=v; v:=replace(v,'v_mode:=v_class->''cycle_terms''->>''hours_mode'';','v_mode:=v_class->''cycle_terms''->>''hours_mode'';
  select coalesce(sum(x.hours),0),count(*) filter(where x.counts_as_day)::int,
         coalesce(jsonb_agg(jsonb_build_object(''date'',x.work_date,''hours'',x.hours,''counts_as_day'',x.counts_as_day,''first_in'',x.first_in,''last_out'',x.last_out,''reason'',x.reason) order by x.work_date,x.counts_as_day),''[]''::jsonb)
    into v_extra_hours,v_extra_days,v_extra
  from public.delivery_payroll_extra_hours_v1 x
  where x.staff_id=p_staff_id and x.work_date between v_start and v_as_of;');
    if v=o then raise exception 'anchor_mode'; end if;
    o:=v; v:=replace(v,'    from d;','    from d;
    v_days:=v_days+v_extra_days; v_payable:=round(v_payable+v_extra_hours,2);');
    if v=o then raise exception 'anchor_fingerprint'; end if;
    o:=v; v:=replace(v,'  select count(*)::int into v_pending_days','  v_days:=v_days+v_extra_days; v_payable:=round(v_payable+v_extra_hours,2);

  select count(*)::int into v_pending_days');
    if v=o then raise exception 'anchor_standard'; end if;
    o:=v; v:=replace(v,'''hourly_rate_from_delivery_classification'',v_rate,','''hourly_rate_from_delivery_classification'',v_rate,''extra_hours'',v_extra,');
    if v=o then raise exception 'anchor_output'; end if;
    execute v;
  end if;
  select pg_get_functiondef('public.dawaa_jsonb_strip_generated_at_v1(jsonb)'::regprocedure) into v;
  if v not like '%synced_at%' then
    o:=v; v:=replace(v,'where e.key<>''generated_at''','where e.key not in (''generated_at'',''synced_at'')');
    if v=o then raise exception 'anchor_strip'; end if;
    execute v;
  end if;
end $mig$;
