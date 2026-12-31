// اعتماد الصبح على قاعدة مؤقتة. كل الأصناف والأسماء وهمية.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const id = (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const [boss, nora] = [1, 3].map(id);
const sNora = id(103);
const S = 'فرع شكري', H = 'فرع الشامي';
await db.exec(`create role anon; create role authenticated; create role service_role;
  create schema net; create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$select 1::bigint$$;
  create table staff_accounts(id uuid primary key, role text, active boolean, can_login boolean, staff_id text);
  create table staff(id uuid primary key, name text);
  create table staff_login_sessions(staff_account_id uuid, created_at timestamptz, last_used_at timestamptz);
  create table youssef_telegram_binding_v1(slot int, owner_tag text, delivery_cipher text, disabled boolean);
  create table sales_invoices(branch text, invoice_date timestamptz, created_at timestamptz);
  insert into staff_accounts values ('${boss}','general_manager',true,true,null),('${nora}','assistant',true,true,'${sNora}');
  insert into staff values ('${sNora}','نورا تجربة');
  create function attendance_schedule_for_date_v1(p_staff_id uuid, p_date date) returns table(is_off boolean, is_day_off boolean) language sql stable as $$select false, false$$;
  create function dawaa_current_staff_account_id_strict() returns uuid language sql stable as $$select nullif(current_setting('t.me', true), '')::uuid$$;
  create table inventory_stock_uploads(id uuid primary key, snapshot_day date, kind text, status text, created_at timestamptz default now());
  create table inventory_stock_batches(upload_id uuid, branch text, store_kind text, product_code text, qty numeric);
  create table inventory_sales_daily(day date, branch text, code text, name text, qty numeric);
  create table purchase_review_invoices(store text, serial text, branch text, invoice_day date);
  create table purchase_review_invoice_lines(store text, serial text, code text, qty numeric);`);
const sql = (name) => readFileSync('supabase/migrations/' + name, 'utf8');
for (const f of ['20261229100000_youssef_workspace_v1', '20261229120000_youssef_staff_tasks_v1', '20261231090000_youssef_staff_telegram_v1',
  '20261231103000_youssef_staff_telegram_where_v1', '20261231110000_youssef_staff_telegram_answer_v1']) await db.exec(sql(f + '.sql'));
const migration = sql('20261231150000_youssef_morning_approvals_v1.sql');
await db.exec(migration);
await db.exec(migration);

const q = async (text, args = []) => (await db.query(text, args)).rows;
const call = async (text, args = []) => (await q('select ' + text + ' as r', args))[0].r;
const be = (r) => db.exec(r ? 'set role ' + r : 'reset role');
const as = (who) => q("select set_config('t.me', $1, false)", [who]);
const morning = () => call('youssef_morning_v1()');
const decide = (key, what, codes, item = null, staff = null) =>
  call('youssef_morning_decide_v1($1,$2,$3,$4,$5)', [key, what, codes, item && JSON.stringify(item), staff]);
const root = async (text, args) => { await be(); await q(text, args); await be('anon'); };
const forget = () => root('update youssef_private.morning_rows_v1 set made_at = made_at - interval \'1 hour\' where one');

await as(boss);
await be('anon');
assert.deepEqual((await morning()).rows, [], 'من غير ملف رصيد');
assert.equal((await morning()).stock_day, null);
await be();

const up = id(201), D = '2026-03-30';
await q("insert into inventory_stock_uploads values ($1,$2,'batches','ready')", [up, D]);
await q("insert into inventory_stock_uploads values ($1,'2026-03-31','batches','loading')", [id(209)]);
const sell = (branch, code, days, qty, name = code) =>
  q("insert into inventory_sales_daily select date '2026-03-30' - n, $1, $2, $5, $4 from generate_series(0, $3::int - 1) n", [branch, code, days, qty, name]);
