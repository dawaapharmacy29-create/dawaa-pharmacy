CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_card_v1(p_branch text, p_codes text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
  with prof as (
    select * from internal.cs_profiles_for_codes_v2(p_branch,p_codes)
  ),
  lead as (
    select f.* from public.cs_lead_followups_v1 f
    where f.code = any (p_codes) and f.branch=any(internal.cs_customer_scope_v2(p_branch,f.code))
    order by f.created_at desc limit 1
  ),
  team as (
    select q.queue_date, q.reach, public.dawaa_cs_task_result_label_v1(q.result) as result,
           (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id) as staff
    from public.customer_service_daily_queue_items q
    where q.customer_code = any (p_codes) and q.branch=any(internal.cs_customer_scope_v2(p_branch,q.customer_code)) and q.result is not null
    order by q.queue_date desc limit 1
  )
  select jsonb_build_object(
    'branches', internal.cs_customer_scope_v2(p_branch,p_codes[1]),
    'identity_review', exists(select 1 from public.cs_customer_profile_v1 p where p.code=p_codes[1] and p.branch<>p_branch) AND cardinality(internal.cs_customer_scope_v2(p_branch,p_codes[1]))=1,
    'phone', (select p.phone from prof p order by array_position(p_codes, p.code) limit 1),
    'profile_name', (select p.name from prof p order by array_position(p_codes, p.code) limit 1),
    'last_day', (select max(p.last_day) from prof p),
    'spend_365', (select round(sum(p.spend_365)) from prof p),
    'spend_30', (select round(sum(p.spend_30)) from prof p),
    'avg_month_prev', (select round(sum(p.avg_month_prev)) from prof p),
    'visits_365', (select sum(p.visits_365) from prof p),
    'med_gap', (select min(p.med_gap) from prof p),
    'expected_next', (select min(p.expected_next) from prof p),
    'stage', (select p.stage from prof p order by array_position(p_codes, p.code) limit 1),
    'tier', (select p.tier from prof p order by array_position(p_codes, p.code) limit 1),
    'tags', coalesce((select jsonb_agg(distinct t.tag) from public.cs_customer_tags_v1 t where t.code = any (p_codes)), '[]'::jsonb),
    'lead_last', (select jsonb_build_object('at', l.created_at, 'reach', l.reach, 'outcome', l.outcome, 'note', l.note,
                                            'next_on', l.next_on, 'staff', l.staff_name) from lead l),
    'team_last', (select jsonb_build_object('day', t.queue_date, 'reach', t.reach, 'result', t.result, 'staff', t.staff) from team t)
  );
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_search_v1(p_query text DEFAULT NULL::text, p_tag text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_q text := btrim(coalesce(p_query, ''));
  v_fold text := public.dawaa_ar_fold_v1(btrim(coalesce(p_query, '')));
  v_digits text := regexp_replace(coalesce(p_query, ''), '\D', '', 'g');
  v_tag text := public.dawaa_cs_clean_tag_v1(p_tag);
begin
  if v_q = '' and v_tag is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(x.card order by x.exact desc,x.spend desc nulls last)
    from (
      select p.spend_365 as spend, p.code = v_q as exact,
             jsonb_build_object('branch', p.branch, 'code', p.code, 'name', p.name,
                                'lists', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name))
                                                     from public.cs_lead_list_members_v1 m
                                                     join public.cs_lead_lists_v1 l on l.id = m.list_id and l.archived_at is null
                                                    where l.branch = any(internal.cs_customer_scope_v2(p.branch,p.code)) and p.code = any (m.codes)), '[]'::jsonb))
               || public.dawaa_cs_customer_card_v1(p.branch, array[p.code]) as card
      from internal.cs_display_profile_v2 p
      where (v_tag is null or exists (select 1 from public.cs_customer_tags_v1 t where t.code = p.code and t.tag = v_tag))
        and (
          v_q = ''
          or p.code = v_q
          or (length(v_fold) >= 2 and (public.dawaa_ar_fold_v1(p.name) like '%' || v_fold || '%'
            or exists (select 1 from public.cs_customer_profile_v1 b where b.code=p.code and b.branch=any(internal.cs_customer_scope_v2(p.branch,p.code)) and public.dawaa_ar_fold_v1(b.name) like '%'||v_fold||'%')))
          or (length(v_digits) >= 6 and regexp_replace(coalesce(p.phone, ''), '\D', '', 'g') like '%' || v_digits || '%')
        )
      order by (p.code = v_q) desc, p.spend_365 desc nulls last
      limit case when v_tag is not null and v_q = '' then 300 else 60 end
    ) x
  ), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_file_v1(p_branch text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_code text := btrim(coalesce(p_code, ''));
  v_from timestamptz := (((now() at time zone 'Africa/Cairo')::date-364)::timestamp at time zone 'Africa/Cairo');
  v_branches text[];
  v_metrics jsonb;
begin
  if v_code = '' then raise exception 'مفيش كود عميل'; end if;
  v_branches := internal.cs_customer_scope_v2(p_branch,v_code);
  v_metrics := internal.cs_purchase_metrics_v2(v_code,v_branches);
  return jsonb_build_object(
    'branches', v_branches,
    'identity_review', exists(select 1 from public.cs_customer_profile_v1 p where p.code=v_code and p.branch<>p_branch) and cardinality(v_branches)=1,
    'points_branch',p_branch,
    'profile', (select jsonb_build_object('name', p.name, 'phone', p.phone, 'first_day', p.first_day, 'last_day', p.last_day,
                  'visits_365', p.visits_365, 'spend_365', round(p.spend_365), 'spend_30', round(p.spend_30), 'med_gap', round(p.med_gap),
                  'expected_next', p.expected_next, 'stage', p.stage, 'tier', p.tier, 'last_contact_day', p.last_contact_day)
                || v_metrics || jsonb_build_object('stage',internal.cs_purchase_stage_v2(p.first_day,(v_metrics->>'last_day')::date,(v_metrics->>'visits_365')::int,(v_metrics->>'med_gap')::numeric,(v_metrics->>'spend_365')::numeric,(v_metrics->>'spend_30')::numeric,(v_metrics->>'avg_month_prev')::numeric,(v_metrics->>'visits_30')::int,(v_metrics->>'visits_month_prev')::numeric))
                from internal.cs_profiles_for_codes_v2(p_branch,array[v_code]) p),
    'state', (select to_jsonb(s) - 'computed_at' from public.cs_customer_state_v1 s where s.branch = any(v_branches) and s.code = v_code order by s.priority,(s.branch=p_branch) desc limit 1),
    'items', coalesce((select jsonb_agg(x order by x.n desc, x.last desc) from (
                select max(i.product_name) as name, count(*) as n, max(i.invoice_date)::date as last
                from public.sales_invoice_items_v21 i
                where i.customer_code = v_code and i.invoice_date > v_from and i.branch = any(v_branches) and i.product_name !~ '(توصيل|خدمة|delivery)'
                group by upper(btrim(i.product_name)) order by count(*) desc, max(i.invoice_date) desc limit 8) x), '[]'::jsonb),
    'doctors', coalesce((select jsonb_agg(x order by x.n desc) from (
                select coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) as name, count(*) as n, max(v.invoice_date)::date as last
                from public.dawaa_sales_invoices_dashboard_v1 v
                where v.customer_code = v_code and v.branch = any(v_branches) and v.invoice_date > v_from
                  and coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) is not null
                group by 1 order by 2 desc limit 3) x), '[]'::jsonb),
    'purchase_analysis',v_metrics,
    'contacts', coalesce((select jsonb_agg(x order by x.queue_date desc) from (
                select q.queue_date, q.source, q.reach, q.result, public.dawaa_cs_task_result_label_v1(q.result) as result_label,
                       nullif(btrim(coalesce(q.result_note, '')), '') as note,
                       (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id) as staff
                from public.customer_service_daily_queue_items q
                where q.branch = any(v_branches) and q.customer_key = 'c:' || v_code and q.result is not null
                order by q.queue_date desc limit 15) x), '[]'::jsonb),
    'contacts_total', (select count(*) from public.customer_service_daily_queue_items q
                       where q.branch = any(v_branches) and q.customer_key = 'c:' || v_code and q.result is not null),
    'groups', coalesce((select jsonb_agg(x order by x.request_day desc) from (
                select g.request_day, g.sender as doctor, g.kind, g.body
                from public.cs_group_followups g where g.branch = any(v_branches) and btrim(g.customer_code) = v_code
                order by g.request_day desc limit 10) x), '[]'::jsonb),
    'lead_followups', coalesce((select jsonb_agg(to_jsonb(f) - 'staff_account_id' order by f.created_at desc)
                from public.cs_lead_followups_v1 f where f.branch = any(v_branches) and f.code = v_code), '[]'::jsonb),
    'voice', coalesce((select jsonb_agg(to_jsonb(v) order by v.created_at desc) from public.cs_customer_voice_v1 v
                       where v.branch = any(v_branches) and v.customer_code = v_code), '[]'::jsonb),
    'points', (select jsonb_build_object(
                 'balance', round(coalesce(sum(case when l.transaction_type = 'debit' then -l.points_amount else l.points_amount end), 0)),
                 'last_credit', max(l.created_at) filter (where l.transaction_type <> 'debit'))
               from public.customer_points_ledger l where l.branch = p_branch and l.customer_code = v_code)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_lead_due_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('branch', d.branch, 'code', d.code, 'name', coalesce(m.name, p.name), 'phone', p.phone,
                                        'next_on', d.next_on, 'note', d.note, 'list', l.name, 'list_id', l.id) order by d.next_on, d.code)
    from (
      select distinct on (internal.cs_customer_display_branch_v2(f.branch,f.code), f.code) f.branch, f.code, f.next_on, f.note, f.list_id
      from public.cs_lead_followups_v1 f
      order by internal.cs_customer_display_branch_v2(f.branch,f.code), f.code, f.created_at desc,f.id desc
    ) d
    left join lateral internal.cs_profiles_for_codes_v2(d.branch,array[d.code]) p on true
    left join public.cs_lead_lists_v1 l on l.id = d.list_id
    left join public.cs_lead_list_members_v1 m on m.list_id = d.list_id and m.code = d.code
    where d.next_on is not null and d.next_on <= (now() at time zone 'Africa/Cairo')::date
  ), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_history_scoped_v2(p_branch text,p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false);
  v_code text := btrim(coalesce(p_code, ''));
  v_from timestamptz := (((now() at time zone 'Africa/Cairo')::date-364)::timestamp at time zone 'Africa/Cairo');
  v_branches text[];
