-- Keep overtime pending when the branch sales upload cannot be verified.
create or replace function public.dr_wael_overtime_auto_choice_v1(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_catalog'
as $function$
declare
  v_ot public.staff_overtime_approvals%rowtype;
  v_ev jsonb;
  v_after int;
  v_late int;
  v_res text;
  v_start timestamptz;
  v_end timestamptz;
  v_relief timestamptz;
  v_relief_name text;
  v_handover_end timestamptz;
  v_ho int := 0;
  v_alone int := 0;
  v_paid int;
  v_warehouse boolean;
  v_branch int;
  v_own int;
  v_parts text[] := '{}';
  v_with text;
  v_request text;
  v_group text;
begin
  select * into v_ot from public.staff_overtime_approvals where id = p_id and status = 'pending';
  if not found then return jsonb_build_object('action', 'skip', 'why', 'decided'); end if;
  v_ev := public.overtime_decision_evidence_v3(p_id);
  if coalesce((v_ev->>'evidence_available')::boolean, false) is false then
    return jsonb_build_object('action', 'ask', 'why', 'مفيش بيانات كفاية عن الوقت ده');
  end if;
  v_after := greatest(coalesce((v_ev->'attendance_truth'->>'raw_post_shift_minutes')::int, 0), 0);
  v_late := greatest(coalesce((v_ev->'attendance_truth'->>'late_minutes')::int, 0), 0);
  v_res := v_ev->'attendance_truth'->>'resolution_status';
  v_start := (v_ev->'attendance_truth'->>'scheduled_end_at')::timestamptz;
  v_end := v_start + v_after * interval '1 minute';

  select coalesce(nullif(r.note, ''), '') into v_request
  from public.dr_wael_overtime_requests_v1 r
  where r.staff_id = v_ot.staff_id and r.cancelled_at is null
    and v_ot.attendance_date between r.from_date and r.to_date
  limit 1;
  if found and v_after > 20 then
    return jsonb_build_object('action', 'approve',
      'minutes', v_after, 'why', 'انت اللي طالب منه يقعد' || case when v_request <> '' then ' (' || v_request || ')' else '' end);
  end if;
  if v_after <= 20 then
    return jsonb_build_object('action', 'reject', 'why', format('قعد بعد الشيفت %s د بس، و20 دقيقة أو أقل مابتتحسبش', v_after));
  end if;
  if coalesce(v_res, '') not in ('on_time', 'late', 'very_late', 'on_time_with_permission', 'worked_on_off') then
    return jsonb_build_object('action', 'ask', 'why', 'اليوم مش مظبوط على الجدول');
  end if;
  if v_late > 20 and v_after - v_late <= 20 then
    return jsonb_build_object('action', 'reject', 'why', format('جه متأخر %s د وقعد بعده %s د: ده تعويض للتأخير مش أوفر تايم', v_late, v_after));
  end if;
  if v_after > 180 then
    return jsonb_build_object('action', 'ask', 'why', format('قعد بعد الشيفت %s د، أكتر من 3 ساعات', v_after));
  end if;

  v_warehouse := v_ev->>'comparison_group' = 'warehouse';
  v_group := case when v_warehouse then 'المخزن' else 'فئته' end;

  create temporary table if not exists pg_temp.ot_people (name text, fi timestamptz, lo timestamptz) on commit drop;
  truncate pg_temp.ot_people;
  insert into pg_temp.ot_people
  select p->>'name', (p->>'first_in')::timestamptz, (p->>'last_out')::timestamptz
  from jsonb_array_elements(coalesce(v_ev->'staffing'->'people', '[]'::jsonb)) p
  where not coalesce((p->>'is_current_employee')::boolean, false);
  insert into pg_temp.ot_people
  select s.name, a.first_in, a.last_out
  from public.attendance_daily_summary a
  join public.staff s on s.id = a.staff_id
  where a.attendance_date between v_ot.attendance_date - 1 and v_ot.attendance_date + 1
    and a.status <> 'approved' and a.staff_id <> v_ot.staff_id
    and a.first_in is not null and a.last_out is not null
    and a.first_in < v_end and a.last_out > v_start
    and case
      when v_warehouse then public.hr_is_warehouse_staff_v1(s.id)
      else not public.hr_is_warehouse_staff_v1(s.id)
        and public.hr_branch_key_v3(coalesce(a.branch, s.branch)) = public.hr_branch_key_v3(v_ev->>'branch')
        and public.hr_staff_role_group_v3(s.role, s.name) = v_ev->>'role_group'
    end;

  select fi, name into v_relief, v_relief_name from pg_temp.ot_people
  where fi >= v_start - interval '30 minutes' and lo > v_start and fi < v_end
  order by fi limit 1;
  v_handover_end := case when v_relief is null then v_start else greatest(v_relief, v_start) + interval '30 minutes' end;

  select count(*) filter (where not covered and t < v_handover_end), count(*) filter (where not covered and t >= v_handover_end)
  into v_ho, v_alone
  from (
    select t, exists (
      select 1 from pg_temp.ot_people p
      where t >= greatest(case when p.fi >= v_start - interval '30 minutes' then p.fi + interval '30 minutes' else p.fi end, v_start)
        and t < p.lo) covered
    from generate_series(v_start, v_end - interval '1 minute', interval '1 minute') t
  ) m;

  select string_agg(name || ' ' || n || ' د', '، ') into v_with
  from (
    select p.name, count(*) n
    from generate_series(v_start, v_end - interval '1 minute', interval '1 minute') t
    join pg_temp.ot_people p
      on t >= greatest(case when p.fi >= v_start - interval '30 minutes' then p.fi + interval '30 minutes' else p.fi end, v_start)
     and t < p.lo
    group by p.name
  ) w;

  if v_relief is not null then
    v_parts := v_parts || format('%s جه %s واستلم منه%s', v_relief_name,
      to_char(v_relief at time zone 'Africa/Cairo', 'HH24:MI'),
      case when v_ho > 0 then format(' (%s د انتظار وتسليم)', v_ho) else '' end);
  end if;
  if v_with is not null then
    v_parts := v_parts || format('كان معاه من %s %s', v_group, v_with);
  end if;

  v_paid := v_ho;
  if v_alone > 10 then
    if v_warehouse then
      if v_paid <= 20 then
        return jsonb_build_object('action', 'ask',
          'why', array_to_string(v_parts || format('فضل في المخزن %s د لوحده، ومفيش مبيعات نحكم بيها', v_alone), ' · '));
      end if;
      v_parts := v_parts || format('%s د لوحده في المخزن بعد التسليم مش متحسبين', v_alone);
    else
      v_branch := (v_ev->'sales'->'branch_overtime'->>'invoice_count')::int;
      v_own := case when coalesce((v_ev->'sales'->>'employee_attribution_available')::boolean, false)
        then coalesce((v_ev->'sales'->'employee_overtime'->>'invoice_count')::int, 0) end;
      if coalesce(v_branch, 0) <= 0 then
        -- An empty slice is not proof of a completed branch upload. Use the end of
        -- the actual overtime window so overnight shifts wait for the correct file.
        if now() < (((v_end at time zone 'Africa/Cairo')::date + 1) + time '10:00') at time zone 'Africa/Cairo' then
          return jsonb_build_object('action', 'ask', 'why', 'مستني رفع ملف مبيعات الفرع تاني يوم حوالي 10 صباحًا');
        end if;
        return jsonb_build_object('action', 'ask', 'why', 'صفر فواتير في الفترة. راجع اكتمال ملف الفرع قبل القرار');
      elsif v_own = 0 then
        return jsonb_build_object('action', 'ask', 'why', 'فيه مبيعات للفرع، لكن مفيش فاتورة منسوبة للموظف. راجع التسليم والتغطية');
      else
        v_paid := v_paid + v_alone;
        v_parts := v_parts || format('لوحده من %s %s د والفرع شغال', v_group, v_alone);
      end if;
    end if;
  end if;
  if v_late > 20 then
    v_parts := v_parts || format('التأخير %s د بيتخصم لوحده', v_late);
  end if;
  if v_paid <= 20 then
    return jsonb_build_object('action', 'reject',
      'why', coalesce(nullif(array_to_string(v_parts, ' · '), ''), 'مفيش سبب يخليه يقعد') || '، ومحدش طلب منه يقعد');
  end if;
  if v_paid >= v_after - 10 then
    return jsonb_build_object('action', 'approve',
      'minutes', v_after, 'why', array_to_string(v_parts, ' · ') || format(' · يتحسب %s د', v_after));
  end if;
  return jsonb_build_object('action', 'approve', 'minutes', v_paid,
    'why', array_to_string(v_parts, ' · ') || format(' · يتحسب %s د من %s د', v_paid, v_after));
end;
$function$;
revoke all on function public.dr_wael_overtime_auto_choice_v1(uuid) from public, anon;
