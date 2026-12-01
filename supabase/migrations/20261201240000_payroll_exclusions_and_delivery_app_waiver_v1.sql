-- Two owner decisions for the payroll sheet (1/12/2026):
--
-- 1. Some people are not paid through the system: the general manager every month, and two delivery staff who left
--    after a few days and are not paid for November. public.payroll_staff_exclusions_v1 lists them (month_cycle null =
--    every cycle) and get_dr_wael_fingerprints_v1 returns the cycle's list as «payroll_excluded», so the payroll sheet
--    leaves them out. Attendance is untouched: they still show on the fingerprints pages.
--
-- 2. Someone paid like delivery who never had a delivery-app account (the parking attendant) can't be mapped to a
--    rider, so the mapping, app snapshot, classification and monthly-evaluation checks could never clear. The override
--    row now has «delivery_app_not_required»: when set, those checks don't block and the pay is the approved hours.

create table if not exists public.payroll_staff_exclusions_v1 (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),
  month_cycle text check (month_cycle is null or month_cycle ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  reason text not null,
  created_by_name text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists payroll_staff_exclusions_v1_staff_cycle_uq
  on public.payroll_staff_exclusions_v1 (staff_id, coalesce(month_cycle, '*'));
alter table public.payroll_staff_exclusions_v1 enable row level security;
revoke all on table public.payroll_staff_exclusions_v1 from public, anon, authenticated;

alter table public.delivery_payroll_staff_overrides
  add column if not exists delivery_app_not_required boolean not null default false;

do $migration$
declare
  v_job record;
  v_def text;
begin
  for v_job in
    select * from (values
      ('public.get_dr_wael_fingerprints_v1(text)',
       $o$'incentives', v_incentives, 'movements', v_movements, 'manual_entries', v_manual);$o$,
       $n$'incentives', v_incentives, 'movements', v_movements, 'manual_entries', v_manual,
    'payroll_excluded', (
      select coalesce(jsonb_agg(distinct x.staff_id), '[]'::jsonb)
      from public.payroll_staff_exclusions_v1 x
      where x.month_cycle is null or x.month_cycle = v_cycle));$n$),
      ('public.dawaa_delivery_financial_preview_v1(uuid,text)',
       $o$  if not v_cycle_closed then
    v_blockers:=v_blockers||jsonb_build_array(jsonb_build_object('code','cycle_not_closed','cycle_end',v_end));
  end if;$o$,
       $n$  if exists(
      select 1 from (
        select o.delivery_app_not_required from public.delivery_payroll_staff_overrides o
        where o.staff_id=p_staff_id and o.effective_from<=v_end and (o.effective_to is null or o.effective_to>=v_start)
        order by o.effective_from desc,o.created_at desc limit 1
      ) ov where ov.delivery_app_not_required) then
    select coalesce(jsonb_agg(b),'[]'::jsonb) into v_blockers
    from jsonb_array_elements(v_blockers) b
    where b->>'code' not in ('delivery_identity_mapping_missing','delivery_activity_snapshot_missing',
                             'delivery_snapshot_not_post_cycle','delivery_classification_not_final',
                             'delivery_monthly_evaluation_missing');
    v_warnings:=v_warnings||jsonb_build_array(jsonb_build_object('code','delivery_app_not_required',
      'label','مالوش حساب على تطبيق الدليفري بقرار الإدارة؛ بيتحاسب على الساعات المعتمدة بس'));
  end if;

  if not v_cycle_closed then
    v_blockers:=v_blockers||jsonb_build_array(jsonb_build_object('code','cycle_not_closed','cycle_end',v_end));
  end if;$n$)
    ) t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_job.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, v_job.old_text, ''))) / length(v_job.old_text) <> 1 then
      raise exception 'payroll exclusions migration: anchor not found exactly once in %: %', v_job.fn, left(v_job.old_text, 80);
    end if;
    execute replace(v_def, v_job.old_text, v_job.new_text);
  end loop;
end;
$migration$;
