
create function public.inventory_request_verified_closed_v1(p_fingerprint text)
returns boolean language plpgsql stable set search_path to 'public','pg_catalog' as $$
declare j jsonb;
begin
 if not exists(select 1 from public.inventory_request_group_closures_v1 c join public.customer_request_group_log_v1 g using(fingerprint) where c.fingerprint=p_fingerprint and c.reopened_at is null and g.status='delivered') then return false;end if;
 j:=public.inventory_request_group_readiness_v1(p_fingerprint);
 return coalesce((j->>'customer_verified')::boolean,false) and (j->>'total_items')::int>(j->>'excluded')::int and (j->>'linked')::int=(j->>'total_items')::int-(j->>'excluded')::int and (j->>'sold')::int=(j->>'linked')::int;
end $$;
revoke all on function public.inventory_request_verified_closed_v1(text) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.dawaa_cs_group_requests_reconcile_v1()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_n integer := 0;
  v_m integer := 0;
begin
  update public.customer_request_group_log_v1 g
     set bought_at = x.day, bought_net = x.net
  from (
    select g2.fingerprint, (v.invoice_date at time zone 'Africa/Cairo')::date as day,
           round(coalesce(v.net_amount, v.total_amount, 0), 2) as net,
           row_number() over (partition by g2.fingerprint order by v.invoice_date) as rn
    from public.customer_request_group_log_v1 g2
    join public.dawaa_sales_invoices_dashboard_v1 v
      on v.branch = g2.branch and btrim(v.customer_code) = btrim(g2.customer_code)
     and v.invoice_date > g2.sent_at and v.invoice_date < g2.sent_at + interval '7 days'
    where g2.bought_at is null and g2.customer_id is not null and g2.customer_id=public.inventory_request_exact_customer_v1(g2.branch,g2.customer_code,g2.customer_phone)
      and g2.sent_at >= now() - interval '30 days'
  ) x
  where x.rn = 1 and g.fingerprint = x.fingerprint;
  get diagnostics v_n = row_count;

  update public.customer_request_group_log_v1 g
     set followup_outcome = coalesce(q.outcome, q.result),
         followup_reason = q.reason_code,
         followup_note = nullif(btrim(coalesce(q.result_note, '')), ''),
         followup_by = q.by_name,
         followup_at = q.updated_at,
         status = case when g.status in ('new', 'sourcing') then
                    case coalesce(q.outcome, q.result)
                      when 'satisfied' then g.status
                      when 'done_ok' then g.status
                      when 'ordered' then 'notified'
                      when 'branch_notified' then 'notified'
                      when 'will_buy' then 'notified'
                      when 'not_needed' then 'cancelled'
                      when 'wants_item' then 'sourcing'
                      else g.status
                    end
                  else g.status end,
         status_by_name = case when g.status in ('new', 'sourcing')
                                and coalesce(q.outcome, q.result) in ('ordered', 'branch_notified',
                                                                      'will_buy', 'not_needed', 'wants_item')
                               then 'خدمة العملاء: ' || coalesce(q.by_name, '') else g.status_by_name end,
         status_at = case when g.status in ('new', 'sourcing')
                           and coalesce(q.outcome, q.result) in ('ordered', 'branch_notified',
                                                                 'will_buy', 'not_needed', 'wants_item')
                          then now() else g.status_at end
  from (
    select distinct on (x.metadata->>'group_followup') x.metadata->>'group_followup' as fp, x.outcome, x.result,
           x.reason_code, x.result_note, x.updated_at, sa.name as by_name
    from public.customer_service_daily_queue_items x
    left join public.staff_accounts sa on sa.id::text = x.assigned_staff_id
    where x.metadata ? 'group_followup' and x.result is not null
    order by x.metadata->>'group_followup', x.updated_at desc
  ) q
  where g.fingerprint = q.fp and g.followup_at is distinct from q.updated_at;
  get diagnostics v_m = row_count;
  return v_n + v_m;
