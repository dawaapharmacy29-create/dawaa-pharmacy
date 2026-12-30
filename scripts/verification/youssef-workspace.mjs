// يشغّل ملف القاعدة نفسه في قاعدة مؤقتة: الصلاحيات، وعزل الحسابات، وعدم تكرار الرسايل، وسجل التعديلات.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const id = (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const [boss, manager, other, hagar, donia, gone] = [1, 2, 3, 4, 5, 6].map(id);
await db.exec(`create role anon; create role authenticated;
  create table staff_accounts(id uuid primary key, role text, active boolean, can_login boolean, staff_id text);
  create table staff(id text primary key, name text);
  create table staff_login_sessions(staff_account_id uuid, created_at timestamptz, last_used_at timestamptz);
  insert into staff_accounts values ('${boss}','general_manager',true,true,null),('${manager}','executive_manager',true,true,null),('${other}','general_manager',true,true,null),
    ('${hagar}','assistant',true,true,'st-hagar'),('${donia}','pharmacist',true,true,'st-donia'),('${gone}','assistant',false,true,'st-gone');
  insert into staff values ('st-hagar','هاجر'),('st-donia','دنيا'),('st-gone','نور');
  insert into staff_login_sessions values ('${hagar}', now(), null);
  create table sales_invoices(branch text, invoice_date timestamptz, created_at timestamptz);
  create function dawaa_current_staff_account_id_strict() returns uuid language sql stable as $$select nullif(current_setting('t.me', true), '')::uuid$$;`);
const migration = readFileSync(
  'supabase/migrations/20261229100000_youssef_workspace_v1.sql',
  'utf8'
);
await db.exec(migration);
const staffTasks = readFileSync(
  'supabase/migrations/20261229120000_youssef_staff_tasks_v1.sql',
  'utf8'
);
await db.exec(staffTasks);
await db.exec(migration + staffTasks); // إعادة التشغيل آمنة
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
// المهمة عند الموظف: بيشوف اللي اتبعتله بس، ورده مابيقفلش المهمة.
await as(boss);
const reads = () => call('my_owner_tasks_v1()');
const answer = (n, to, note = '') => call('my_owner_task_update_v1($1,$2,$3)', [id(n), to, note]);
const send = (n, to) => call('youssef_item_send_v1($1,$2)', [id(n), to]);
const mine = async (n) => (await call('youssef_items_list_v1()')).find((x) => x.id === id(n));
await item(40, 'task', 'راجعي الشيت', '2026-12-31');
await item(41, 'decision', 'قرار داخلي');
assert.deepEqual(
  (await call('youssef_task_targets_v1()')).map((x) => [x.name, !!x.last_seen]),
  [
    ['هاجر', true],
    ['دنيا', false],
  ]
);
await refuses(send(41, 'st-hagar'), /المهام بس/);
await refuses(send(40, 'st-gone'), /مالوش حساب/);
await as(hagar);
assert.deepEqual(await reads(), []);
await as(boss);
await send(40, 'st-hagar');
await as(hagar);
let [got] = await reads();
assert.equal(got.title, 'راجعي الشيت');
assert.deepEqual(Object.keys(got).sort(), [
  'details',
  'due_on',
  'id',
  'note',
  'seen_at',
  'sent_at',
  'state',
  'title',
]);
await refuses(call('youssef_items_list_v1()'), /المدير العام/);
await refuses(send(40, 'st-donia'), /المدير العام/);
await refuses(call('youssef_task_targets_v1()'), /المدير العام/);
await refuses(answer(40, 'blocked'), /معطلك/);
await refuses(answer(40, 'cancelled'), /غير صالحة/);
await answer(40, 'seen');
await answer(40, 'blocked', 'محتاجة الملف');
await as(donia);
assert.deepEqual(await reads(), []);
await refuses(answer(40, 'done'), /اتقفلت أو اتسحبت/);
await as('');
await refuses(reads(), /سجل دخولك/);
await refuses(answer(40, 'done'), /سجل دخولك/);
await as(other);
await refuses(send(40, 'st-donia'), /مش موجود/);
await as(boss);
await send(40, 'st-hagar'); // إعادة نفس الإرسال مابتمسحش الرد
assert.equal((await mine(40)).staff_note, 'محتاجة الملف');
await item(40, 'task', 'راجعي الشيت والملف', '2026-12-31');
await as(hagar);
assert.equal((await reads())[0].title, 'راجعي الشيت', 'التعديل مايوصلش غير بإرسال جديد');
await as(boss);
await send(40, 'st-hagar');
assert.deepEqual([(await mine(40)).staff_state, (await mine(40)).seen_at], ['new', null]);
await as(hagar);
await answer(40, 'done', 'خلصت');
await as(boss);
assert.deepEqual([(await mine(40)).status, (await mine(40)).staff_state], ['open', 'done']);
await send(40, 'st-donia');
await as(hagar);
assert.deepEqual(await reads(), []);
await as(donia);
assert.equal((await reads()).length, 1);
await as(boss);
await send(40, null);
await as(donia);
assert.deepEqual(await reads(), []);
await as(boss);
await send(40, 'st-donia');
await call('youssef_item_status_v1($1,$2)', [id(40), 'done']);
await as(donia);
assert.deepEqual(await reads(), []);
await db.exec('reset role');
const watchMigration = readFileSync(
  'supabase/migrations/20261229153000_youssef_decision_watch.sql',
  'utf8'
);
await db.exec(watchMigration);
await db.exec(watchMigration);
await db.exec('set role anon');
const today = await call("((now() at time zone 'Africa/Cairo')::date)::text");
const watch = (
  n,
  metric = 'sales7',
  amount = 1200,
  branch = 'فرع شكري',
  day = today,
  thread = null
) =>
  call('youssef_decision_start_v1($1,$2,$3,$4,$5,$6,$7,$8,$9)', [
    id(n),
    'تحسين',
    'تفاصيل',
    '',
    branch,
    thread,
    day,
    metric,
    amount,
  ]);
