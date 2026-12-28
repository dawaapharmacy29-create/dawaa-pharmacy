// يشغّل ملف القاعدة نفسه في قاعدة مؤقتة: الصلاحيات، وعزل الحسابات، وعدم تكرار الرسايل، وسجل التعديلات.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const id = (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const [boss, manager, other] = [id(1), id(2), id(3)];
await db.exec(`create role anon; create role authenticated;
  create table staff_accounts(id uuid primary key, role text, active boolean, can_login boolean);
  insert into staff_accounts values ('${boss}','general_manager',true,true),('${manager}','executive_manager',true,true),('${other}','general_manager',true,true);
  create table sales_invoices(branch text, invoice_date timestamptz, created_at timestamptz);
  create function dawaa_current_staff_account_id_strict() returns uuid language sql stable as $$select nullif(current_setting('t.me', true), '')::uuid$$;`);
const migration = readFileSync(
  'supabase/migrations/20261229100000_youssef_workspace_v1.sql',
  'utf8'
);
await db.exec(migration);
await db.exec(migration); // إعادة التشغيل آمنة
const as = (who) => db.query("select set_config('t.me', $1, false)", [who]);
const call = async (sql, args = []) => (await db.query('select ' + sql + ' as r', args)).rows[0].r;
const refuses = (job, pattern) => assert.rejects(job, pattern);
const message = (n, role, body) => ({ id: id(n), role, body, extra: {} });
const save = (thread, list) =>
  call('youssef_thread_save_v1($1,$2,$3,$4)', [
    thread,
    'عنوان',
    { entries: [] },
    JSON.stringify(list),
  ]);

await db.exec('set role anon');
for (const table of ['threads', 'messages', 'items'])
  await refuses(db.query(`select * from youssef_${table}_v1`), /permission denied/);
await refuses(call('youssef_actor_v1()'), /permission denied/);
for (const who of ['', manager]) {
  await as(who);
  await refuses(call('youssef_threads_list_v1()'), /المدير العام/);
  await refuses(call('youssef_items_list_v1()'), /المدير العام/);
  await refuses(call("youssef_sales_upload_state_v1('2026-12-28')"), /المدير العام/);
  await refuses(save(id(10), [message(20, 'owner', 'x')]), /المدير العام/);
}

await as(boss);
const first = [message(20, 'owner', 'مبيعات امبارح'), message(21, 'youssef', 'رد التقرير')];
await save(id(10), first);
await save(id(10), first);
await save(id(10), [message(22, 'owner', 'فهمني أكتر')]);
let opened = await call('youssef_thread_open_v1($1)', [id(10)]);
assert.deepEqual(
  opened.messages.map((m) => m.body),
  ['مبيعات امبارح', 'رد التقرير', 'فهمني أكتر']
);
assert.equal(opened.total, 3);
assert.equal((await call("youssef_threads_list_v1('التقرير')")).length, 1);
assert.equal((await call("youssef_threads_list_v1('%')")).length, 0);
await refuses(save(id(11), []), /غير صالحة/);

const item = (n, kind, title, due = null, thread = null) =>
  call('youssef_item_save_v1($1,$2,$3,$4,$5,$6,$7,$8)', [
    id(n),
    kind,
    title,
    '',
    'هاجر',
    null,
    due,
    thread,
  ]);
await item(30, 'decision', 'القرار الأول', null, id(10));
await item(30, 'decision', 'القرار الأول', null, id(10));
await item(30, 'decision', 'القرار بعد التعديل', null, id(10));
await refuses(item(31, 'reminder', 'من غير يوم'), /يوم التذكير/);
let [row] = await call('youssef_items_list_v1()');
assert.equal(row.title, 'القرار بعد التعديل');
assert.deepEqual(
  row.history.map((h) => h.title),
  ['القرار الأول']
);
assert.equal('account_id' in row, false);

await as(other);
assert.deepEqual(await call('youssef_threads_list_v1()'), []);
assert.deepEqual(await call('youssef_items_list_v1()'), []);
await refuses(call('youssef_thread_open_v1($1)', [id(10)]), /مش موجودة/);
await refuses(save(id(10), [message(23, 'owner', 'دخيل')]), /مش موجودة/);
await refuses(call('youssef_thread_delete_v1($1)', [id(10)]), /مش موجودة/);
await refuses(call('youssef_thread_update_v1($1,$2)', [id(10), 'x']), /مش موجودة/);
await refuses(item(30, 'task', 'استيلاء'), /مش موجود/);
await refuses(item(32, 'task', 'ربط بمحادثة غيري', null, id(10)), /مش موجودة/);
await refuses(call('youssef_item_status_v1($1,$2)', [id(30), 'done']), /مش موجود/);

await as(boss);
await call('youssef_item_status_v1($1,$2)', [id(30), 'done']);
assert.equal((await call('youssef_items_list_v1()')).length, 0);
assert.equal((await call('youssef_items_list_v1(true)'))[0].history.length, 2);
await call('youssef_thread_update_v1($1,null,true)', [id(10)]);
assert.equal((await call('youssef_threads_list_v1()')).length, 0);
assert.equal((await call('youssef_threads_list_v1(null,true)')).length, 1);
await call('youssef_thread_delete_v1($1)', [id(10)]);
[row] = await call('youssef_items_list_v1(true)');
assert.equal(row.thread_id, null, 'مسح المحادثة مايمسحش القرار');

await db.exec(`reset role; insert into sales_invoices values
  ('فرع شكري','2026-12-28T00:00Z','2026-12-28T11:18Z'),
  ('فرع الشامي','2026-12-28T00:00Z','2026-12-28T07:11Z'),('فرع الشامي','2026-12-28T00:00Z','2026-12-29T07:00Z');
  set role anon;`);
const state = Object.fromEntries(
  (await call("youssef_sales_upload_state_v1('2026-12-28')")).map((x) => [x.branch, x.complete])
);
assert.deepEqual(state, { 'فرع شكري': false, 'فرع الشامي': true });
await db.close();
console.log('PASS — saved chats, items, account isolation and upload state');