end;
$function$;
CREATE OR REPLACE FUNCTION public.dawaa_cs_group_requests_update_v1(p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_name text := coalesce(nullif(btrim(a.name), ''), a.username);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  r jsonb;
  g public.customer_request_group_log_v1;
  v_status text;
  v_items jsonb;
  v_task uuid;
  v_cust record;
  v_what text;
  v_ready jsonb;
  v_phone text;
  v_member text;
  v_saved int := 0;
  v_tasks int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    select * into g from public.customer_request_group_log_v1 where fingerprint = r->>'fingerprint' for update;
    if not found then continue; end if;
    v_status := coalesce(nullif(r->>'status', ''), g.status);
    if v_status not in ('new', 'sourcing', 'available', 'notified', 'delivered', 'cancelled') then
      raise exception 'group_invalid_status';
    end if;
    v_items := case when jsonb_typeof(r->'items') = 'array' then r->'items' else g.items end;

    if exists(select 1 from public.inventory_request_group_closures_v1 c where c.fingerprint=g.fingerprint and c.reopened_at is null)
       and (v_status is distinct from g.status or v_items is distinct from g.items) then
      raise exception 'الطلب مغلق بمطابقة البيع؛ أعد فتحه من متابعة التوفير والبيع أولاً';
    end if;
    if v_items is distinct from g.items and (exists(select 1 from public.inventory_request_item_links_v1 l where l.fingerprint=g.fingerprint) or exists(select 1 from public.inventory_request_fulfillment_events_v1 e where e.fingerprint=g.fingerprint and e.voided_at is null)) then
      raise exception 'البنود مرتبطة بأدلة مخزون أو بيع؛ راجع الربط من مركز المخزون أولاً';
    end if;
    if v_status='delivered' and g.status<>'delivered' then
      raise exception 'سجل نتيجة التواصل في مهمة خدمة العملاء؛ إغلاق الطلب بعد مطابقة بيع البنود من متابعة التوفير والبيع';
    end if;
    if v_status='available' and g.notify_task_id is null then
      v_ready:=public.inventory_request_group_readiness_v1(g.fingerprint);
      if v_items is distinct from g.items or coalesce((v_ready->>'can_notify')::boolean,false) is not true then
        raise exception 'راجع كود الصنف والكمية والعميل والرصيد الصالح أولاً من مركز المخزون';
      end if;
      select coalesce(nullif(btrim(g.customer_phone),''),nullif(btrim(c.phone),'')) into v_phone from public.customers c where c.id=g.customer_id;
      if length(regexp_replace(coalesce(v_phone,''),'\D','','g'))<10 then raise exception 'هاتف العميل غير مؤكد';end if;
      v_member:=public.dawaa_cs_branch_member_v1(g.branch,v_today);
      if v_member is null or not exists(select 1 from public.staff_accounts sa where sa.id::text=v_member and sa.active and sa.can_login and coalesce(sa.is_active,true) and coalesce(sa.status,'active')='active') then raise exception 'لا يوجد موظف خدمة عملاء نشط متاح للتكليف';end if;
    end if;

    insert into public.cs_group_request_log (fingerprint, before, after, by_id, by_name)
    values (g.fingerprint, jsonb_build_object('status', g.status, 'items', g.items, 'note', g.status_note),
            r - 'fingerprint', a.id, v_name);

    update public.customer_request_group_log_v1
       set status = v_status, items = v_items,
           status_note = case when r ? 'note' then nullif(btrim(r->>'note'), '') else status_note end,
           status_by = a.id, status_by_name = v_name, status_at = now()
     where fingerprint = g.fingerprint;
    v_saved := v_saved + 1;

    if v_status = 'available' and g.notify_task_id is null then
      select coalesce(c.display_name,c.name,g.customer_name) name,v_phone phone into v_cust from public.customers c where c.id=g.customer_id;
      v_what := coalesce(
        (select string_agg(coalesce(x->>'name', '') || coalesce(' × ' || nullif(x->>'qty', ''), ''), '، ')
         from jsonb_array_elements(v_items) x where nullif(btrim(x->>'name'), '') is not null),
        g.details, 'الطلب');
      insert into public.customer_service_daily_queue_items as t
        (queue_date, branch, customer_key, customer_id, customer_code, customer_name, customer_phone, source, priority, reason, status,
         assigned_staff_id, next_followup_date, created_by, created_by_name, metadata)
      values (v_today, g.branch,
              case when g.customer_code is not null then 'c:' || g.customer_code
                   else 'p:' || right(regexp_replace(g.customer_phone, '\D', '', 'g'), 10) end,
              g.customer_id::text,g.customer_code, coalesce(g.customer_name, v_cust.name, g.customer_code, g.customer_phone),
              v_phone,
              'request', '1', 'طلبه اتوفر: ' || left(v_what, 250), 'not_started',
              v_member, v_today, a.id::text, v_name,
              jsonb_build_object('group_request', g.fingerprint,'inventory_verified_notification',true))
      on conflict (queue_date, branch, customer_key) do nothing
      returning id into v_task;
      if v_task is null then raise exception 'توجد مهمة لهذا العميل اليوم؛ راجعها قبل إضافة مهمة أخرى';end if;
      update public.customer_request_group_log_v1 set notify_task_id = v_task where fingerprint = g.fingerprint;
      v_tasks := v_tasks + 1;
    end if;
  end loop;
  return jsonb_build_object('saved', v_saved, 'tasks', v_tasks);
end;
$function$;
CREATE OR REPLACE FUNCTION public.dawaa_cs_group_requests_outcome_v1(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_group_actor_v1();
  v_to date := coalesce(p_to, (now() at time zone 'Africa/Cairo')::date);
  v_from date := coalesce(p_from, v_to - 30);
begin
  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'branches', (
      select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.branch), '[]'::jsonb)
      from (
        select g.branch,
               count(*) as total,
               count(*) filter (where g.bought_at <= g.request_day + 3) as bought_3d,
               count(*) filter (where g.bought_at is not null) as bought_7d,
               count(*) filter (where g.followup_outcome is not null) as followed,
               count(*) filter (where g.followup_outcome in ('satisfied', 'done_ok')) as got_it,
               count(*) filter (where g.followup_outcome in ('ordered', 'branch_notified', 'will_buy')) as will_buy,
               count(*) filter (where g.followup_outcome = 'not_needed') as not_needed,
               count(*) filter (where g.followup_outcome in ('no_answer', 'wrong_number')) as no_answer,
               count(*) filter (where g.followup_reason = 'item_missing') as item_missing,
               count(*) filter (where g.followup_reason = 'other_pharmacy') as other_pharmacy,
               count(*) filter (where g.status = 'delivered') as delivered,
               count(*) filter (where g.status='delivered' and public.inventory_request_verified_closed_v1(g.fingerprint)) as verified_delivered,
               count(*) filter (where g.status='delivered' and not public.inventory_request_verified_closed_v1(g.fingerprint)) as reported_delivered,
               count(*) filter (where g.status in ('new','sourcing','available','notified')) as open_requests,
               count(*) filter (where g.status = 'cancelled') as cancelled,
               count(*) filter (where g.status in ('new', 'sourcing', 'available') and g.bought_at is null
                                  and g.followup_outcome is null) as open_unknown
        from public.customer_request_group_log_v1 g
        where g.request_day between v_from and v_to
        group by g.branch
      ) t
    )
  );
end;
$function$;
