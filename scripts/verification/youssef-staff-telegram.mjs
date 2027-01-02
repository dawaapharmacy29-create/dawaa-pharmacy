// رحلة كاملة لمهمة على تليجرام: القاعدة الحقيقية مؤقتة، وكود البوت نفسه، وتليجرام وهمي. كل الأسماء والأرقام وهمية.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const db = new PGlite();
const id = (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const [boss, second, nora, sami, gone] = [1, 2, 3, 4, 5].map(id);
const [sNora, sSami, sGone] = [103, 104, 105].map(id);
await db.exec(`create role anon; create role authenticated; create role service_role;
  create schema net; create table net.calls(id serial, url text, headers jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as
    $$insert into net.calls(url, headers) values (url, headers) returning id::bigint$$;
  create table staff_accounts(id uuid primary key, role text, active boolean, can_login boolean, staff_id text);
  create table staff(id uuid primary key, name text);
  create table staff_login_sessions(staff_account_id uuid, created_at timestamptz, last_used_at timestamptz);
  create table youssef_telegram_binding_v1(slot int, owner_tag text, delivery_cipher text, disabled boolean);
  create table sales_invoices(branch text, invoice_date timestamptz, created_at timestamptz);
  insert into staff_accounts values ('${boss}','general_manager',true,true,null),('${second}','general_manager',true,true,null),
    ('${nora}','assistant',true,true,'${sNora}'),('${sami}','pharmacist',true,true,'${sSami}'),('${gone}','assistant',false,true,'${sGone}');
  insert into staff values ('${sNora}','نورا تجربة'),('${sSami}','سامي تجربة'),('${sGone}','سابق تجربة');
  create table t_off(staff_id uuid, d date);
  create function attendance_schedule_for_date_v1(p_staff_id uuid, p_date date) returns table(is_off boolean, is_day_off boolean) language sql stable as
    $$select exists(select 1 from public.t_off o where o.staff_id = p_staff_id and o.d = p_date), false$$;
  create function dawaa_current_staff_account_id_strict() returns uuid language sql stable as $$select nullif(current_setting('t.me', true), '')::uuid$$;`);
const sql = (name) => readFileSync('supabase/migrations/' + name, 'utf8');
await db.exec(sql('20261229100000_youssef_workspace_v1.sql') + sql('20261229120000_youssef_staff_tasks_v1.sql'));
const migration = sql('20261231090000_youssef_staff_telegram_v1.sql');
await db.exec(migration);
await db.exec(migration); // إعادة التشغيل آمنة
await db.exec(sql('20261231103000_youssef_staff_telegram_where_v1.sql'));
const answers = sql('20261231110000_youssef_staff_telegram_answer_v1.sql');
await db.exec(answers);
await db.exec(answers);
// القاعدة الحقيقية بترفض update أو delete من غير where على طلبات API (safeupdate)، والمؤقتة لأ.
for (const f of await (async () => (await db.query("select p.proname n, p.prosrc s from pg_proc p join pg_namespace x on x.oid = p.pronamespace where p.proname like 'youssef\\_tg\\_%' or x.nspname = 'youssef_private' or p.proname like 'youssef\\_item%' or p.proname like 'my\\_owner%'")).rows)())
  for (const part of f.s.replace(/--.*$/gm, '').split(';'))
    if (/(?:^|\s)(?:update\s+\S+(?:\s+\w+)?\s+set|delete\s+from)\s/i.test(part)) assert.match(part, /\bwhere\b/i, f.n);

const q = async (text, args = []) => (await db.query(text, args)).rows;
const call = async (text, args = []) => (await q('select ' + text + ' as r', args))[0].r;
let role = 'postgres';
const be = async (r) => { role = r; await db.exec(r === 'postgres' ? 'reset role' : 'set role ' + r); };
const root = async (job) => { const was = role; await be('postgres'); try { return await job(); } finally { await be(was); } };
const as = (who) => q("select set_config('t.me', $1, false)", [who]);
const refuses = (job, pattern) => assert.rejects(job, pattern);
const add = (n, title, due = null, time = null, details = '') =>
  call('youssef_item_save_v1($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id(n), 'task', title, details, '', null, due, null, time]);
const send = (n, to) => call('youssef_item_send_v1($1,$2)', [id(n), to]);
const mine = async (n) => (await call('youssef_items_list_v1()')).find((x) => x.id === id(n));

// ---- البوت الحقيقي وتليجرام وهمي
const config = { SUPABASE_URL: 'https://jkjqeqkshllustwlzzbf.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test-storage', TELEGRAM_BOT_TOKEN: '12345:' + 'a'.repeat(30) };
const OWNER = 9001, NORA = 9002, SAMI = 9003, STRANGER = 9004;
let mid = 0, handler, chats = [], fail = {}, hook, setHooks = [], binding;
const network = async (url, opts) => {
  const p = new URL(url), body = opts.body ? JSON.parse(opts.body) : {};
  if (p.origin === config.SUPABASE_URL) {
    if (p.pathname.endsWith('/youssef_telegram_binding_v1')) { if (opts.method === 'PATCH') Object.assign(binding, body); return Response.json(binding ? [binding] : []); }
    if (p.pathname.endsWith('/rpc/youssef_tg_staff_v1')) {
      const was = role;
      await be('service_role');
      try { return Response.json(await call('public.youssef_tg_staff_v1($1,$2)', [body.p_action, body.p_args])); }
      finally { await be(was); }
    }
    throw Error('unexpected ' + url);
  }
  const action = p.pathname.split('/').pop();
  if (action === 'getWebhookInfo') return Response.json({ ok: true, result: hook });
  if (action === 'setWebhook') { setHooks.push(body); hook = { ...hook, allowed_updates: body.allowed_updates }; return Response.json({ ok: true, result: true }); }
  if (action === 'answerCallbackQuery') return Response.json({ ok: true, result: true });
  assert.equal(action, 'sendMessage');
  if (fail[body.chat_id]) { const s = fail[body.chat_id]; if (s === 'net') throw Error('network'); return Response.json({ ok: false }, { status: s }); }
  chats.push(body);
  return Response.json({ ok: true, result: { message_id: (body.mid = ++mid), chat: { id: body.chat_id } } });
};
const ctx = { Deno: { env: { get: (k) => config[k] }, serve: (fn) => { handler = fn; } }, fetch: network, crypto, TextEncoder, TextDecoder, Request, Response, URL, URLSearchParams, AbortSignal, Intl, atob, btoa, console };
const fn = (name) => readFileSync('supabase/functions/youssef-telegram/' + name, 'utf8');
const part = (name, keep) => stripTypeScriptTypes(fn(name)).replace(/^export /gm, '') + '\nreturn {' + keep + '};';
const code = 'const {control,wantsAI,expense,advise}=(()=>{' + part('advisor.ts', 'control,wantsAI,expense,advise') + '})();' +
  'const {ownerAnswer,ownerTest,staffDispatch,staffUpdate,compose}=(()=>{' + part('staff.ts', 'ownerAnswer,ownerTest,staffDispatch,staffUpdate,compose') + '})();' +
  'const {teamReport}=(()=>{' + part('team.ts', 'teamReport') + '})();' +
  stripTypeScriptTypes(fn('index.ts').replace(/^import .*";$/gm, ''));
vm.runInNewContext(code + '\nObject.assign(globalThis,{sign,holdTarget,compose,WEBHOOK_PREFIX});', ctx);
const ownerTag = await ctx.sign('dawaa/youssef/telegram/owner/v1/' + OWNER);
binding = { owner_tag: ownerTag, last_update: 0, delivery_cipher: await ctx.holdTarget(OWNER, ownerTag) };
hook = { url: config.SUPABASE_URL + '/functions/v1/youssef-telegram', allowed_updates: ['message'], max_connections: 5 };
const secret = await ctx.sign(ctx.WEBHOOK_PREFIX);
let seq = 100;
const post = (path, headers, body) => handler(new Request(config.SUPABASE_URL + '/functions/v1/youssef-telegram' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
const from = (uid) => ({ id: uid, is_bot: false, first_name: 'اختبار' });
const update = (u) => post('', { 'x-telegram-bot-api-secret-token': secret }, u);
const write = (uid, text, extra = {}) => update({ update_id: ++seq, message: { from: from(uid), chat: { id: uid, type: 'private' }, date: Math.floor(Date.now() / 1000), text, ...extra } });
const press = (uid, data, n = ++seq) => update({ update_id: n, callback_query: { id: 'c' + n, from: from(uid), data, message: { chat: { id: uid, type: 'private' } } } });
const answer = (to, text, extra = {}) => write(OWNER, text, { reply_to_message: { message_id: to.mid, from: { id: 1, is_bot: true }, text: to.text }, ...extra });
const drain = async () => {
  const rows = await root(() => q('delete from net.calls returning *'));
  for (const r of rows.sort((a, b) => a.id - b.id)) {
    assert.equal(r.url, config.SUPABASE_URL + '/functions/v1/youssef-telegram/staff');
    await post('/staff', r.headers, {});
  }
  return rows.length;
};
const took = () => chats.splice(0);
const key = (m, state) => m.reply_markup.inline_keyboard.flat().find((b) => b.callback_data.split('|')[1] === state).callback_data;
const tick = async (at) => { const r = await root(() => call('youssef_private.tg_tick($1::timestamptz)', [at])); await drain(); return r; };
const phase = (n) => root(async () => (await q("select phase from youssef_private.tg_outbox_v1 where item_id = $1 and kind = 'task' order by id desc limit 1", [id(n)]))[0]?.phase);

// ---- ١) الصلاحيات، ومقفولة من الأول
await be('anon');
await as('');
for (const f of ['youssef_tg_state_v1()', 'youssef_tg_switch_v1(true)', `youssef_tg_link_v1('${sNora}')`, `youssef_tg_unlink_v1('${sNora}')`]) await refuses(call(f), /المدير العام/);
await as(nora);
await refuses(call('youssef_tg_switch_v1(true)'), /المدير العام/);
await refuses(call(`youssef_tg_link_v1('${sNora}')`), /المدير العام/);
await refuses(call("youssef_tg_staff_v1('message','{}')"), /permission denied/);
for (const t of ['settings', 'links', 'outbox', 'tickets']) await refuses(q(`select * from youssef_private.tg_${t}_v1`), /permission denied/);
await as(boss);
assert.deepEqual(await call('youssef_tg_state_v1()'), { enabled: false, people: [] });
await add(10, 'مهمة قبل التشغيل');
await send(10, sNora);
assert.equal(await drain(), 0);
assert.equal(await tick('2026-12-30T12:00:00Z'), 'off');
assert.equal((await mine(10)).telegram, null);
await refuses(call(`youssef_tg_link_v1('${sGone}')`), /مالوش حساب/);

// ---- تجربة المالك على نفسه والخدمة مقفولة
await as(nora);
await refuses(call('youssef_tg_test_v1()'), /المدير العام/);
await as(boss);
await refuses(call('youssef_tg_test_v1()'), /مش مربوط/);
await root(() => q("insert into youssef_telegram_binding_v1 values (1, 'x', 'x', false)"));
await call('youssef_tg_test_v1()');
await refuses(call('youssef_tg_test_v1()'), /لسه باعت/);
await drain();
let [trial, ...others] = took();
assert.equal(others.length, 0);
assert.equal(trial.chat_id, OWNER);
assert.match(trial.text, /🧪 تجربة[\s\S]*مهمة جديدة من الإدارة/);
assert.deepEqual([...setHooks[0].allowed_updates], ['message', 'callback_query']);
await press(STRANGER, 't|done');
assert.equal(took().length, 0, 'أزرار التجربة للمالك بس');
await press(OWNER, 't|done', 90);
await press(OWNER, 't|done', 90);
trial = took();
assert.equal(trial.length, 2);
assert.match(trial[0].text, /✅ موظف تجربة: المهمة خلصت/);
assert.match(trial[1].text, /ملخص ٩ بالليل[\s\S]*متأخرة \(1\)/);
await press(OWNER, 't|blocked');
[trial] = took();
assert.equal(trial.reply_markup.force_reply, true);
await write(OWNER, 'الملف ناقص', { reply_to_message: { from: { id: 1, is_bot: true }, text: trial.text } });
[trial] = took();
assert.match(trial.text, /فيه مشكلة[\s\S]*«الملف ناقص»[\s\S]*Reply/);
await answer(trial, 'هبعت ملف جديد');
[trial] = took();
assert.equal(trial.chat_id, OWNER);
assert.match(trial.text, /رد الإدارة[\s\S]*«هبعت ملف جديد»[\s\S]*ردك اتبعت لـ موظف تجربة/);
assert.equal((await q('select youssef_items_list_v1() r'))[0].r.length, 1, 'التجربة مابتعملش مهام');
assert.equal((await mine(10)).staff_state, 'new');
assert.equal((await call('youssef_tg_state_v1()')).enabled, false);

// ---- ٢) الربط: مرة واحدة، لصاحبه، ومنتهي
const code1 = await call(`youssef_tg_link_v1('${sNora}')`);
assert.ok(!(await root(() => q('select * from youssef_private.tg_links_v1'))).some((l) => JSON.stringify(l).includes(code1)), 'الكود مابيتحفظش');
await write(STRANGER, '/start');
await write(STRANGER, 'مبيعات امبارح');
assert.equal(took().length, 0, 'الغريب مابيترضش عليه');
await write(STRANGER, '/start s_' + 'f'.repeat(32));
assert.match(took()[0].text, /انتهى/);
await write(NORA, '/start s_' + code1);
assert.match(took()[0].text, /أهلًا نورا تجربة/);
await write(SAMI, '/start s_' + code1);
assert.match(took()[0].text, /انتهى/);
const code2 = await call(`youssef_tg_link_v1('${sSami}')`);
await write(NORA, '/start s_' + code2);
assert.match(took()[0].text, /مربوط بموظف تاني/);
await root(() => q("update youssef_private.tg_links_v1 set code_until = now() - interval '1 minute' where staff_id = $1", [sSami]));
await write(SAMI, '/start s_' + code2);
assert.match(took()[0].text, /انتهى/);
const links = await root(() => q('select * from youssef_private.tg_links_v1'));
assert.ok(!JSON.stringify(links).includes(String(NORA)), 'رقم المحادثة مشفّر');
await write(NORA, 'مهامي');
assert.match(took()[0].text, /متوقف/);
assert.equal((await call('youssef_tg_state_v1()')).people.find((p) => p.staff_id === sNora).linked, true);

// ---- ٣) التشغيل والإرسال. رسالة واحدة للموظف الصح بس
await call('youssef_tg_switch_v1(true)');
await drain();
assert.equal(took().length, 0, 'التشغيل مابيبعتش القديم');
assert.deepEqual([...setHooks[0].allowed_updates], ['message', 'callback_query']);
assert.equal(setHooks[0].secret_token, secret);
assert.equal(setHooks[0].drop_pending_updates, undefined);
await add(20, 'راجعي نواقص الشامي', '2026-12-30', '17:00', 'ابدئي بالأكتر طلبًا');
await send(20, sNora);
await send(20, sNora); // ضغطتين
await drain();
let [m, ...rest] = took();
assert.equal(rest.length, 0);
assert.equal(m.chat_id, NORA);
assert.match(m.text, /مهمة جديدة[\s\S]*راجعي نواقص الشامي[\s\S]*ابدئي[\s\S]*30\/12\/2026 قبل 5 م/);
assert.equal(setHooks.length, 1);
assert.equal((await mine(20)).telegram, 'sent');
assert.equal((await post('/staff', { 'x-youssef-once': 'a'.repeat(64) }, {})).status, 403);

// ---- ٤) الردود: حد تاني، وضغطة مكررة، ومشكلة بكلامها، وخلصت
const done = key(m, 'done');
await press(STRANGER, done);
await press(SAMI, done);
assert.equal(took().length, 0);
assert.equal((await mine(20)).staff_state, 'new');
await press(NORA, key(m, 'doing'));
assert.match(took()[0].text, /الشغل بدأ/);
await drain();
assert.equal(took().length, 0, 'بداية الشغل مابتزعجش المالك');
await press(NORA, key(m, 'blocked'));
assert.match(took()[0].text, /اكتب المشكلة/);
assert.equal((await mine(20)).staff_state, 'doing', 'مابتتسجلش من غير سبب');
await write(NORA, 'الشيت مش بيفتح');
assert.match(took()[0].text, /وصّلت المشكلة/);
await drain();
[m] = took();
assert.equal(m.chat_id, OWNER);
assert.match(m.text, /نورا تجربة: فيه مشكلة[\s\S]*«الشيت مش بيفتح»/);
assert.deepEqual([(await mine(20)).staff_state, (await mine(20)).staff_note], ['blocked', 'الشيت مش بيفتح']);
// رد المالك على البلاغ بيوصل لصاحبته بس، ومرة واحدة، والتأكيد بعد الاستلام
const report = m;
await answer(report, 'هبعتلك شيت جديد');
assert.equal(took().length, 0, 'مفيش تأكيد قبل ما يتبعت');
await drain();
let [toNora, ack, ...extra] = took();
assert.equal(extra.length, 0);
assert.deepEqual([toNora.chat_id, ack.chat_id], [NORA, OWNER]);
assert.match(toNora.text, /رد الإدارة على: راجعي نواقص الشامي[\s\S]*«هبعتلك شيت جديد»/);
assert.match(ack.text, /✅ ردك اتبعت لـ نورا تجربة/);
assert.equal((await mine(20)).staff_state, 'blocked');
const again = { update_id: ++seq, message: { from: from(OWNER), chat: { id: OWNER, type: 'private' }, date: Math.floor(Date.now() / 1000), text: 'مكررة', reply_to_message: { message_id: report.mid, from: { id: 1, is_bot: true }, text: report.text } } };
await update(again);
binding.last_update = 0; // تليجرام عادها قبل ما نسجل إنها اتعملت
await update(again);
await drain();
assert.equal(took().filter((x) => x.chat_id === NORA).length, 1);
await answer(report, 'كلمي العميل 01000000000');
await drain();
assert.deepEqual(took().map((x) => [x.chat_id, /ماتبعتش على تليجرام/.test(x.text)]), [[OWNER, true]]);
await answer(report, undefined, { voice: {} });
assert.match(took()[0].text, /المكتوب بس/);
await answer(report, 'س'.repeat(1001));
assert.match(took()[0].text, /طويل/);
// رسالة قديمة أو متحوّلة، أو رد على رسالة مش مهمة، أو حد تاني عارف الرقم
await answer(report, 'قديمة', { date: 1000 });
await write(NORA, 'أنا المدير', { reply_to_message: { message_id: report.mid, from: { id: 1, is_bot: true }, text: report.text } });
await drain();
assert.ok(took().every((x) => x.chat_id === NORA && !/رد الإدارة/.test(x.text)));
assert.equal(await root(() => call("youssef_tg_staff_v1('answer', '{\"message\":999999,\"update\":1,\"text\":\"x\"}')")), null);
fail[NORA] = 429;
await answer(report, 'هتتأخر');
await drain();
assert.match(took()[0].text, /لسه\. هجرب تاني/);
fail = {};
await tick('2026-12-30T12:00:00Z');
assert.deepEqual(took().map((x) => x.chat_id), [NORA, OWNER]);
fail[NORA] = 'net';
await answer(report, 'مجهولة');
await drain();
assert.match(took()[0].text, /مش متأكد/);
fail = {};
await press(NORA, key(toNora, 'done'), 5000);
await press(NORA, done, 5000);
seq = 5001;
assert.equal(took().length, 1);
await drain();
assert.match(took()[0].text, /✅ نورا تجربة: المهمة خلصت/);
assert.deepEqual([(await mine(20)).status, (await mine(20)).staff_state], ['open', 'done'], 'المالك هو اللي بيقفل');

// ---- ٥) تعديل وسحب ومهمة مقفولة
await add(20, 'راجعي نواقص الفرعين');
await send(20, sNora);
await drain();
[m] = took();
assert.match(m.text, /عدّلت[\s\S]*الفرعين/);
await press(NORA, done);
assert.match(took()[0].text, /اتقفلت أو اتعدلت/);
await answer(report, 'رد متأخر');
await drain();
assert.deepEqual(took().map((x) => [x.chat_id, /اتعدلت بعد الرسالة/.test(x.text)]), [[OWNER, true]]);
assert.equal((await mine(20)).staff_state, 'new');
await send(20, null);
await drain();
assert.match(took()[0].text, /اتلغت/);
await press(NORA, key(m, 'done'));
assert.match(took()[0].text, /اتقفلت أو اتعدلت/);
await add(21, 'اتسحبت قبل ما تطلع');
await send(21, sNora);
await send(21, null);
await drain();
assert.equal(took().length, 0);
await add(22, 'لموظف مش مربوط');
await send(22, sSami);
await drain();
assert.equal(took().length, 0);

// ---- ٦) البيانات الحساسة مابتخرجش
await add(23, 'كلمي العميل 01000000000', null, null, 'سر');
await send(23, sNora);
await drain();
[m] = took();
assert.doesNotMatch(m.text, /0100|سر/);
assert.match(m.text, /تفاصيلها في التطبيق/);
await send(23, null);
await drain();
took();

// ---- ٧) التذكير والتصعيد والملخص
const sentAt = (n, at) => root(async () => {
  const old = (await q('select youssef_private.tg_ref(sent_at) r from youssef_items_v1 where id = $1', [id(n)]))[0].r;
  await db.exec('alter table youssef_items_v1 disable trigger youssef_items_v1_telegram');
  await q('update youssef_items_v1 set sent_at = $2 where id = $1', [id(n), at]);
  await db.exec('alter table youssef_items_v1 enable trigger youssef_items_v1_telegram');
  await q('update youssef_private.tg_outbox_v1 set ref = youssef_private.tg_ref($2::timestamptz) where item_id = $1 and ref = $3', [id(n), at, old]);
});
await root(() => db.exec("update youssef_items_v1 set status = 'cancelled'"));
await drain();
took();
await add(30, 'مهمة بموعد', '2026-12-30', '17:00');
await add(31, 'مهمة من غير رد');
await add(32, 'مهمة خلصت');
for (const n of [30, 31, 32]) await send(n, sNora);
await drain();
const first = took();
assert.equal(first.length, 3);
for (const n of [30, 31, 32]) await sentAt(n, '2026-12-30T08:00:00Z');
await as(nora);
await call('my_owner_task_update_v1($1,$2,$3)', [id(32), 'done', '']); // من التطبيق
await as(boss);
await drain();
assert.match(took()[0].text, /المهمة خلصت/);
assert.equal(await tick('2026-12-30T07:00:00Z'), 'quiet');
await tick('2026-12-30T09:00:00Z');
assert.equal(took().length, 0);
await tick('2026-12-30T10:10:00Z');
assert.deepEqual(took().map((x) => [x.chat_id, x.text.split('\n')[1]]).sort(), [[NORA, 'مهمة بموعد'], [NORA, 'مهمة من غير رد']]);
await tick('2026-12-30T10:20:00Z');
assert.equal(took().length, 0, 'التذكير مرة واحدة');
await tick('2026-12-30T14:10:00Z');
assert.match(took()[0].text, /أقل من ساعة/);
await root(() => q("update youssef_private.tg_outbox_v1 set created_at = '2026-12-30T10:10:00Z' where kind = 'remind'"));
await tick('2026-12-30T15:40:00Z');
const alerts = took();
assert.ok(alerts.every((x) => x.chat_id === OWNER));
assert.deepEqual(alerts.map((x) => x.text.split('\n')[0]).sort(), ['🔕 مفيش رد من نورا تجربة بعد التذكير', '🕒 عدّى الموعد والمهمة لسه ماخلصتش'].sort());
await root(() => q("update youssef_items_v1 set staff_at = '2026-12-30T12:00:00Z' where id = $1", [id(32)]));
await drain();
took();
await tick('2026-12-30T19:00:00Z');
await tick('2026-12-30T19:10:00Z');
const summary = took();
assert.equal(summary.length, 1);
assert.match(summary[0].text, /✅ خلصت \(1\)[\s\S]*مهمة خلصت[\s\S]*🕒 متأخرة \(1\)[\s\S]*مهمة بموعد[\s\S]*🔕 من غير رد \(1\)/);
// يوم إجازته: مفيش تذكير ليه
await add(33, 'مهمة يوم إجازة');
await send(33, sNora);
await drain();
took();
await sentAt(33, '2026-12-31T08:00:00Z');
await root(() => q('insert into t_off values ($1, $2)', [sNora, '2026-12-31']));
await tick('2026-12-31T12:00:00Z');
assert.ok(!took().some((x) => x.chat_id === NORA));

// ---- ٨) أعطال تليجرام: المرفوض يتعاد، والمجهول مايتكررش، والبوت المقفول يبان
fail[NORA] = 429;
await add(40, 'هتتعاد');
await send(40, sNora);
await drain();
assert.equal(await phase(40), 'queued');
fail = {};
await tick('2026-12-31T12:10:00Z');
assert.ok(took().some((x) => /هتتعاد/.test(x.text)));
fail[NORA] = 'net';
await add(41, 'مجهولة');
await send(41, sNora);
await drain();
fail = {};
await tick('2026-12-31T12:20:00Z');
assert.equal(await phase(41), 'uncertain');
assert.ok(!took().some((x) => /مجهولة/.test(x.text)));
fail[NORA] = 403;
await add(42, 'البوت مقفول');
await send(42, sNora);
await drain();
assert.equal((await mine(42)).telegram, 'failed');
assert.equal((await call('youssef_tg_state_v1()')).people.find((p) => p.staff_id === sNora).broken, true);
fail = {};
await write(NORA, 'رجعت');
assert.equal((await call('youssef_tg_state_v1()')).people.find((p) => p.staff_id === sNora).broken, false);
took();

// ---- ٩) مدير تاني، وحساب وقف، وقفل الخدمة، والفصل
await as(second);
await add(50, 'مهمة مدير تاني');
await send(50, sNora);
assert.equal(await drain(), 0);
await as(boss);
await write(NORA, 'مهامي');
assert.ok(!took().some((x) => /مدير تاني/.test(x.text)));
await root(() => q('update staff_accounts set active = false where id = $1', [nora]));
await write(NORA, 'مهامي');
assert.equal(took().length, 0, 'الحساب الموقوف مابيشوفش حاجة');
await root(() => q('update staff_accounts set active = true where id = $1', [nora]));
await add(51, 'اتقفلت قبلها');
await send(51, sNora);
await call('youssef_tg_switch_v1(false)');
await drain();
assert.equal(took().length, 0);
await answer(report, 'والخدمة مقفولة');
assert.equal(await drain(), 0);
assert.match(took()[0].text, /مقفول دلوقتي/);
assert.equal(await phase(51), 'skipped');
await call('youssef_tg_switch_v1(true)');
await drain();
await call(`youssef_tg_unlink_v1('${sNora}')`);
await write(NORA, 'مهامي');
assert.equal(took().length, 0);

// ---- ١٠) الأزرار ماتفتحتش: مفيش مهمة تطلع من غير طريقة رد
await root(() => db.exec('update youssef_private.tg_settings_v1 set webhook_ok = false'));
hook = { ...hook, url: 'https://other.test/' };
const code3 = await call(`youssef_tg_link_v1('${sNora}')`);
await write(NORA, '/start s_' + code3);
took();
await add(60, 'مستنية الأزرار');
await send(60, sNora);
await drain();
assert.ok(!took().some((x) => /مستنية الأزرار/.test(x.text)));
assert.equal(await phase(60), 'queued');
assert.equal((await post('', { 'x-telegram-bot-api-secret-token': 'b'.repeat(64) }, {})).status, 403);
await db.close();
console.log('PASS — staff Telegram: linking, delivery, replies, owner answers, reminders, summary, privacy, isolation and failures');
