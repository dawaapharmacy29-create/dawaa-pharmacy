-- The delivery rate band (hour / order / errand) is derived from attendance discipline every cycle. Management
-- sometimes agrees a fixed rate with one person instead (احمد السايس, 1/12/2026: 19.25 / 6 / 3 = «عادي»), and there
-- was no way to record it. delivery_payroll_staff_overrides already pins eligibility and tenure; it now pins the
-- discipline band too. When set it replaces the derived band, so the rate row comes from the same rate table.

alter table public.delivery_payroll_staff_overrides
  add column if not exists discipline_band_override text
  check (discipline_band_override is null or discipline_band_override in ('committed', 'regular', 'low'));

comment on column public.delivery_payroll_staff_overrides.discipline_band_override is
  'Management-pinned discipline band; replaces the band derived from attendance when set.';

do $migration$
declare
  v_fn constant text := 'public.dawaa_delivery_payroll_classification_v1(uuid,text)';
  v_old constant text := $old$  if v_band is not null then
    select * into v_rate$old$;
  v_new constant text := $new$  if v_override.discipline_band_override in ('committed','regular','low') then
    v_band:=v_override.discipline_band_override;
    v_band_ar:=case v_band when 'committed' then 'ملتزم' when 'regular' then 'عادي' else 'منخفض' end;
  end if;
  if v_band is not null then
    select * into v_rate$new$;
  v_def text := pg_get_functiondef(v_fn::regprocedure);
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'delivery band override migration: rate lookup not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$migration$;

update public.delivery_payroll_staff_overrides
set discipline_band_override = 'regular', updated_at = now()
where staff_id = '25a9a014-3457-4d98-8cbc-5648e07aac7f';
