-- خدمة العملاء 8/12: المحاولة التانية في الحضانة (اللي مردوش واتبعتلهم رسالة) بتيجي كلها في نفس اليوم،
-- فشيت هاجر يوم 8/12 جاله 56 مرة واحدة. من دلوقتي بحد أقصى 20 في اليوم لكل فرع، الأقدم الأول،
-- والباقي بيفضل مستني (آخر نتيجة ليه لسه ميعادها جه) فبيدخل شيت اليوم اللي بعده لوحده.
do $mig$
declare
  d text := pg_get_functiondef('public.dawaa_cs_daily_tasks_build_v1'::regproc);
  a text := E'  where q.next_followup_date is not null and q.next_followup_date <= v_day\n  on conflict (queue_date, branch, customer_key) do nothing;\n';
begin
  if position('incubation retry cap' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(a in substr(d, position(a in d) + 1)) > 0 then raise exception 'anchor not unique'; end if;
  d := replace(d, a, a || $b$
  -- incubation retry cap: at most 20 carried incubation calls a day per branch, oldest first; the rest wait.
  delete from public.customer_service_daily_queue_items x
  using (
    select q.id, row_number() over (partition by q.branch
                                    order by (q.result is not null) desc, q.metadata->>'carried_from_date', q.id) as rn
    from public.customer_service_daily_queue_items q
    where q.queue_date = v_day and q.source = 'incubation' and q.metadata ? 'carried_from'
  ) r
  where x.id = r.id and r.rn > 20 and x.result is null;
$b$);
  execute d;
end
$mig$;