begin
  if v_code = '' then
    raise exception 'مفيش كود عميل';
  end if;
  if p_branch not in ('فرع شكري','فرع الشامي') then raise exception 'اختاري الفرع'; end if;
  v_branches := internal.cs_customer_scope_v2(p_branch,v_code);
  return jsonb_build_object(
    'invoices', coalesce((
      select jsonb_agg(x order by x.day desc, x.number desc)
      from (
        select (v.invoice_date at time zone 'Africa/Cairo')::date as day, v.branch, coalesce(v.invoice_number, v.invoice_no::text) as number,
               round(coalesce(v.net_amount,v.total_amount,0),2) as amount,
               coalesce(nullif(v.normalized_seller_name, ''), v.seller_name) as seller
        from public.dawaa_sales_invoices_dashboard_v1 v
        where v.customer_code = v_code and v.invoice_date > v_from
          and v.branch = any(v_branches)
        order by v.invoice_date desc
        limit 120
      ) x
    ), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(x)
      from (
        select (i.invoice_date at time zone 'Africa/Cairo')::date as day, i.branch, i.invoice_number as number, btrim(i.product_name) as name,
               coalesce(i.quantity, 1) as qty, round(coalesce(i.line_total, i.unit_price, 0)) as value
        from public.sales_invoice_items_v21 i
        where i.customer_code = v_code and i.branch = any(v_branches) and i.invoice_date > v_from
        order by i.invoice_date desc
        limit 1500
      ) x
    ), '[]'::jsonb),
    'lead_followups', coalesce((
      select jsonb_agg(jsonb_build_object('at', f.created_at, 'branch', f.branch, 'reach', f.reach, 'outcome', f.outcome,
                                          'note', f.note, 'next_on', f.next_on, 'staff', f.staff_name)
                       order by f.created_at desc)
      from public.cs_lead_followups_v1 f where f.code = v_code and f.branch=any(v_branches)
    ), '[]'::jsonb)
  );
end $function$;

