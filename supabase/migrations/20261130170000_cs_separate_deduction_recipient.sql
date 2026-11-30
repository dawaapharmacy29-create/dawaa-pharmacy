alter table public.cs_purchase_doctor_errors add column if not exists registrar_staff_id uuid;

create or replace function public.dawaa_cs_doctor_errors_v4(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_catalog as $$
declare
  report jsonb := public.dawaa_cs_doctor_errors_v3(p_from, p_to);
begin
  return jsonb_set(report, '{rows}', (
    select coalesce(jsonb_agg(r.row || jsonb_build_object(
      'responsible', coalesce(nullif(btrim(e.responsible_name), ''), registrar.name),
      'responsible_staff_id', coalesce(registrar.id, historical.id),
      'deducted_from', case when e.decision = 'deducted' then recipient.name end
    ) order by r.ordinality), '[]'::jsonb)
    from jsonb_array_elements(report->'rows') with ordinality r(row, ordinality)
    join public.cs_purchase_doctor_errors e on e.id = (r.row->>'id')::uuid
    left join public.staff recipient on recipient.id = e.responsible_staff_id
    left join public.staff registrar on registrar.id =
      case when e.decision = 'deducted' then e.registrar_staff_id else e.responsible_staff_id end
    left join lateral (
      select (array_agg(s.id))[1] as id from public.staff s
      where registrar.id is null and s.branch = e.branch and s.active
        and lower(btrim(s.name)) = lower(btrim(e.responsible_name))
      having count(*) = 1
    ) historical on true
  ));
end;
$$;
revoke all on function public.dawaa_cs_doctor_errors_v4(date, date) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_errors_v4(date, date) to anon, authenticated;

create or replace function public.dawaa_cs_doctor_error_decide_v4(
  p_id uuid, p_outcome text, p_staff_id uuid default null, p_note text default null, p_points numeric default null
)
returns jsonb language plpgsql security definer set search_path = public, pg_catalog as $$
declare
  registrar uuid;
  result jsonb;
begin
  perform public.purchase_review_actor_v1();
  if p_outcome is distinct from 'dismissed' and p_staff_id is null then
    raise exception 'unknown_staff';
  end if;
  select responsible_staff_id into registrar from public.cs_purchase_doctor_errors where id = p_id for update;
  result := public.dawaa_cs_doctor_error_decide_v3(p_id, p_outcome, p_staff_id, p_note, p_points);
  if p_outcome is distinct from 'dismissed' then
    update public.cs_purchase_doctor_errors set registrar_staff_id = registrar where id = p_id;
  end if;
  return result;
end;
$$;
revoke all on function public.dawaa_cs_doctor_error_decide_v4(uuid, text, uuid, text, numeric) from public, anon, authenticated;
grant execute on function public.dawaa_cs_doctor_error_decide_v4(uuid, text, uuid, text, numeric) to anon, authenticated;
