-- العملاء الجداد اللي محتاجين كود اختفوا من شيت فريق خدمة العملاء من 12/12: الحد اليومي (60 لكل واحدة) كان بيتملي
-- بحالات الدكاترة والمتابعات المترحّلة، فكان بيقص العميل الجديد. العميل الجديد (مش المتابعة) بقى مابيتقصش.
CREATE OR REPLACE FUNCTION public.dawaa_cs_daily_cap_apply_v1(p_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $$
declare
  v_day date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
  s public.customer_service_daily_task_settings;
  v_max integer;
  v jsonb;
begin
  perform public.dawaa_cs_tasks_actor_v1(false);
  select * into s from public.customer_service_daily_task_settings where id = 1;
  v_max := greatest(coalesce(s.member_daily_max, 60), 10);
  drop table if exists pg_temp.cs_cap_cut;

  create temporary table cs_cap_cut on commit drop as
  with t as (
    select q.*,
           q.result is null and q.status = 'not_started'
             and q.source <> 'doctor_case' and not coalesce((q.metadata->>'complaint')::boolean, false)
             and not exists (select 1 from public.customer_service_followup_events e where e.queue_item_id = q.id)
             -- عميل جديد لسه محتاج كود وترحيب: ده تسجيل مش مكالمة، فمابيتقصش.
             and not (q.source in ('new_customer', 'uncoded_note') and not (q.metadata ? 'carried_from')) as cuttable,
           q.source in ('regular_due', 'declining') and not (q.metadata ? 'carried_from') as dropped
    from public.customer_service_daily_queue_items q
    where q.queue_date = v_day and q.assigned_staff_id is not null
      and q.assigned_staff_id is distinct from s.lead_staff_account_id
  ), ranked as (
    select t.*,
           row_number() over (
             partition by t.assigned_staff_id
             order by (not t.cuttable) desc,
                      coalesce((t.metadata->>'complaint')::boolean, false) desc,
                      (t.metadata ? 'carried_from') desc,
                      case t.source when 'new_customer' then 1 when 'uncoded_note' then 1 when 'incubation' then 2
                                    when 'request' then 3 when 'big_invoice' then 4 else 5 end,
                      coalesce((t.metadata->>'value')::numeric, 0) desc, t.id) as rn
    from t where not (t.dropped and t.cuttable)
  )
  select t.id, t.branch, nullif(btrim(t.customer_code), '') as code, t.source, 'dropped_source'::text as why
  from t where t.dropped and t.cuttable
  union all
  select r.id, r.branch, nullif(btrim(r.customer_code), ''), r.source, 'over_cap'
  from ranked r where r.cuttable and r.rn > v_max;

  insert into public.cs_skipped_calls_v1 (queue_date, branch, code, source, why)
  select v_day, c.branch, c.code, c.source, c.why from cs_cap_cut c where c.code is not null
  on conflict (queue_date, branch, code, source) do update set why = excluded.why;
  delete from public.customer_service_daily_queue_items q using cs_cap_cut c where q.id = c.id;

  select coalesce(jsonb_object_agg(why, n), '{}'::jsonb) into v
  from (select why, count(*) as n from cs_cap_cut group by 1) z;
  return v || jsonb_build_object('max', v_max);
end;
$$;
revoke all on function public.dawaa_cs_daily_cap_apply_v1(date) from public, anon, authenticated;
grant execute on function public.dawaa_cs_daily_cap_apply_v1(date) to anon, authenticated;