REVOKE ALL ON FUNCTION public.dawaa_cs_customer_history_scoped_v2(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dawaa_cs_customer_history_scoped_v2(text,text) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_history_v1(p_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public','pg_catalog' AS $$
DECLARE a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(false); b text; n integer;
BEGIN
  SELECT count(*),min(branch) INTO n,b FROM internal.cs_display_profile_v2 WHERE code=btrim(p_code);
  IF n>1 THEN RAISE EXCEPTION 'الكود محتاج مراجعة الهوية: افتحي ملف العميل من الفرع الصحيح'; END IF;
  IF n=0 THEN
    SELECT count(DISTINCT branch),min(branch) INTO n,b FROM public.dawaa_sales_invoices_dashboard_v1 WHERE customer_code=btrim(p_code) AND branch IN ('فرع شكري','فرع الشامي');
    IF n>1 THEN RAISE EXCEPTION 'الكود محتاج مراجعة الهوية: اختاري الفرع'; END IF;
  END IF;
  RETURN public.dawaa_cs_customer_history_scoped_v2(coalesce(b,'فرع شكري'),p_code);
END $$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_state_refresh_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare v_today date := (now() at time zone 'Africa/Cairo')::date; v_n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('dawaa-cs-projection-refresh-v1',0));
  create temporary table cs_st on commit drop as
  with both_branches as (
    -- كود العميل واحد في الفرعين: اللي اشترى من الفرع التاني مابعدش.
    select b.branch,b.code,b.last_day last_any,b.visits_365 visits_any,b.med_gap gap_any,b.visits_30 v30,
           b.visits_month_prev vprev,b.spend_30 s30,b.avg_month_prev sprev
    from internal.cs_operational_profile_v2 b
  ),
  branch_rank as materialized (
    select p.branch,p.code,row_number() over(partition by p.branch order by p.spend_365 desc nulls last,p.code) brank
    from public.cs_customer_profile_v1 p where p.is_person and p.code not in ('7','5','10','20','54','170','4902','12820')
  ), p as (
    select p.*, b.last_any, b.visits_any, b.gap_any, b.v30, b.vprev,
           case
             when p.stage in ('new', 'lost', 'one_time') then null
             -- اشترى كام مرة بس: مالوش معاد نقيس عليه.
             when b.visits_any between 3 and 5 and v_today - b.last_any > 30 then 'few'
             when b.visits_any > 5 and v_today - b.last_any > greatest(b.gap_any + 5, b.gap_any * 1.5) then 'absent'
             -- لسه بييجي: مايتحسبش بيبعد إلا لو زياراته ومشترياته قلّوا هما الاتنين.
             when b.vprev >= 3 and b.v30 <= 0.6 * b.vprev and b.s30 < 0.5 * b.sprev then 'less'
           end as slip,
           br.brank
    from internal.cs_operational_profile_v2 p join both_branches b on b.code = p.code and b.branch=p.branch
    join branch_rank br on br.branch=p.branch and br.code=p.code
    where p.is_person and p.code not in ('7', '5', '10', '20', '54', '170', '4902', '12820')
  ),
  c as (
    select distinct on (v.branch, v.customer_code) v.branch, v.customer_code, v.body, v.created_at
    from public.cs_customer_voice_v1 v
    where v.status = 'open' and v.kind = 'complaint' and v.customer_code is not null
    order by v.branch, v.customer_code, v.created_at desc
  ),
  s as (
    select p.branch, p.code, p.name, p.phone, p.spend_365, p.brank <= 50 as vip,
      case
        when c.customer_code is not null then 'complaint'
        when p.branch<>p.display_branch then null
        when exists (select 1 from public.cs_customer_voice_v1 cv where cv.customer_code=p.code and cv.branch=any(internal.cs_customer_scope_v2(p.branch,p.code)) and cv.status='open' and cv.kind='complaint') then null
        when p.brank <= 50 and p.slip is not null then 'vip_slipping'
        when p.first_day >= v_today - 30 and coalesce(p.visits_365, 0) <= 1 then 'new_customer'
        when p.stage in ('due', 'at_risk', 'active') and p.expected_next is not null
             and p.last_any = p.last_day
             and v_today - p.expected_next >= greatest(3, round(coalesce(p.med_gap, 30) * 0.3)) then 'overdue'
        when p.stage = 'lapsed' and p.last_any = p.last_day and coalesce(p.visits_365, 0) >= 2 then 'winback'
      end as state,
      c.body as complaint, c.created_at as complaint_at, p.first_day, p.last_day, p.med_gap, p.expected_next,
      p.slip, p.last_any, p.visits_any, p.gap_any, p.v30, p.vprev
    from p left join c on c.branch = p.branch and c.customer_code = p.code
  )
  select s.branch, s.code, s.name, s.phone, s.state, s.vip, s.spend_365,
    case s.state when 'complaint' then 1 when 'vip_slipping' then 2 when 'new_customer' then 3 when 'overdue' then 4 else 5 end as priority,
    case when s.state = 'complaint' or s.vip then 'lead' else 'team' end as owner,
    case when s.state = 'new_customer' then case when v_today - s.first_day < 7 then 1 when v_today - s.first_day < 20 then 2 else 3 end end as step,
    case s.state
      when 'complaint' then 'عنده شكوى مفتوحة من ' || (v_today - (s.complaint_at at time zone 'Africa/Cairo')::date) || ' يوم'
                            || coalesce(': ' || left(s.complaint, 80), '')
      when 'vip_slipping' then 'من أهم ٥٠ عميل في الفرع، ' || case s.slip
        when 'less' then 'لسه بييجي بس أقل: ' || case s.v30 when 0 then 'ولا مرة' when 1 then 'مرة واحدة' when 2 then 'مرتين' else s.v30 || case when s.v30 <= 10 then ' مرات' else ' مرة' end end || ' آخر ٣٠ يوم، وكان حوالي ' || round(s.vprev) || ' في الشهر'
        when 'few' then 'اشترى ' || s.visits_any || ' مرات بس وبقاله ' || (v_today - s.last_any) || ' يوم'
        else 'متعود ييجي ' || case when round(s.gap_any) <= 1 then 'كل يوم' else 'كل ' || round(s.gap_any) || ' يوم' end
             || ' وبقاله ' || (v_today - s.last_any) || ' يوم' end
      when 'new_customer' then 'أول شرا من ' || (v_today - s.first_day) || ' يوم ولسه مارجعش'
      when 'overdue' then 'متعود ييجي كل ' || round(s.med_gap) || ' يوم وبقاله ' || (v_today - s.last_day) || ' يوم'
      else 'كان بييجي وبطّل: آخر مرة من ' || (v_today - s.last_day) || ' يوم'
    end as reason,
    case s.state when 'complaint' then (s.complaint_at at time zone 'Africa/Cairo')::date
                 when 'new_customer' then s.first_day else s.expected_next end as since
  from s where s.state is not null;

  delete from public.cs_customer_state_v1;
  insert into public.cs_customer_state_v1 (branch, code, name, phone, state, priority, owner, vip, step, reason, since, spend_365)
  select branch, code, name, phone, state, priority, owner, vip, step, reason, since, spend_365 from cs_st;
  get diagnostics v_n = row_count;
  return jsonb_build_object('rows', v_n, 'at', now());
end $function$;

CREATE OR REPLACE FUNCTION internal.refresh_cs_customer_projections_for_codes_v1(p_customer_codes text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  v_codes text[];
  v_profiles integer;
  v_profiles_removed integer;
  v_states integer;
  v_states_removed integer;
BEGIN
  IF coalesce(cardinality(p_customer_codes),0)>500 THEN RAISE EXCEPTION 'customer projection batch may not exceed 500 codes'; END IF;
  SELECT array_agg(DISTINCT btrim(code)) INTO v_codes
  FROM unnest(coalesce(p_customer_codes,ARRAY[]::text[])) t(code)
  WHERE nullif(btrim(code),'') IS NOT NULL;
  IF coalesce(cardinality(v_codes),0)=0 THEN RETURN jsonb_build_object('codes',0); END IF;

  -- Serialize with the existing nightly and hourly projection rebuilds.
  PERFORM pg_advisory_xact_lock(hashtextextended('dawaa-cs-projection-refresh-v1',0));

  DROP TABLE IF EXISTS pg_temp.cs_inc_profiles, pg_temp.cs_inc_states;
  CREATE TEMP TABLE cs_inc_profiles ON COMMIT DROP AS
  WITH all_sales AS MATERIALIZED (
  SELECT v.branch, btrim(v.customer_code) AS code,
         (v.invoice_date AT TIME ZONE 'Africa/Cairo')::date AS day,
         v.invoice_date, v.id,
         coalesce(v.net_amount, v.total_amount, 0) AS net,
         nullif(btrim(v.customer_name), '') AS name,
         nullif(regexp_replace(coalesce(nullif(v.whatsapp_phone, ''), nullif(v.customer_phone, ''), v.phone, ''), '\D', '', 'g'), '') AS phone,
         coalesce(v.customer_name, '') !~ '(صيدلي|مستشف|مصنع|شرك|دواء |عياد|مركز|معمل|مستوصف)'
           AND coalesce(v.invoice_category, '') NOT LIKE 'internal%'
           AND coalesce(v.customer_type, '') <> 'internal_account'
           AND NOT EXISTS (SELECT 1 FROM public.cs_excluded_customers_v1 x
                           WHERE x.branch = v.branch AND x.code = btrim(v.customer_code)) AS is_person
  FROM public.dawaa_sales_invoices_dashboard_v1 v
  WHERE nullif(btrim(v.customer_code), '') = ANY(v_codes)
    AND btrim(v.customer_code) <> '7'
    AND v.branch IN ('فرع شكري','فرع الشامي')
    AND v.invoice_date <= now()
),
recent AS (SELECT * FROM all_sales WHERE day >= v_today - 365),
daily AS (
  SELECT branch, code, day, sum(net) AS net FROM recent GROUP BY 1,2,3
),
gaps AS (
  SELECT *, day - lag(day) OVER (PARTITION BY branch,code ORDER BY day) AS gap FROM daily
),
activity AS (
  SELECT branch, code, count(*)::integer AS visits, max(day) AS last_day, v_today-max(day) AS since,
         CASE WHEN count(*) >= 3 THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) END AS med_gap,
         sum(net) AS spend_365,
         coalesce(sum(net) FILTER (WHERE day>=v_today-30),0) AS spend_30,
         coalesce(sum(net) FILTER (WHERE day>=v_today-180 AND day<v_today-30),0)/5.0 AS avg_month_prev,
         count(*) FILTER (WHERE day>=v_today-30)::integer AS visits_30,
         round(count(*) FILTER (WHERE day>=v_today-120 AND day<v_today-30)/3.0,1) AS visits_month_prev
  FROM gaps GROUP BY 1,2
),
latest AS (
  SELECT DISTINCT ON (branch,code) branch,code,name,phone,is_person
  FROM recent ORDER BY branch,code,invoice_date DESC,id DESC
),
first_purchase AS MATERIALIZED (SELECT branch,code,min(day) AS first_day FROM all_sales GROUP BY 1,2),
contact_rank AS (
  SELECT q.branch, substr(q.customer_key,3) AS code, q.queue_date, q.reach,
         row_number() OVER (PARTITION BY q.branch,q.customer_key ORDER BY q.queue_date DESC,q.updated_at DESC) AS rn
  FROM public.customer_service_daily_queue_items q
  WHERE q.branch IN ('فرع شكري','فرع الشامي')
    AND q.customer_key IN (SELECT 'c:'||unnest(v_codes))
    AND q.queue_date>=v_today-120 AND (q.result IS NOT NULL OR q.reach IS NOT NULL)
),
contact AS MATERIALIZED (
  SELECT branch,code,max(queue_date) AS last_contact_day,
         max(reach) FILTER (WHERE rn=1) AS last_reach,
         count(*) FILTER (WHERE queue_date>=v_today-30)::integer AS contacts_30,
         coalesce(min(rn) FILTER (WHERE coalesce(reach,'')<>'no_answer')-1,count(*))::integer AS no_answer_streak
  FROM contact_rank GROUP BY 1,2
),
master AS MATERIALIZED (
  SELECT coalesce(c.effective_branch,c.branch,c.branch_name) AS branch,
         btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,'')) AS code,
         nullif(regexp_replace(coalesce(nullif(c.normalized_phone,''),nullif(c.whatsapp_phone,''),nullif(c.phone,''),nullif(c.mobile,''),nullif(c.customer_phone,''),''),'\D','','g'),'') AS phone,
         c.id
  FROM public.customers c
  WHERE nullif(btrim(coalesce(c.effective_customer_code,c.customer_code,c.code,'')),'')=ANY(v_codes)
    AND c.merged_into_customer_id IS NULL AND NOT coalesce(c.is_duplicate,false)
),
rank_base AS (
  SELECT p.branch,p.code,p.spend_365 FROM public.cs_customer_profile_v1 p
  WHERE NOT(p.code=ANY(v_codes)) AND p.is_person
  UNION ALL
  SELECT a.branch,a.code,a.spend_365 FROM activity a JOIN latest l USING(branch,code) WHERE l.is_person
),
ranks AS MATERIALIZED (
  SELECT branch,code,rank() OVER(PARTITION BY branch ORDER BY spend_365 DESC)::integer AS rnk,
         percent_rank() OVER(PARTITION BY branch ORDER BY spend_365 DESC) AS pct
  FROM rank_base
)
SELECT a.branch,a.code,l.name,coalesce(l.phone,m.phone) AS phone,l.is_person,
       f.first_day,a.last_day,a.since,a.visits AS visits_365,
       round(a.spend_365,2) AS spend_365,round(a.spend_30,2) AS spend_30,round(a.avg_month_prev,2) AS avg_month_prev,
       round(a.med_gap::numeric,1) AS med_gap,
       CASE WHEN a.med_gap IS NOT NULL THEN a.last_day+round(a.med_gap)::integer END AS expected_next,
       CASE WHEN a.avg_month_prev>0 OR a.med_gap IS NOT NULL THEN round(100*(
         0.5*coalesce(least(1,a.spend_30/nullif(a.avg_month_prev,0)),0)
         +0.5*CASE WHEN a.med_gap IS NULL OR a.med_gap=0 THEN coalesce(least(1,a.spend_30/nullif(a.avg_month_prev,0)),0)
           ELSE greatest(0,least(1,1-(a.since-a.med_gap)/(2*a.med_gap))) END
       ))::integer END AS health,
       CASE WHEN f.first_day>=v_today-60 THEN 'new'
            WHEN a.since>120 THEN 'lost'
            WHEN a.since>=60 AND a.visits>=2 AND a.spend_365>=500 THEN 'lapsed'
            WHEN a.since>=60 THEN 'one_time'
            WHEN a.visits>=3 AND a.med_gap BETWEEN 3 AND 45 AND a.since BETWEEN a.med_gap AND a.med_gap+5 THEN 'due'
            WHEN a.visits>=3 AND a.med_gap BETWEEN 3 AND 45 AND a.since>a.med_gap+5 THEN 'at_risk'
            WHEN a.avg_month_prev>=300 AND a.spend_30<0.5*a.avg_month_prev THEN 'at_risk'
            ELSE 'active' END AS stage,
       CASE WHEN r.pct<=0.10 THEN 'A' WHEN r.pct<=0.30 THEN 'B' ELSE 'C' END AS tier,r.rnk AS value_rank,
       c.last_contact_day,c.last_reach,coalesce(c.no_answer_streak,0) AS no_answer_streak,coalesce(c.contacts_30,0) AS contacts_30,
       now() AS computed_at,a.visits_30,a.visits_month_prev