for (const account of ['', manager, hagar, gone]) {
  await as(account);
  await refuses(watch(101), /المدير العام/);
}
await as(boss);
await refuses(watch(101, 'madeup'), /المؤشر/);
await refuses(watch(101, 'sales7', -2), /المؤشر/);
await refuses(watch(101, 'sales7', 10, null), /المؤشر/);
await refuses(watch(101, 'uncoded', 101), /المؤشر/);
await refuses(watch(101, 'expired', 1, null, '2000-01-01'), /قديمة/);
await watch(101);
await watch(101); // safe retry
await refuses(watch(102), /المتابعة المفتوحة/);
await refuses(item(101, 'task', 'تعديل النوع'), /نطاق المتابعة/);
await refuses(send(101, 'st-donia'), /مهمة|المهام/);
await watch(102, 'sales7', 100, 'فرع الشامي');
await watch(103, 'expired', 50, null);
const openWatches = async () =>
  (await call('youssef_items_list_v1()')).filter((t) => t.decision_watch);
const watched = await openWatches();
assert.equal(watched.length, 3);
assert.deepEqual(watched.find((t) => t.id === id(101)).decision_watch, {
  day: today,
  metric: 'sales7',
  baseline: 1200,
});
for (const r of watched)
  assert.equal((Date.parse(r.due_on) - Date.parse(today)) / 86400000, r.branch ? 8 : 1);
await as(other);
assert.equal((await openWatches()).length, 0);
await refuses(watch(101), /المتابعة المفتوحة/);
await watch(104);
await as(boss);
await call('youssef_item_status_v1($1,$2)', [id(101), 'done']);
await watch(105);
assert.equal((await openWatches()).length, 3);
console.log(
  'PASS — manager approval, immutable scope, account isolation, dates and duplicate protection'
);
await db.close();
console.log('PASS — saved chats, items, staff tasks, account isolation and upload state');
