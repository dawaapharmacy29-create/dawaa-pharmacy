-- قاعدة التشغيل بترفض أي update من غير where على طلبات التطبيق والبوت. نفس الدالتين بالظبط، ومعاهم الشرط.

create or replace function public.youssef_tg_staff_v1(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_link youssef_private.tg_links_v1%rowtype;
  v_name text;
  v_note text;
  v_rows jsonb;
  v_ok boolean;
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
          and (o.kind = 'task' or i.staff_state in ('new', 'doing')) and (o.kind not in ('remind', 'silent') or i.staff_state = 'new'))));
    with picked as (
      select o.id from youssef_private.tg_outbox_v1 o where o.phase = 'queued' and (o.kind = 'test' or youssef_private.tg_owner() is not null) order by o.id limit 20 for update skip locked
    ), taken as (
      update youssef_private.tg_outbox_v1 o set phase = 'sending', claimed_at = now(), attempt = o.attempt + 1
      from picked p where o.id = p.id returning o.*
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'body', t.body, 'item', t.item_id,
      'v', case when t.item_id is not null and t.kind in ('task', 'remind', 'due') then floor(t.ref::numeric * 1000)::bigint end,
      'staff', t.staff_id is not null, 'tag', l.chat_tag, 'cipher', l.chat_cipher,
      'quiet', extract(hour from now() at time zone 'Africa/Cairo') not between 9 and 22) order by t.id), '[]'::jsonb)
    into v_rows from taken t left join youssef_private.tg_links_v1 l on l.staff_id = t.staff_id;
    return jsonb_build_object('rows', v_rows, 'setup', not (select webhook_ok from youssef_private.tg_settings_v1));
  elsif p_action = 'webhook_ok' then
    update youssef_private.tg_settings_v1 set webhook_ok = true where one;
    return 'true'::jsonb;
  elsif p_action = 'result' then
    -- sent اتأكدت، blocked الموظف قفل البوت، refused تليجرام رفضها فتتعاد، وغير كده مانعرفش فمابتتعادش.
    update youssef_private.tg_outbox_v1 o set finished_at = now(), phase = case p_args->>'state'
      when 'sent' then 'sent' when 'blocked' then 'failed'
      when 'refused' then case when o.attempt < 3 then 'queued' else 'failed' end else 'uncertain' end
    where o.id = (p_args->>'id')::bigint and o.phase = 'sending';
    if p_args->>'state' = 'blocked' then
      update youssef_private.tg_links_v1 l set broken_at = now() from youssef_private.tg_outbox_v1 o
      where o.id = (p_args->>'id')::bigint and l.staff_id = o.staff_id;
    end if;
    return 'true'::jsonb;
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

create or replace function public.youssef_tg_switch_v1(p_on boolean)
returns void language plpgsql security definer set search_path = public, pg_catalog
as $$
declare v_me uuid := public.youssef_actor_v1();
begin
  update youssef_private.tg_settings_v1 set enabled = coalesce(p_on, false), account_id = v_me where one;
  if p_on then perform youssef_private.tg_kick();
  else update youssef_private.tg_outbox_v1 set phase = 'skipped', finished_at = now() where phase = 'queued';
  end if;
end $$;
