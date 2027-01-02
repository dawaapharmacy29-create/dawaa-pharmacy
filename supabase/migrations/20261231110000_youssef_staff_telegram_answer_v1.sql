-- رد المالك على رسالة مهمة بيوصل لصاحب المهمة. المفتاح هو رقم الرسالة نفسها، مش اسم ولا تخمين.
alter table youssef_private.tg_outbox_v1 add column if not exists message_id bigint;
create index if not exists tg_outbox_v1_message on youssef_private.tg_outbox_v1 (message_id) where message_id is not null and staff_id is null;
alter table youssef_private.tg_outbox_v1 drop constraint if exists tg_outbox_v1_kind_check;
alter table youssef_private.tg_outbox_v1 add constraint tg_outbox_v1_kind_check
  check (kind in ('task', 'recall', 'remind', 'due', 'reply', 'late', 'silent', 'summary', 'linked', 'test', 'answer'));

create or replace function public.youssef_tg_staff_v1(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_link youssef_private.tg_links_v1%rowtype;
  v_name text;
  v_note text;
  v_rows jsonb;
  v_ok boolean;
  v_item public.youssef_items_v1%rowtype;
  v_at timestamptz;
begin
  if p_action = 'claim' then
    delete from youssef_private.tg_tickets_v1 where hash = p_args->>'hash' and created_at > now() - interval '5 minutes';
    if not found then return null; end if;
    -- مقفولة: تجربة المالك على نفسه بس هي اللي بتعدي.
    if youssef_private.tg_owner() is null
      and not exists (select 1 from youssef_private.tg_outbox_v1 where phase = 'queued' and kind = 'test') then
      return jsonb_build_object('rows', '[]'::jsonb, 'setup', false);
    end if;
    -- اللي اتسحب أو اتعدل أو اتقفل قبل ما يطلع مابيتبعتش.
    update youssef_private.tg_outbox_v1 o set phase = 'skipped', finished_at = now()
    where o.phase = 'queued' and (
      (o.staff_id is not null and not exists (select 1 from youssef_private.tg_links_v1 l
        join public.staff_accounts a on a.staff_id = l.staff_id and coalesce(a.active, false) and coalesce(a.can_login, false)
        where l.staff_id = o.staff_id and l.chat_cipher is not null and l.broken_at is null))
      or (o.kind in ('task', 'remind', 'due', 'late', 'silent') and not exists (select 1 from public.youssef_items_v1 i
        where i.id = o.item_id and youssef_private.tg_ref(i.sent_at) = o.ref and i.status in ('open', 'doing')
          and (o.kind = 'task' or i.staff_state in ('new', 'doing')) and (o.kind not in ('remind', 'silent') or i.staff_state = 'new')))
      or (o.kind = 'answer' and not exists (select 1 from public.youssef_items_v1 i
        where i.id = o.item_id and i.assignee_staff_id = o.staff_id and i.sent_at <= o.created_at and i.status in ('open', 'doing'))));
    with picked as (
      select o.id from youssef_private.tg_outbox_v1 o where o.phase = 'queued' and (o.kind = 'test' or youssef_private.tg_owner() is not null) order by o.id limit 20 for update skip locked
    ), taken as (
      update youssef_private.tg_outbox_v1 o set phase = 'sending', claimed_at = now(), attempt = o.attempt + 1
      from picked p where o.id = p.id returning o.*
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'body', t.body, 'item', t.item_id,
      'v', case when t.item_id is not null and t.kind in ('task', 'remind', 'due') then floor(t.ref::numeric * 1000)::bigint
        when t.kind = 'answer' then (select floor(extract(epoch from i.sent_at) * 1000)::bigint from public.youssef_items_v1 i where i.id = t.item_id) end,
      'staff', t.staff_id is not null, 'tag', l.chat_tag, 'cipher', l.chat_cipher,
      'quiet', extract(hour from now() at time zone 'Africa/Cairo') not between 9 and 22) order by t.id), '[]'::jsonb)
    into v_rows from taken t left join youssef_private.tg_links_v1 l on l.staff_id = t.staff_id;
    return jsonb_build_object('rows', v_rows, 'setup', not (select webhook_ok from youssef_private.tg_settings_v1));
  elsif p_action = 'webhook_ok' then
    update youssef_private.tg_settings_v1 set webhook_ok = true where one;
    return 'true'::jsonb;
  elsif p_action = 'result' then
    -- sent اتأكدت، blocked الموظف قفل البوت، refused تليجرام رفضها فتتعاد، وغير كده مانعرفش فمابتتعادش.
    update youssef_private.tg_outbox_v1 o set finished_at = now(), message_id = (p_args->>'message')::bigint, phase = case p_args->>'state'
      when 'sent' then 'sent' when 'blocked' then 'failed'
      when 'refused' then case when o.attempt < 3 then 'queued' else 'failed' end else 'uncertain' end
    where o.id = (p_args->>'id')::bigint and o.phase = 'sending';
    if p_args->>'state' = 'blocked' then
      update youssef_private.tg_links_v1 l set broken_at = now() from youssef_private.tg_outbox_v1 o
      where o.id = (p_args->>'id')::bigint and l.staff_id = o.staff_id;
    end if;
    return (select jsonb_build_object('phase', o.phase, 'attempt', o.attempt) from youssef_private.tg_outbox_v1 o where o.id = (p_args->>'id')::bigint);
  elsif p_action = 'link' then
    select l.* into v_link from youssef_private.tg_links_v1 l
    join public.staff_accounts a on a.staff_id = l.staff_id and coalesce(a.active, false) and coalesce(a.can_login, false)
    where l.code_hash = p_args->>'code' and l.code_until > now() for update of l;
    if not found then return jsonb_build_object('error', 'code'); end if;
    if exists (select 1 from youssef_private.tg_links_v1 l where l.chat_tag = p_args->>'tag' and l.staff_id <> v_link.staff_id) then
      return jsonb_build_object('error', 'taken');
    end if;
    update youssef_private.tg_links_v1 set code_hash = null, code_until = null, chat_tag = p_args->>'tag',
      chat_cipher = p_args->>'cipher', shown_name = left(p_args->>'shown', 80), linked_at = now(), broken_at = null,
      asking = null, asking_until = null
    where staff_id = v_link.staff_id;
    select btrim(s.name) into v_name from public.staff s where s.id::text = v_link.staff_id;
    if youssef_private.tg_owner() is not null then
      perform youssef_private.tg_put(null, null, 'linked', v_link.staff_id || ' ' || now()::text,
        jsonb_build_object('name', v_name, 'shown', left(p_args->>'shown', 80)));
      perform youssef_private.tg_kick();
    end if;
    return jsonb_build_object('name', v_name, 'tasks', youssef_private.tg_tasks(v_link.staff_id));
  end if;

  -- المالك رد (Reply) على رسالة عن مهمة: الكلام بيروح لصاحب المهمة دي بس. null = مش رسالة مهمة، فيوسف يرد عادي.
  if p_action = 'answer' then
    select o.item_id, o.created_at into v_item.id, v_at from youssef_private.tg_outbox_v1 o
    where o.message_id = (p_args->>'message')::bigint and o.staff_id is null and o.item_id is not null and o.kind in ('reply', 'late', 'silent')
    order by o.id desc limit 1;
    if not found then return null; end if;
    if youssef_private.tg_owner() is null then return jsonb_build_object('error', 'off'); end if;
    v_note := btrim(coalesce(p_args->>'text', ''));
    if v_note = '' then return jsonb_build_object('error', 'text'); end if;
    if length(v_note) > 1000 then return jsonb_build_object('error', 'long'); end if;
    if youssef_private.tg_private_text(v_note) then return jsonb_build_object('error', 'private'); end if;
    -- اتعدلت أو اتنقلت بعد الرسالة دي: الرد ممكن يروح لحد تاني أو يبقى قديم.
    select i.* into v_item from public.youssef_items_v1 i where i.id = v_item.id and i.account_id = youssef_private.tg_owner()
      and i.assignee_staff_id is not null and i.sent_at <= v_at and i.status in ('open', 'doing');
    if not found then return jsonb_build_object('error', 'gone'); end if;
    if not exists (select 1 from youssef_private.tg_links_v1 l
      join public.staff_accounts a on a.staff_id = l.staff_id and coalesce(a.active, false) and coalesce(a.can_login, false)
      where l.staff_id = v_item.assignee_staff_id and l.chat_cipher is not null and l.broken_at is null) then
      return jsonb_build_object('error', 'unlinked');
    end if;
    if youssef_private.tg_put(v_item.id, v_item.assignee_staff_id, 'answer', 'u' || (p_args->>'update'),
      youssef_private.tg_body(v_item.sent - 'details') || jsonb_build_object('answer', v_note)) then
      perform youssef_private.tg_kick();
    end if;
    return jsonb_build_object('ok', true);
  end if;

  -- من هنا كلام موظف مربوط وحسابه شغال، وكل رسالة بتتنفذ مرة واحدة.
  if p_action not in ('message', 'press') then raise exception 'unknown action' using errcode = '22023'; end if;
  select l.* into v_link from youssef_private.tg_links_v1 l
  join public.staff_accounts a on a.staff_id = l.staff_id and coalesce(a.active, false) and coalesce(a.can_login, false)
  where l.chat_tag = p_args->>'tag' for update of l;
  if not found then return null; end if;
  if youssef_private.tg_owner() is null then return jsonb_build_object('off', true); end if;
  if v_link.last_update >= (p_args->>'update')::bigint then return jsonb_build_object('dup', true); end if;
  update youssef_private.tg_links_v1 set last_update = (p_args->>'update')::bigint, broken_at = null, asking = null, asking_until = null
  where staff_id = v_link.staff_id;

  if p_action = 'message' then
    v_note := left(btrim(coalesce(p_args->>'text', '')), 1000);
    if v_link.asking is not null and v_link.asking_until > now() and length(v_note) >= 2 then
      v_ok := youssef_private.tg_answer(v_link.staff_id, v_link.asking, 'blocked', v_note);
      return jsonb_build_object('done', case when v_ok then 'blocked' else 'gone' end);
    end if;
    return jsonb_build_object('tasks', youssef_private.tg_tasks(v_link.staff_id));
  end if;

  if p_args->>'state' not in ('doing', 'done', 'blocked') or not exists (select 1 from public.youssef_items_v1 i
    where i.id = (p_args->>'item')::uuid and i.account_id = youssef_private.tg_owner() and i.assignee_staff_id = v_link.staff_id and i.status in ('open', 'doing')
      and floor(extract(epoch from i.sent_at) * 1000)::bigint = (p_args->>'v')::bigint) then
    return jsonb_build_object('done', 'gone');
  end if;
  if p_args->>'state' = 'blocked' then
    update youssef_private.tg_links_v1 set asking = (p_args->>'item')::uuid, asking_until = now() + interval '1 hour'
    where staff_id = v_link.staff_id;
    return jsonb_build_object('ask', true);
  end if;
  perform youssef_private.tg_answer(v_link.staff_id, (p_args->>'item')::uuid, p_args->>'state', '');
  return jsonb_build_object('done', p_args->>'state');
end $$;
