// أعداد شغل النهارده على قاعدة مؤقتة ببيانات وهمية.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create schema internal;
  create table allowed(ok boolean); insert into allowed values (true);
  create function dawaa_cs_tasks_actor_v1(p boolean) returns int language plpgsql stable as $$
    begin if not (select ok from public.allowed) then raise exception 'غير مسموحة'; end if; return 1; end $$;
  -- العميل '7' واحد في الفرعين
  create function internal.cs_customer_display_branch_v2(b text, c text) returns text language sql stable as
    $$select case when c = '7' then 'فرع شكري' else b end$$;
  create function internal.cs_customer_scope_v2(b text, c text) returns text[] language sql stable as
    $$select case when c = '7' then array['فرع شكري', 'فرع الشامي'] else array[b] end$$;
  create table cs_customer_state_v1(branch text, code text, state text, owner text, priority int, since date);
  create table cs_lead_followups_v1(id serial, branch text, code text, reach text, next_on date, created_at timestamptz);
  create table cs_customer_voice_v1(status text, kind text, customer_code text);
  create table cs_group_followups(kind text, urgent boolean, request_day date, task_id text, lead_action text);
  create table customer_request_group_log_v1(branch text, request_day date, bought_at timestamptz, followup_outcome text, status text);
  create table customer_service_daily_queue_items(queue_date date, completed_at timestamptz);
  create table cs_quality_reviews_v1(sample_day date, status text);`);
await db.exec(readFileSync('supabase/migrations/20261230230000_youssef_cs_day_v1.sql', 'utf8'));
const today = "(now() at time zone 'Africa/Cairo')::date";
await db.exec(`
  insert into cs_customer_state_v1 values
    ('فرع شكري', '1', 'complaint', 'lead', 1, null), ('فرع الشامي', '2', 'overdue', 'lead', 2, null),
    ('فرع شكري', '7', 'overdue', 'lead', 2, null), ('فرع الشامي', '7', 'overdue', 'lead', 3, null),
    ('فرع شكري', '3', 'overdue', 'lead', 2, null), ('فرع شكري', '4', 'overdue', 'team', 2, null);
  -- '3' اتكلم النهارده فبيختفي من القايمة، وميعاد '9' القديم اتغير لبعد بكرة
  insert into cs_lead_followups_v1(branch, code, reach, next_on, created_at) values
    ('فرع شكري', '3', 'answered', ${today}, now()),
    ('فرع شكري', '9', 'no_answer', ${today} - 1, now() - interval '20 days'),
    ('فرع شكري', '9', 'no_answer', ${today} + 2, now() - interval '10 days');
  insert into cs_customer_voice_v1 values ('open', 'complaint', ' '), ('open', 'complaint', '1'), ('closed', 'complaint', null);
  insert into cs_group_followups values
    ('complaint', true, ${today}, null, null), ('shortage', false, ${today} - 3, null, null),
    (null, false, ${today}, null, null), ('health', false, ${today}, null, null),
    ('complaint', true, ${today}, null, 'skip'), ('complaint', true, ${today}, 't', null), ('complaint', true, ${today} - 4, null, null);
  insert into customer_request_group_log_v1 values
    ('فرع شكري', ${today} - 3, null, null, 'new'), ('فرع شكري', ${today} - 2, null, null, 'new'),
    ('فرع شكري', ${today} - 9, now(), null, 'new'), ('فرع شكري', ${today} - 9, null, null, 'cancelled'),
    ('فرع شكري', ${today} - 31, null, null, 'new');
  insert into customer_service_daily_queue_items values (${today} - 2, now()), (${today} - 1, null), (${today}, now());`);
const read = async () => {
  await db.exec('set role anon');
  try {
    return (await db.query('select youssef_cs_day_v1() d')).rows[0].d;
  } finally {
    await db.exec('reset role');
  }
};
const d = await read();
delete d.day;
assert.deepEqual(d, {
  open_complaints: 1,
  complaints_without_customer: 1,
  due_followups: 1,
  waiting_customers: { overdue: 2 },
  my_calls_last_30_days: { called: 2, answered: 1 },
  group_messages_last_3_days: { need_customer: 2, urgent: 1, soft: 2 },
  requests_last_30_days: [{ branch: 'فرع شكري', total: 4, waiting: 1, stuck_over_3_days: 1 }],
  quality_pending: null,
});
await db.exec(
  `insert into cs_quality_reviews_v1 values (${today} - 2, 'pending'), (${today} - 2, 'done'), (${today} - 1, 'pending')`
);
assert.equal((await read()).quality_pending, 1);
await db.exec('update allowed set ok = false');
await assert.rejects(read(), /غير مسموحة/);
console.log('youssef cs day: ok');