FROM activity a JOIN latest l USING(branch,code) JOIN first_purchase f USING(branch,code)
JOIN ranks r USING(branch,code)
LEFT JOIN contact c USING(branch,code)
LEFT JOIN LATERAL (SELECT m.phone FROM master m WHERE m.code=a.code AND (m.branch IS NULL OR m.branch=a.branch)
  AND m.phone IS NOT NULL ORDER BY (m.branch IS NULL),m.id LIMIT 1) m ON true
WHERE l.is_person;

  INSERT INTO public.cs_customer_profile_v1 (branch,code,name,phone,is_person,first_day,last_day,since,visits_365,spend_365,spend_30,avg_month_prev,med_gap,expected_next,health,stage,tier,value_rank,last_contact_day,last_reach,no_answer_streak,contacts_30,computed_at,visits_30,visits_month_prev)
  SELECT branch,code,name,phone,is_person,first_day,last_day,since,visits_365,spend_365,spend_30,avg_month_prev,med_gap,expected_next,health,stage,tier,value_rank,last_contact_day,last_reach,no_answer_streak,contacts_30,computed_at,visits_30,visits_month_prev FROM pg_temp.cs_inc_profiles WHERE true
  ON CONFLICT (branch, code) DO UPDATE SET
    name=EXCLUDED.name,
    phone=EXCLUDED.phone,
    is_person=EXCLUDED.is_person,
    first_day=EXCLUDED.first_day,
    last_day=EXCLUDED.last_day,
    since=EXCLUDED.since,
    visits_365=EXCLUDED.visits_365,
    spend_365=EXCLUDED.spend_365,
    spend_30=EXCLUDED.spend_30,
    avg_month_prev=EXCLUDED.avg_month_prev,
    med_gap=EXCLUDED.med_gap,
    expected_next=EXCLUDED.expected_next,
    health=EXCLUDED.health,
    stage=EXCLUDED.stage,
    tier=EXCLUDED.tier,
    value_rank=EXCLUDED.value_rank,
    last_contact_day=EXCLUDED.last_contact_day,
    last_reach=EXCLUDED.last_reach,
    no_answer_streak=EXCLUDED.no_answer_streak,
    contacts_30=EXCLUDED.contacts_30,
    computed_at=EXCLUDED.computed_at,
    visits_30=EXCLUDED.visits_30,
    visits_month_prev=EXCLUDED.visits_month_prev;
  GET DIAGNOSTICS v_profiles=ROW_COUNT;

  -- A corrected invoice can remove the last eligible visit. Remove ONLY the corresponding derived profile row.
  DELETE FROM public.cs_customer_profile_v1 p
  WHERE p.code=ANY(v_codes) AND p.branch IN ('فرع شكري','فرع الشامي')
    AND NOT EXISTS (SELECT 1 FROM pg_temp.cs_inc_profiles n WHERE n.branch=p.branch AND n.code=p.code);
  GET DIAGNOSTICS v_profiles_removed=ROW_COUNT;

  PERFORM internal.refresh_cs_unified_profiles_v2(v_codes);
  CREATE TEMP TABLE cs_inc_states ON COMMIT DROP AS
  with both_branches as (
    -- كود العميل واحد في الفرعين: اللي اشترى من الفرع التاني مابعدش.
    select b.branch,b.code,b.last_day last_any,b.visits_365 visits_any,b.med_gap gap_any,b.visits_30 v30,
           b.visits_month_prev vprev,b.spend_30 s30,b.avg_month_prev sprev
    from internal.cs_operational_profile_v2 b where b.code=any(v_codes)
  ),
  branch_rank as materialized (
    select p.branch,p.code,row_number() over (partition by p.branch order by p.spend_365 desc nulls last,p.code) as brank
    from public.cs_customer_profile_v1 p
    where p.is_person and p.code not in ('7','5','10','20','54','170','4902','12820')
  ),
  p as (
    select p.*, b.last_any, b.visits_any, b.gap_any, b.v30, b.vprev,
           case
             when p.stage in ('new', 'lost', 'one_time') then null
             -- اشترى كام مرة بس: مالوش معاد نقيس عليه.
             when b.visits_any between 3 and 5 and v_today - b.last_any > 30 then 'few'
             when b.visits_any > 5 and v_today - b.last_any > greatest(b.gap_any + 5, b.gap_any * 1.5) then 'absent'
             -- لسه بييجي: مايتحسبش بيبعد إلا لو زياراته ومشترياته قلّوا هما الاتنين.
             when b.vprev >= 3 and b.v30 <= 0.6 * b.vprev and b.s30 < 0.5 * b.sprev then 'less'
           end as slip,
           br.brank
    from internal.cs_operational_profile_v2 p join both_branches b on b.code = p.code and b.branch=p.branch
    join branch_rank br on br.branch=p.branch and br.code=p.code
    where p.is_person and p.code not in ('7', '5', '10', '20', '54', '170', '4902', '12820')
  ),
  c as (
    select distinct on (v.branch, v.customer_code) v.branch, v.customer_code, v.body, v.created_at
    from public.cs_customer_voice_v1 v
    where v.status = 'open' and v.kind = 'complaint' and v.customer_code = any(v_codes)
    order by v.branch, v.customer_code, v.created_at desc
  ),
  s as (
    select p.branch, p.code, p.name, p.phone, p.spend_365, p.brank <= 50 as vip,
      case
        when c.customer_code is not null then 'complaint'
        when p.branch<>p.display_branch then null
        when exists (select 1 from public.cs_customer_voice_v1 cv where cv.customer_code=p.code and cv.branch=any(internal.cs_customer_scope_v2(p.branch,p.code)) and cv.status='open' and cv.kind='complaint') then null
        when p.brank <= 50 and p.slip is not null then 'vip_slipping'
        when p.first_day >= v_today - 30 and coalesce(p.visits_365, 0) <= 1 then 'new_customer'
        when p.stage in ('due', 'at_risk', 'active') and p.expected_next is not null
             and p.last_any = p.last_day
             and v_today - p.expected_next >= greatest(3, round(coalesce(p.med_gap, 30) * 0.3)) then 'overdue'
        when p.stage = 'lapsed' and p.last_any = p.last_day and coalesce(p.visits_365, 0) >= 2 then 'winback'
      end as state,
      c.body as complaint, c.created_at as complaint_at, p.first_day, p.last_day, p.med_gap, p.expected_next,
      p.slip, p.last_any, p.visits_any, p.gap_any, p.v30, p.vprev
    from p left join c on c.branch = p.branch and c.customer_code = p.code
  )
  select s.branch, s.code, s.name, s.phone, s.state, s.vip, s.spend_365,
    case s.state when 'complaint' then 1 when 'vip_slipping' then 2 when 'new_customer' then 3 when 'overdue' then 4 else 5 end as priority,
    case when s.state = 'complaint' or s.vip then 'lead' else 'team' end as owner,
    case when s.state = 'new_customer' then case when v_today - s.first_day < 7 then 1 when v_today - s.first_day < 20 then 2 else 3 end end as step,
    case s.state
      when 'complaint' then 'عنده شكوى مفتوحة من ' || (v_today - (s.complaint_at at time zone 'Africa/Cairo')::date) || ' يوم'
                            || coalesce(': ' || left(s.complaint, 80), '')
      when 'vip_slipping' then 'من أهم ٥٠ عميل في الفرع، ' || case s.slip
        when 'less' then 'لسه بييجي بس أقل: ' || case s.v30 when 0 then 'ولا مرة' when 1 then 'مرة واحدة' when 2 then 'مرتين' else s.v30 || case when s.v30 <= 10 then ' مرات' else ' مرة' end end || ' آخر ٣٠ يوم، وكان حوالي ' || round(s.vprev) || ' في الشهر'
        when 'few' then 'اشترى ' || s.visits_any || ' مرات بس وبقاله ' || (v_today - s.last_any) || ' يوم'
        else 'متعود ييجي ' || case when round(s.gap_any) <= 1 then 'كل يوم' else 'كل ' || round(s.gap_any) || ' يوم' end
             || ' وبقاله ' || (v_today - s.last_any) || ' يوم' end
      when 'new_customer' then 'أول شرا من ' || (v_today - s.first_day) || ' يوم ولسه مارجعش'
      when 'overdue' then 'متعود ييجي كل ' || round(s.med_gap) || ' يوم وبقاله ' || (v_today - s.last_day) || ' يوم'
      else 'كان بييجي وبطّل: آخر مرة من ' || (v_today - s.last_day) || ' يوم'
    end as reason,
    case s.state when 'complaint' then (s.complaint_at at time zone 'Africa/Cairo')::date
                 when 'new_customer' then s.first_day else s.expected_next end as since
  from s where s.state is not null
  ;

  INSERT INTO public.cs_customer_state_v1 (branch,code,name,phone,state,vip,spend_365,priority,owner,step,reason,since,computed_at)
  SELECT branch,code,name,phone,state,vip,spend_365,priority,owner,step,reason,since,now() FROM pg_temp.cs_inc_states WHERE true
  ON CONFLICT (branch,code) DO UPDATE SET
    name=EXCLUDED.name,
    phone=EXCLUDED.phone,
    state=EXCLUDED.state,
    vip=EXCLUDED.vip,
    spend_365=EXCLUDED.spend_365,
    priority=EXCLUDED.priority,
    owner=EXCLUDED.owner,
    step=EXCLUDED.step,
    reason=EXCLUDED.reason,
    since=EXCLUDED.since,
    computed_at=EXCLUDED.computed_at;
  GET DIAGNOSTICS v_states=ROW_COUNT;

  -- Remove obsolete derived inactivity indicators, never an open complaint that lacks a profile.
  DELETE FROM public.cs_customer_state_v1 s
  WHERE s.code=ANY(v_codes) AND s.branch IN ('فرع شكري','فرع الشامي')
    AND NOT EXISTS (SELECT 1 FROM pg_temp.cs_inc_states n WHERE n.branch=s.branch AND n.code=s.code)
    AND NOT (s.state='complaint' AND EXISTS (SELECT 1 FROM public.cs_customer_voice_v1 v
      WHERE v.branch=s.branch AND v.customer_code=s.code AND v.status='open' AND v.kind='complaint'));
  GET DIAGNOSTICS v_states_removed=ROW_COUNT;

  RETURN jsonb_build_object('codes',cardinality(v_codes),'profiles_updated',v_profiles,
     'profiles_removed',v_profiles_removed,'states_updated',v_states,'states_removed',v_states_removed);
