-- عملاء د علياء: العملاء اللي حالتهم owner = 'lead' (شكوى، أو عميل مهم بيبعد أو فات ميعاده).
-- هي بتكلمهم بنفسها وتسجّل اللي حصل في سطر واحد؛ العميل بيختفي من قايمتها ٧ أيام بعد ما تسجّل،
-- ولو اشترى بعد مكالمتها بيتحسبلها «رجع».
create table if not exists public.cs_lead_followups_v1 (
  id uuid primary key default gen_random_uuid(),
  branch text not null,
  code text not null,
  state text,
  reach text not null check (reach in ('answered', 'no_answer', 'whatsapp', 'wrong_number')),
  outcome text check (outcome in ('fine', 'will_buy', 'complaint_solved', 'complaint_open', 'moved_away', 'other')),
  note text,
  staff_account_id text,
  staff_name text,
  created_at timestamptz not null default now()
);
comment on table public.cs_lead_followups_v1 is
  'متابعات مسئولة خدمة العملاء لعملائها المهمين (owner=lead في cs_customer_state_v1). سطر لكل مكالمة.';
create index if not exists cs_lead_followups_v1_customer_idx on public.cs_lead_followups_v1 (branch, code, created_at desc);
alter table public.cs_lead_followups_v1 enable row level security;

create or replace function public.dawaa_cs_lead_customers_v1()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true);
begin
  return jsonb_build_object(
    'customers', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.priority, x.spend_365 desc nulls last)
      from (
        select s.branch, s.code, s.name, s.phone, s.state, s.vip, s.reason, round(s.spend_365) as spend_365, s.priority,
               (select jsonb_build_object('day', q.queue_date, 'reach', q.reach, 'result', public.dawaa_cs_task_result_label_v1(q.result),
                                          'staff', (select coalesce(sa.name, sa.username) from public.staff_accounts sa where sa.id::text = q.assigned_staff_id))
                  from public.customer_service_daily_queue_items q
                 where q.branch = s.branch and q.customer_key = 'c:' || s.code and q.result is not null
                 order by q.queue_date desc limit 1) as team_last,
               (select v.body from public.cs_customer_voice_v1 v
                 where v.branch = s.branch and v.customer_code = s.code and v.status = 'open' and v.kind = 'complaint'
                 order by v.created_at desc limit 1) as complaint
        from public.cs_customer_state_v1 s
        where s.owner = 'lead'
          and not exists (select 1 from public.cs_lead_followups_v1 f
                           where f.branch = s.branch and f.code = s.code and f.created_at > now() - interval '7 days')
      ) x), '[]'::jsonb),
    -- آخر ٣٠ يوم: كلمت كام عميل، كام رد، وكام رجع اشترى بعد مكالمتها.
    'month', (
      select jsonb_build_object(
        'called', count(*),
        'answered', count(*) filter (where f.answered),
        'returned', count(*) filter (where exists (
            select 1 from public.sales_invoices i
             where i.customer_code = f.code and i.branch = f.branch and i.invoice_date > f.first_at)))
      from (select f.branch, f.code, min(f.created_at) as first_at, bool_or(f.reach = 'answered') as answered
              from public.cs_lead_followups_v1 f where f.created_at > now() - interval '30 days'
             group by 1, 2) f),
    'recent', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from (select f.branch, f.code, coalesce(s.name, p.name) as name, f.reach, f.outcome, f.note, f.created_at,
                   exists (select 1 from public.sales_invoices i
                            where i.customer_code = f.code and i.branch = f.branch and i.invoice_date > f.created_at) as returned
              from public.cs_lead_followups_v1 f
              left join public.cs_customer_state_v1 s on s.branch = f.branch and s.code = f.code
              left join public.cs_customer_profile_v1 p on p.branch = f.branch and p.code = f.code
             where f.created_at > now() - interval '7 days'
             order by f.created_at desc limit 30) r), '[]'::jsonb)
  );
end $$;

create or replace function public.dawaa_cs_lead_followup_add_v1(p_branch text, p_code text, p_reach text, p_outcome text, p_note text)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare a public.staff_accounts := public.dawaa_cs_tasks_actor_v1(true); v uuid; v_state text;
begin
  if p_reach not in ('answered', 'no_answer', 'whatsapp', 'wrong_number') then raise exception 'اختاري رد ولا لأ'; end if;
  if p_reach = 'answered' and p_outcome is null then raise exception 'اختاري حصل إيه'; end if;
  if p_outcome in ('complaint_open', 'other') and nullif(btrim(coalesce(p_note, '')), '') is null then
    raise exception 'اكتبي في سطر إيه اللي حصل';
  end if;
  select s.state into v_state from public.cs_customer_state_v1 s where s.branch = p_branch and s.code = btrim(p_code);
  insert into public.cs_lead_followups_v1 (branch, code, state, reach, outcome, note, staff_account_id, staff_name)
  values (p_branch, btrim(p_code), v_state, p_reach, case when p_reach = 'answered' then p_outcome end,
          nullif(btrim(coalesce(p_note, '')), ''), a.id::text, coalesce(a.name, a.username))
  returning id into v;
  -- الشكوى اللي اتحلت في المكالمة بتتقفل في صوت العميل بنفس الكلام.
  if p_outcome = 'complaint_solved' then
    update public.cs_customer_voice_v1
       set status = 'closed', closed_at = now(), closed_by_name = coalesce(a.name, a.username),
           close_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'اتحلت في مكالمة د علياء')
     where branch = p_branch and customer_code = btrim(p_code) and status = 'open' and kind = 'complaint';
  end if;
  return v;
end $$;

revoke all on function public.dawaa_cs_lead_customers_v1() from public;
revoke all on function public.dawaa_cs_lead_followup_add_v1(text, text, text, text, text) from public;
grant execute on function public.dawaa_cs_lead_customers_v1() to anon, authenticated;
grant execute on function public.dawaa_cs_lead_followup_add_v1(text, text, text, text, text) to anon, authenticated;

-- ملف العميل بيعرض مكالمات د علياء كمان، عشان أي حد يفتحه يعرف إنها كلمته.
do $$
declare d text := pg_get_functiondef('public.dawaa_cs_customer_file_v1'::regproc);
  a text := E'    ''voice'', coalesce(';
begin
  if position('cs_lead_followups_v1' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'anchor missing in customer file'; end if;
  execute replace(d, a,
    E'    ''lead_followups'', coalesce((select jsonb_agg(to_jsonb(f) - ''staff_account_id'' order by f.created_at desc)\n'
    || E'                from public.cs_lead_followups_v1 f where f.branch = p_branch and f.code = v_code), ''[]''::jsonb),\n'
    || a);
end $$;