const stock = (branch, code, qty, kind = 'main', u = up) => q('insert into inventory_stock_batches values ($1,$2,$3,$4,$5)', [u, branch, kind, code, qty]);
await sell(S, 'MOVE', 10, 3); await stock(H, 'MOVE', 50); await sell(H, 'MOVE', 10, 2); await stock(H, 'MOVE', 90, 'expiry');
await sell(S, 'BUY', 8, 1);
await sell(S, 'RARE', 4, 1); // بيع قليل
await sell(S, 'HAVE', 9, 1); await stock(S, 'HAVE', 1, 'doctor');
await sell(S, 'OLD', 9, 1, 'صنف قديم ملغي');
await sell(S, 'CAME', 9, 1); await q("insert into purchase_review_invoices values ('a','1',$1,$2)", [S, D]); await q("insert into purchase_review_invoice_lines values ('a','1','CAME',5)");
await sell(H, 'EXP', 6, 2); await stock(H, 'EXP', 7, 'expiry'); // المنتهي مش رصيد
await q("insert into inventory_sales_daily values ('2026-03-31',$1,'BUY','BUY',1), ('2026-03-31',$1,'MOVE','MOVE',0)", [H]);
await forget();
let m = await morning();
assert.equal(m.stock_day, D);
assert.deepEqual(m.rows.map((r) => r.branch + r.code), [S + 'MOVE', S + 'BUY', H + 'EXP']);
assert.deepEqual(m.rows[0], { branch: S, code: 'MOVE', name: 'MOVE', days: 10, qty: 30, last_sale: D, other_qty: 50, other_sold: 20 });
assert.equal(m.sales_to[H], '2026-03-31');

// مفيش حد غير المدير، والعدد بس للبوت.
await as(nora);
await assert.rejects(morning, /المدير العام/);
await assert.rejects(() => decide('move:x', 'skip', []), /المدير العام/);
await as(boss);
await assert.rejects(() => call('youssef_morning_note_v1()'), /permission denied/);
await assert.rejects(() => q('select * from youssef_private.morning_decisions_v1'), /permission denied/);
await be('service_role');
assert.deepEqual(await call('public.youssef_morning_note_v1()'), { stock_day: D, out: 3, move: 1 });
await be('anon');

const item = (n, title) => ({ id: id(n), kind: 'task', title, details: '• صنف (كود 123)، الكمية 20', owner_name: 'نورا تجربة', branch: S, due_on: '2026-03-30', due_time: '17:00' });
const tasks = () => call('youssef_items_list_v1()');
await assert.rejects(() => decide('move:' + S, 'sent', [S + '|MOVE'], item(301, 'حوّل')), /اختار الموظف/);
await assert.rejects(() => decide('move:' + S, 'sent', [S + '|MOVE'], item(301, 'حوّل'), id(999)), /مالوش حساب/);
await assert.rejects(() => decide('move:' + S, 'later', [], item(301, 'حوّل')), /القرار مش كامل/);
assert.equal((await tasks()).length, 0, 'فشل الإرسال مايسيبش مهمة نصها متسجل');
await decide('move:' + S, 'sent', [S + '|MOVE'], item(301, 'حوّل'), sNora);
await decide('move:' + S, 'sent', [S + '|MOVE'], item(301, 'حوّل'), sNora); // إعادة بعد انقطاع النت
assert.equal((await tasks()).length, 1);
assert.equal((await tasks())[0].assignee_staff_id, sNora);
assert.equal((await tasks())[0].due_time.slice(0, 5), '17:00');
await decide('buy:' + S, 'mine', [S + '|BUY'], item(302, 'راجع شراء'));
assert.equal((await tasks()).find((t) => t.id === id(302)).assignee_staff_id, null, 'عندي بس، مابتروحش لحد');
await decide('buy:' + H, 'skip', [H + '|EXP']);
assert.equal((await tasks()).length, 2, 'الرفض مابيعملش مهمة');
m = await morning();
assert.deepEqual(m.hidden.flatMap((h) => h.codes).sort(), [S + '|MOVE', S + '|BUY', H + '|EXP'].sort());
assert.deepEqual(m.checks, [], 'مفيش ملف أحدث يبقى مفيش حكم');

// الرصيد الجديد: اللي رجع، واللي لسه.
await be();
await q("insert into inventory_stock_uploads values ($1,'2026-04-01','batches','ready')", [id(202)]);
await stock(S, 'MOVE', 20, 'main', id(202));
await be('anon');
m = await morning();
const check = (n) => m.checks.find((c) => c.item_id === id(n));
assert.deepEqual([check(301).total, check(301).still], [1, []]);
assert.deepEqual(check(302).still, [S + '|BUY']);

// بيرجع يظهر: المرفوض بعد أسبوع، والمقفولة بعد يومين.
await root("update youssef_private.morning_decisions_v1 set created_at = now() - interval '8 days' where decision = 'skip'");
await root("update youssef_items_v1 set status = 'done', updated_at = now() - interval '3 days' where id = $1", [id(302)]);
assert.deepEqual((await morning()).hidden.flatMap((h) => h.codes), [S + '|MOVE']);
console.log('youssef morning approvals: ok');