END
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_refresh_customer_profiles_v1()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_from timestamptz := ((now() at time zone 'Africa/Cairo')::date - 365)::timestamp at time zone 'Africa/Cairo';
  v_n integer;
begin
  -- Keep nightly reconciliation synchronized with incremental refresh.
  perform pg_advisory_xact_lock(hashtextextended('dawaa-cs-projection-refresh-v1',0));
  create temporary table cs_pd on commit drop as
  select v.branch, btrim(v.customer_code) as code, (v.invoice_date at time zone 'Africa/Cairo')::date as day,
         sum(coalesce(v.net_amount, v.total_amount, 0)) as net
  from public.dawaa_sales_invoices_dashboard_v1 v
  where v.invoice_date >= v_from and v.invoice_date <= now()
    and v.branch in ('فرع شكري', 'فرع الشامي')
    and nullif(btrim(v.customer_code), '') is not null and btrim(v.customer_code) <> '7'
  group by 1, 2, 3;

  create temporary table cs_pl on commit drop as
  select distinct on (v.branch, btrim(v.customer_code)) v.branch, btrim(v.customer_code) as code,
         nullif(btrim(v.customer_name), '') as name,
         nullif(regexp_replace(coalesce(nullif(v.whatsapp_phone, ''), nullif(v.customer_phone, ''), v.phone, ''), '\D', '', 'g'), '') as phone,
         coalesce(v.customer_name, '') !~ '(صيدلي|مستشف|مصنع|شرك|دواء |عياد|مركز|معمل|مستوصف)'
           and coalesce(v.invoice_category, '') not like 'internal%'
           and coalesce(v.customer_type, '') <> 'internal_account'
           and not exists (select 1 from public.cs_excluded_customers_v1 x where x.branch = v.branch and x.code = btrim(v.customer_code)) as is_person
  from public.dawaa_sales_invoices_dashboard_v1 v
  where v.invoice_date >= v_from and v.invoice_date <= now() and v.branch in ('فرع شكري', 'فرع الشامي')
    and nullif(btrim(v.customer_code), '') is not null and btrim(v.customer_code) <> '7'
  order by v.branch, btrim(v.customer_code), v.invoice_date desc;

  create temporary table cs_pf on commit drop as
  select v.branch, btrim(v.customer_code) as code, min((v.invoice_date at time zone 'Africa/Cairo')::date) as first_day
  from public.dawaa_sales_invoices_dashboard_v1 v
  where v.branch in ('فرع شكري', 'فرع الشامي')
    and v.invoice_date <= now()
    and btrim(v.customer_code) in (select code from cs_pd)
  group by 1, 2;

  create temporary table cs_pa on commit drop as
  with g as (select *, day - lag(day) over (partition by branch, code order by day) as gap from cs_pd)
  select branch, code, count(*)::integer as visits, max(day) as last_day, v_today - max(day) as since,
         case when count(*) >= 3 then percentile_cont(0.5) within group (order by gap) end as med_gap,
         sum(net) as spend_365,
         coalesce(sum(net) filter (where day >= v_today - 30), 0) as spend_30,
         coalesce(sum(net) filter (where day >= v_today - 180 and day < v_today - 30), 0) / 5.0 as avg_month_prev,
         count(*) filter (where day >= v_today - 30)::integer as visits_30,
         round(count(*) filter (where day >= v_today - 120 and day < v_today - 30) / 3.0, 1) as visits_month_prev
  from g group by 1, 2;

  create temporary table cs_pc on commit drop as
  with r as (
    select q.branch, substr(q.customer_key, 3) as code, q.queue_date, q.reach,
           row_number() over (partition by q.branch, q.customer_key order by q.queue_date desc, q.updated_at desc) as rn
    from public.customer_service_daily_queue_items q
    where q.customer_key like 'c:%' and q.queue_date >= v_today - 120 and (q.result is not null or q.reach is not null)
  )
  select branch, code,
         max(queue_date) as last_contact_day,
         max(reach) filter (where rn = 1) as last_reach,
         count(*) filter (where queue_date >= v_today - 30)::integer as contacts_30,
         coalesce(min(rn) filter (where coalesce(reach, '') <> 'no_answer') - 1, count(*))::integer as no_answer_streak
  from r group by 1, 2;

  delete from public.cs_customer_profile_v1;
  insert into public.cs_customer_profile_v1 (
    branch, code, name, phone, is_person, first_day, last_day, since, visits_365, spend_365, spend_30, avg_month_prev,
    med_gap, expected_next, health, stage, tier, value_rank, last_contact_day, last_reach, no_answer_streak, contacts_30,
    visits_30, visits_month_prev
  )
  select a.branch, a.code, l.name, l.phone, coalesce(l.is_person, true), coalesce(f.first_day, a.last_day), a.last_day,
         a.since, a.visits, round(a.spend_365, 2), round(a.spend_30, 2), round(a.avg_month_prev, 2),
         round(a.med_gap::numeric, 1), case when a.med_gap is not null then a.last_day + round(a.med_gap)::integer end,
         case when a.avg_month_prev > 0 or a.med_gap is not null then round(100 * (
           0.5 * coalesce(least(1, a.spend_30 / nullif(a.avg_month_prev, 0)), 0)
           + 0.5 * case when a.med_gap is null or a.med_gap = 0 then coalesce(least(1, a.spend_30 / nullif(a.avg_month_prev, 0)), 0)
                        else greatest(0, least(1, 1 - (a.since - a.med_gap) / (2 * a.med_gap))) end
         ))::integer end,
         case
           when coalesce(f.first_day, a.last_day) >= v_today - 60 then 'new'
           when a.since > 120 then 'lost'
           when a.since >= 60 and a.visits >= 2 and a.spend_365 >= 500 then 'lapsed'
           when a.since >= 60 then 'one_time'
           when a.visits >= 3 and a.med_gap between 3 and 45 and a.since between a.med_gap and a.med_gap + 5 then 'due'
           when a.visits >= 3 and a.med_gap between 3 and 45 and a.since > a.med_gap + 5 then 'at_risk'
           when a.avg_month_prev >= 300 and a.spend_30 < 0.5 * a.avg_month_prev then 'at_risk'
           else 'active'
         end,
         case when r.pct <= 0.10 then 'A' when r.pct <= 0.30 then 'B' else 'C' end,
         r.rnk,
         c.last_contact_day, c.last_reach, coalesce(c.no_answer_streak, 0), coalesce(c.contacts_30, 0),
         a.visits_30, a.visits_month_prev
  from cs_pa a
  left join cs_pl l on l.branch = a.branch and l.code = a.code
  left join cs_pf f on f.branch = a.branch and f.code = a.code
  left join cs_pc c on c.branch = a.branch and c.code = a.code
  join (
    select a2.branch, a2.code,
           rank() over (partition by a2.branch order by a2.spend_365 desc)::integer as rnk,
           percent_rank() over (partition by a2.branch order by a2.spend_365 desc) as pct
    from cs_pa a2
    left join cs_pl l2 on l2.branch = a2.branch and l2.code = a2.code
    where coalesce(l2.is_person, true)
  ) r on r.branch = a.branch and r.code = a.code;
  get diagnostics v_n = row_count;

  -- Most invoices carry no phone: fill it from the customer master (the branch's record first).
  update public.cs_customer_profile_v1 p
     set phone = m.phone
  from (
    select distinct on (b.branch, b.code) b.branch, b.code, b.phone
    from (
      select coalesce(c.effective_branch, c.branch, c.branch_name) as cbranch,
             btrim(coalesce(c.effective_customer_code, c.customer_code, c.code, '')) as code,
             nullif(regexp_replace(coalesce(nullif(c.normalized_phone, ''), nullif(c.whatsapp_phone, ''), nullif(c.phone, ''),
                    nullif(c.mobile, ''), nullif(c.customer_phone, ''), ''), '\D', '', 'g'), '') as phone
      from public.customers c
    ) m0
    cross join lateral (select br as branch, m0.code, m0.phone from unnest(array['فرع شكري', 'فرع الشامي']) br
                        where m0.cbranch is null or m0.cbranch = br) b
    where b.code <> '' and b.phone is not null
    order by b.branch, b.code, (m0.cbranch is null)
  ) m
  where p.phone is null and p.branch = m.branch and p.code = m.code;
  perform internal.refresh_cs_unified_profiles_v2(NULL);
  return v_n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_lead_customers_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  return jsonb_build_object(
    'customers', coalesce((
      select jsonb_agg(to_jsonb(x) - 'cv' || coalesce(x.cv, '{}'::jsonb) order by x.priority, x.spend_365 desc nulls last)
      from (
        select s.branch, s.code, s.name, s.phone, s.state, s.vip, s.reason, round(s.spend_365) as spend_365, s.priority,
               (select jsonb_build_object('day', q.queue_date, 'reach', q.reach, 'result', public.dawaa_cs_task_result_label_v1(q.result),
                                          'staff', (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id))
                  from public.customer_service_daily_queue_items q
                 where q.branch = any(internal.cs_customer_scope_v2(s.branch,s.code)) and q.customer_key = 'c:' || s.code and q.result is not null
                 order by q.queue_date desc limit 1) as team_last,
               (select jsonb_build_object(
                         'complaint', nullif(btrim(regexp_replace(coalesce(v.body, ''), '^\s*\d{1,6}\s*\n', '')), ''),
                         'complaint_id', v.id,
                         'complaint_at', v.created_at,
                         'complaint_team', (select jsonb_build_object('day', q.queue_date, 'result', public.dawaa_cs_task_result_label_v1(q.result), 'talked', q.result in ('done_ok', 'will_buy'),
                                                                     'staff', (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id))
                                              from public.customer_service_daily_queue_items q
                                             where q.branch = any(internal.cs_customer_scope_v2(s.branch,s.code)) and q.customer_key = 'c:' || s.code and q.result is not null
                                               and q.result <> 'complaint' and q.queue_date >= (v.created_at at time zone 'Africa/Cairo')::date
                                             order by q.queue_date desc limit 1))
                  from public.cs_customer_voice_v1 v
                 where v.branch = s.branch and v.customer_code = s.code and v.status = 'open' and v.kind = 'complaint'
                 order by v.created_at desc limit 1) as cv
        from (
          select distinct on (internal.cs_customer_display_branch_v2(s0.branch,s0.code),s0.code) s0.*
          from public.cs_customer_state_v1 s0 where s0.owner='lead'
          order by internal.cs_customer_display_branch_v2(s0.branch,s0.code),s0.code,s0.priority,s0.since desc nulls last,s0.branch
        ) s where s.owner='lead'
          and not exists (select 1 from public.cs_lead_followups_v1 f
                           where f.branch = any(internal.cs_customer_scope_v2(s.branch,s.code)) and f.code = s.code and f.created_at > now() - interval '7 days')
      ) x), '[]'::jsonb),
    'loose', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'branch', v.branch, 'body', v.body, 'at', v.created_at) order by v.created_at desc)
      from public.cs_customer_voice_v1 v
      where v.status = 'open' and v.kind = 'complaint' and nullif(btrim(coalesce(v.customer_code, '')), '') is null), '[]'::jsonb),
    'month', (
      select jsonb_build_object(
        'called', count(*),
        'answered', count(*) filter (where f.answered),
        'returned', count(*) filter (where exists (
            select 1 from public.dawaa_sales_invoices_dashboard_v1 i
             where i.customer_code = f.code and i.branch = any(internal.cs_customer_scope_v2(f.branch,f.code)) and i.invoice_date >= (((f.first_at at time zone 'Africa/Cairo')::date+1)::timestamp at time zone 'Africa/Cairo') and i.invoice_date < (((f.first_at at time zone 'Africa/Cairo')::date+31)::timestamp at time zone 'Africa/Cairo') and coalesce(i.net_amount,i.total_amount,0)>0)))
      from (select internal.cs_customer_display_branch_v2(f.branch,f.code) as branch, f.code, min(f.created_at) as first_at, bool_or(f.reach = 'answered') as answered
              from public.cs_lead_followups_v1 f where f.created_at > now() - interval '30 days'
             group by 1, 2) f),
    'recent', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from (select f.branch, f.code, coalesce(s.name, p.name) as name, f.reach, f.outcome, f.note, f.created_at,
                   exists (select 1 from public.dawaa_sales_invoices_dashboard_v1 i
                            where i.customer_code = f.code and i.branch = any(internal.cs_customer_scope_v2(f.branch,f.code)) and i.invoice_date >= (((f.created_at at time zone 'Africa/Cairo')::date+1)::timestamp at time zone 'Africa/Cairo') and i.invoice_date < (((f.created_at at time zone 'Africa/Cairo')::date+31)::timestamp at time zone 'Africa/Cairo') and coalesce(i.net_amount,i.total_amount,0)>0) as returned
              from public.cs_lead_followups_v1 f
              left join public.cs_customer_state_v1 s on s.branch = f.branch and s.code = f.code
              left join public.cs_customer_profile_v1 p on p.branch = f.branch and p.code = f.code
             where f.created_at > now() - interval '7 days'
             order by f.created_at desc limit 30) r), '[]'::jsonb)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.dawaa_cs_followup_report_v1(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog'
AS $function$
declare
  a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
  v_from timestamptz;
  v_to timestamptz;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 92 then
    raise exception 'اختاري فترة لحد ٣ شهور';
  end if;
  v_from := (p_from::timestamp) at time zone 'Africa/Cairo';
  v_to := ((p_to + 1)::timestamp) at time zone 'Africa/Cairo';
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'lead', (
      with f as (
        select f.* from public.cs_lead_followups_v1 f where f.created_at >= v_from and f.created_at < v_to
      ),
      c as (
        select internal.cs_customer_display_branch_v2(f.branch,f.code) as branch, f.code, min(f.created_at) as first_at, bool_or(f.reach = 'answered') as answered
        from f group by 1, 2
      ),
      back as (
        select c.*, s.n, s.value
        from c
        cross join lateral (
          select count(*) filter(where coalesce(i.net_amount,i.total_amount,0)>0) as n, round(sum(coalesce(i.net_amount,i.total_amount,0))) as value
          from public.dawaa_sales_invoices_dashboard_v1 i
          where i.customer_code = c.code and i.branch = any(internal.cs_customer_scope_v2(c.branch,c.code)) and i.invoice_date >= (((c.first_at at time zone 'Africa/Cairo')::date+1)::timestamp at time zone 'Africa/Cairo')
            and i.invoice_date < (((c.first_at at time zone 'Africa/Cairo')::date+31)::timestamp at time zone 'Africa/Cairo') and i.invoice_date<=now()
        ) s
      )
      select jsonb_build_object(
        'followups', (select count(*) from f),
        'customers', (select count(*) from c),
        'answered', (select count(*) from c where c.answered),
        'whatsapp', (select count(*) from f where f.reach = 'whatsapp'),
        'no_answer', (select count(*) from f where f.reach = 'no_answer'),
        'wrong_number', (select count(*) from f where f.reach = 'wrong_number'),
        'returned', (select count(*) from back where back.n > 0),
        'returned_value', (select coalesce(sum(back.value), 0) from back where back.n > 0),
        'by_outcome', coalesce((select jsonb_object_agg(o.outcome, o.n) from (select f.outcome, count(*) as n from f where f.outcome is not null group by 1) o), '{}'::jsonb),
        'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'n', d.n) order by d.day)
                              from (select (f.created_at at time zone 'Africa/Cairo')::date as day, count(*) as n from f group by 1) d), '[]'::jsonb),
        'rows', coalesce((
          select jsonb_agg(jsonb_build_object('at', f.created_at, 'branch', f.branch, 'code', f.code,
                                              'name', coalesce(m.name, p.name), 'reach', f.reach, 'outcome', f.outcome,
                                              'note', f.note, 'next_on', f.next_on, 'list', l.name, 'staff', f.staff_name,
                                              'returned', coalesce(b.n, 0) > 0) order by f.created_at desc)
          from (select * from f order by f.created_at desc limit 300) f
          left join public.cs_customer_profile_v1 p on p.branch = f.branch and p.code = f.code
          left join public.cs_lead_lists_v1 l on l.id = f.list_id
          left join public.cs_lead_list_members_v1 m on m.list_id = f.list_id and m.code = f.code
          left join back b on b.branch = internal.cs_customer_display_branch_v2(f.branch,f.code) and b.code = f.code
        ), '[]'::jsonb)
      )
    ),
    'team', (
      with q as (
        select q.* from public.customer_service_daily_queue_items q
        where q.queue_date between p_from and p_to and q.assigned_staff_id is not null
      ),
      per as (
        select q.assigned_staff_id as sid,
               count(*) as tasks,
               count(*) filter (where q.result is not null) as done,
               count(*) filter (where q.reach = 'answered') as answered,
               count(*) filter (where q.result = 'message_sent') as messages,
               count(*) filter (where q.outcome in ('ordered', 'will_buy', 'registered')) as positive,
               count(*) filter (where q.outcome = 'complaint') as complaints,
               count(*) filter (where q.result is not null and exists (
                 select 1 from public.dawaa_sales_invoices_dashboard_v1 i
                 where i.customer_code = q.customer_code and i.branch = any(internal.cs_customer_scope_v2(q.branch,q.customer_code)) and coalesce(i.net_amount,i.total_amount,0)>0 and i.invoice_date<=now()
                   and i.invoice_date >= ((q.queue_date + 1)::timestamp at time zone 'Africa/Cairo')
                   and i.invoice_date < ((q.queue_date + 31)::timestamp at time zone 'Africa/Cairo'))) as returned
        from q group by 1
      )
      select coalesce(jsonb_agg(jsonb_build_object(
               'staff_account_id', per.sid,
               'name', (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = per.sid),
               'tasks', per.tasks, 'done', per.done, 'answered', per.answered, 'messages', per.messages,
               'positive', per.positive, 'complaints', per.complaints, 'returned', per.returned) order by per.done desc), '[]'::jsonb)
      from per
    ),
    'lists', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'branch', l.branch, 'groups', g.groups) order by l.updated_at desc)
      from public.cs_lead_lists_v1 l
      cross join lateral (
        select jsonb_agg(jsonb_build_object('group', x.grp, 'customers', x.customers, 'contacted', x.contacted,
                                            'answered', x.answered, 'returned', x.returned) order by x.first_pos) as groups
        from (
          select coalesce(m.group_name, 'من غير مجموعة') as grp, min(m.position) as first_pos, count(*) as customers,
                 count(*) filter (where t.first_at is not null) as contacted,
                 count(*) filter (where t.answered) as answered,
                 count(*) filter (where t.first_at is not null and exists (
                   select 1 from public.dawaa_sales_invoices_dashboard_v1 i
                   where i.customer_code = any (m.codes) and i.branch = any(internal.cs_customer_scope_v2(l.branch,i.customer_code)) and coalesce(i.net_amount,i.total_amount,0)>0 and i.invoice_date>=(((t.first_at at time zone 'Africa/Cairo')::date+1)::timestamp at time zone 'Africa/Cairo') and i.invoice_date<(((t.first_at at time zone 'Africa/Cairo')::date+31)::timestamp at time zone 'Africa/Cairo') and i.invoice_date<=now())) as returned
          from public.cs_lead_list_members_v1 m
          left join lateral (
            select min(f.created_at) as first_at, bool_or(f.reach = 'answered') as answered
            from public.cs_lead_followups_v1 f
            where f.code = any (m.codes) and f.branch=any(internal.cs_customer_scope_v2(l.branch,f.code)) and f.created_at >= v_from and f.created_at < v_to
          ) t on true
          where m.list_id = l.id
          group by 1
        ) x
      ) g
      where l.archived_at is null
    ), '[]'::jsonb)
  );
end $function$;
CREATE OR REPLACE FUNCTION public.dawaa_cs_customers_export_v1(p_tag text DEFAULT NULL::text,p_list_id uuid DEFAULT NULL::uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public','pg_catalog' AS $$
DECLARE a public.staff_accounts:=public.dawaa_cs_tasks_actor_v1(true); v_tag text:=public.dawaa_cs_clean_tag_v1(p_tag);
BEGIN
  IF v_tag IS NULL AND p_list_id IS NULL THEN RAISE EXCEPTION 'اختاري تاج أو قايمة'; END IF;
  RETURN coalesce((
    WITH who AS MATERIALIZED (
      SELECT t.code,p.branch FROM public.cs_customer_tags_v1 t
      LEFT JOIN internal.cs_display_profile_v2 p ON p.code=t.code
      WHERE v_tag IS NOT NULL AND t.tag=v_tag
      UNION
      SELECT m.code,internal.cs_customer_display_branch_v2(l.branch,m.code)
      FROM public.cs_lead_list_members_v1 m JOIN public.cs_lead_lists_v1 l ON l.id=m.list_id
      WHERE p_list_id IS NOT NULL AND m.list_id=p_list_id
      LIMIT 2000
    ), records AS (
      SELECT w.code,p.name,p.phone,p.stage,p.first_day,p.last_day,p.visits_365,
             round(p.spend_365) AS spend_365,round(p.spend_30) AS spend_30,p.med_gap,
             array_to_string(internal.cs_customer_scope_v2(w.branch,w.code),' + ') AS branches,
             (SELECT string_agg(t.tag,'، ' ORDER BY t.tag) FROM public.cs_customer_tags_v1 t WHERE t.code=w.code) AS tags,
             (SELECT string_agg(x.name||' ×'||x.n,'، ' ORDER BY x.n DESC) FROM (
               SELECT max(btrim(i.product_name)) AS name,count(*) AS n FROM public.sales_invoice_items_v21 i
               WHERE i.customer_code=w.code AND i.branch=ANY(internal.cs_customer_scope_v2(w.branch,w.code))
                 AND i.invoice_date>now()-interval '365 days' AND i.product_name !~* '(توصيل|خدمة|delivery)'
               GROUP BY upper(btrim(i.product_name)) ORDER BY count(*) DESC LIMIT 6
             ) x) AS top_items,
             (SELECT jsonb_build_object('at',(f.created_at AT TIME ZONE 'Africa/Cairo')::date,'reach',f.reach,'outcome',f.outcome,'note',f.note,'next_on',f.next_on)
              FROM public.cs_lead_followups_v1 f WHERE f.code=w.code AND f.branch=ANY(internal.cs_customer_scope_v2(w.branch,w.code))
              ORDER BY f.created_at DESC,f.id DESC LIMIT 1) AS lead_last,
             (SELECT jsonb_build_object('day',q.queue_date,'result',public.dawaa_cs_task_result_label_v1(q.result),
                 'staff',(SELECT coalesce(sa.name,sa.username) FROM public.staff_accounts sa WHERE sa.id::text=q.assigned_staff_id))
              FROM public.customer_service_daily_queue_items q WHERE q.customer_code=w.code AND q.branch=ANY(internal.cs_customer_scope_v2(w.branch,w.code))
               AND q.result IS NOT NULL ORDER BY q.queue_date DESC,q.updated_at DESC LIMIT 1) AS team_last
      FROM who w LEFT JOIN internal.cs_display_profile_v2 p ON p.code=w.code AND p.branch=w.branch
    ) SELECT jsonb_agg(records ORDER BY spend_365 DESC NULLS LAST, code) FROM records
  ),'[]'::jsonb);
END $$;

-- Make tag chips and result counts agree, including ambiguous identities which must not be silently combined.
CREATE OR REPLACE FUNCTION public.dawaa_cs_customer_tags_v1()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public','pg_catalog' AS $$
DECLARE a public.staff_accounts:=public.dawaa_cs_tasks_actor_v1(true);
BEGIN
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('tag',t.tag,'customers',t.n) ORDER BY t.n DESC,t.tag)
    FROM (SELECT t.tag,count(*) n FROM public.cs_customer_tags_v1 t JOIN internal.cs_display_profile_v2 p ON p.code=t.code GROUP BY t.tag) t),'[]'::jsonb);
END $$;

-- Initialize confirmed cross-branch identities from existing branch profiles (safe on an empty staging DB).
select internal.refresh_cs_unified_profiles_v2(NULL);
