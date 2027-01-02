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
  create table inventory_stock_batches(upload_id uuid, branch text, store_kind text, product_code text, qty numeric, expiry date);
  create table inventory_sales_daily(day date, branch text, code text, name text, qty numeric);
  create table purchase_review_invoices(store text, serial text, branch text, invoice_day date);
  create table purchase_review_invoice_lines(store text, serial text, code text, qty numeric);`);
const sql = (name) => readFileSync('supabase/migrations/' + name, 'utf8');
for (const f of ['20261229100000_youssef_workspace_v1', '20261229120000_youssef_staff_tasks_v1', '20261231090000_youssef_staff_telegram_v1',
  '20261231103000_youssef_staff_telegram_where_v1', '20261231110000_youssef_staff_telegram_answer_v1']) await db.exec(sql(f + '.sql'));
await db.exec(`create table youssef_private.ai_switch_v1(owner_id uuid); insert into youssef_private.ai_switch_v1 values ('${boss}');`);
const migration = sql('20261231150000_youssef_morning_approvals_v1.sql');
await db.exec(migration);
await db.exec(migration);

const q = async (text, args = []) => (await db.query(text, args)).rows;
const call = async (text, args = []) => (await q('select ' + text + ' as r', args))[0].r;
const be = (r) => db.exec(r ? 'set role ' + r : 'reset role');
const as = (who) => q("select set_config('t.me', $1, false)", [who]);
const morning = () => call('youssef_morning_v1()');
const decide = (key, action, lines, upload = up) =>
  call("youssef_morning_mark_v1($1,$2,'مراجعتي','التفاصيل',$3,$4)", [key,action,upload,JSON.stringify(lines)]);
const root = async (text, args) => { await be(); await q(text, args); await be('anon'); };
const forget = () => root('update youssef_private.morning_rows_v1 set made_at = made_at - interval \'1 hour\' where one');

await as(boss);
await be('anon');
assert.deepEqual((await morning()).rows, [], 'من غير ملف رصيد');
assert.equal((await morning()).stock_day, null);
await be();

const up = id(201), D = await call("((now() at time zone 'Africa/Cairo')::date)::text");
await q("insert into inventory_stock_uploads values ($1,$2,'batches','ready')", [up, D]);
await q("insert into inventory_stock_uploads values ($1,$2,'batches','loading')", [id(209),D]);
const sell = (branch, code, days, qty, name = code) =>
  q("insert into inventory_sales_daily select $6::date - n, $1, $2, $5, $4 from generate_series(0, $3::int - 1) n", [branch, code, days, qty, name,D]);
const stock = (branch, code, qty, kind = 'main', u = up) => q('insert into inventory_stock_batches values ($1,$2,$3,$4,$5)', [u, branch, kind, code, qty]);
await sell(S, 'MOVE', 10, 3); await stock(H, 'MOVE', 50); await sell(H, 'MOVE', 10, 2); await stock(H, 'MOVE', 90, 'expiry');
await sell(S, 'BUY', 8, 1);
await sell(S, 'RARE', 4, 1); // بيع قليل
await sell(S, 'HAVE', 9, 1); await stock(S, 'HAVE', 1, 'doctor');
await sell(S, 'OLD', 9, 1, 'صنف قديم ملغي');
await sell(S, 'CAME', 9, 1); await q("insert into purchase_review_invoices values ('a','1',$1,$2)", [S, D]); await q("insert into purchase_review_invoice_lines values ('a','1','CAME',5)");
await sell(H, 'EXP', 6, 2); await stock(H, 'EXP', 7, 'expiry'); // المنتهي مش رصيد
await sell(H, 'BUY', 1, 1);
await sell(S, 'FRACTION', 5, 1); await stock(H, 'FRACTION', 1.96); await sell(H, 'FRACTION', 1, 0.98);
await sell(S, 'BADDATE', 5, 1); await q("insert into inventory_stock_batches values ($1,$2,'main','BADDATE',10,$3::date - 100)",[up,H,D]);
await forget();
let m = await morning();
assert.equal(m.stock_day, D);
assert.deepEqual(m.rows.map((r) => r.branch + r.code), [S + 'MOVE', S + 'BUY', H + 'EXP', S+'BADDATE', S+'FRACTION']);
assert.ok(m.rows.slice(1).every(r=>r.cap===0));
assert.deepEqual(m.rows[0], { branch: S, code: 'MOVE', name: 'MOVE', days: 10, qty: 30, last_sale: D, other_qty: 50, other_sold: 20, cap:30, branch_qty:0 });
assert.equal(m.sales_to[H], D);

// مفيش حد غير المدير، والعدد بس للبوت.
const move = (qty) => [{code:S+'|MOVE',qty}];
const note = () => call('public.youssef_morning_note_v1()');
await as(nora);
await assert.rejects(morning, /المدير العام/);
await assert.rejects(() => decide('move:'+S,'mine',move(20)), /المدير العام/);
await as(boss);
await assert.rejects(note,/permission denied/);
await assert.rejects(() => q('select * from youssef_private.morning_decisions_v1'), /permission denied/);
await be('service_role');
assert.deepEqual(await note(), {stock_day:D,out:5,move:1});
await be('anon');
for (const qty of [31,0,-1,1.5,null,'20']) {
  await assert.rejects(()=>decide('move:'+S,'mine',move(qty)), /الكميات/);
}
await assert.rejects(()=>decide('move:'+S,'sent',move(20)), /القرار/);
await assert.rejects(()=>decide('move:'+S,'mine',move(20),id(209)), /الرصيد/);
await assert.rejects(()=>decide('move:'+H,'mine',move(20)), /الكميات/);
await assert.rejects(()=>decide('move:'+S,'mine',move(20).concat(move(20))), /الكميات/);
const myId=await decide('move:'+S,'mine',move(20));
await assert.rejects(()=>decide('move:'+S,'mine',move(20)), /الكميات/);
const later=await decide('buy:'+S,'skip',[{code:S+'|BUY',qty:null}]);
await decide('review:sales:شكري','mine',[],null);
assert.equal((await morning()).rows.length,3);
assert.equal((await morning()).history.length,3);
assert.equal((await morning()).hidden.length,1);
const check=async()=> (await morning()).history.find(x=>x.id===myId).lines[0];
assert.equal((await check()).current_qty,null);
assert.equal((await check()).qty,20);
await be('service_role');
assert.deepEqual(await note(),{stock_day:D,out:3,move:0});
await be('anon');
const undo=()=>call('youssef_morning_undo_v1($1)',[later]);
await as(nora); await assert.rejects(undo,/المدير العام/);
await as(boss); await undo(); await assert.rejects(undo,/القرار/);
assert.equal((await morning()).rows.length,4);
await decide('buy:'+S,'skip',[{code:S+'|BUY',qty:null}]);
await root("update youssef_private.morning_decisions_v1 set expires_at=now()-interval '1 day' where decision='skip'");
assert.equal((await morning()).rows.length,4);
await be();
assert.equal(+await call('(select count(*) from public.youssef_items_v1)'),0);
assert.equal(+await call('(select count(*) from youssef_private.tg_outbox_v1)'),0);
await q("insert into inventory_stock_uploads values ($1,$2::date+1,'batches','ready')",[id(202),D]);
await stock(S,'MOVE',8,'main',id(202));
await stock(S,'MOVE',-2,'doctor',id(202));
await be('anon');
assert.equal((await check()).current_qty,6);
await be();await stock(S,'MOVE',14,'main',id(202));await be('anon');
assert.equal((await check()).current_qty,20);
assert.equal((await call('youssef_items_list_v1()')).length,0);
// Decision memory. Canonical analytics mock only exists in this isolated database.
await be();
await db.exec(`create table dawaa_sales_invoices_dashboard_v1(
  branch text, branch_name text, sale_date date, invoice_date timestamptz, created_at timestamptz,
  customer_code text, amount numeric,net_amount numeric generated always as (amount) stored);
  create function public.get_sales_analytics_summary_v1(date,date,text,text) returns jsonb
  language sql stable as $$select jsonb_build_object('dailySales',jsonb_agg(to_jsonb(t))) from
   (select branch,sale_date as "saleDate",count(*) as "invoicesCount",sum(amount) as "netTotal"
    from public.dawaa_sales_invoices_dashboard_v1 where sale_date between $1 and $2 group by 1,2) t$$;`);
const extension = sql('20270102123029_youssef_decision_memory_v1.sql');
await db.exec(extension);
await db.exec(extension);
await q(`insert into dawaa_sales_invoices_dashboard_v1
  select branch,null,d,d::timestamp at time zone 'UTC',(d+1)::timestamp at time zone 'UTC',case when branch=$1 then 'C' end,
  case when branch=$1 then 100 else 777 end
  from (select $3::date-i as d from generate_series(1,7) i) w cross join (values ($1::text),($2::text)) x(branch)`,[S,H,D]);
const track=(net=700,metric='average')=>call("youssef_track_week_v1($1,$2,$3,$4,7,'متابعة شكري','تفاصيل')",[S,metric,D,net]);
const memory=(branch=null,query='',before=null)=>call('youssef_decision_memory_v1($1,$2,$3)',[branch,query,before]);
const lesson=(key,msg)=>call('youssef_decision_lesson_v1($1,$2)',[key,msg]);
const measure=()=>call('youssef_private.measure_decisions()');
await be('anon');await as(nora);
await assert.rejects(memory,/المدير العام/);
await assert.rejects(()=>call('youssef_review_days_v1()'),/المدير العام/);
await assert.rejects(track,/المدير العام/);
await as(boss);
await assert.rejects(measure,/permission denied/);
await assert.rejects(()=>track(699),/الأسبوع/);
await assert.rejects(()=>track(700,'send'),/المؤشر/);
const metricId=await track();
await assert.rejects(track,/الملاحظة/);
assert.equal((await memory(S,'متابعة'))[0].benchmark.average,100);
assert.equal((await memory(S,'متابعة'))[0].benchmark.coding,100);
assert.equal((await memory(H)).length,0);
assert.equal((await memory(null,'move'))[0].id,myId);
assert.equal((await memory(null,'buy')).length,0);
await lesson(metricId,'راجع متوسط الفاتورة');
assert.equal((await memory(S,'متوسط'))[0].id,metricId);
const other=id(933);
await root("insert into staff_accounts values ($1,'general_manager',true,true,null)",[other]);
await as(other);assert.deepEqual(await memory(),[]);
await assert.rejects(()=>lesson(metricId,'تغيير'),/حدّث/);
await as(boss);await be();
await measure();
await be('anon');assert.equal((await memory(S,'متوسط'))[0].result,null);
await be();
// Advance the archive clock using only synthetic dates and make the post-week end yesterday.
await q(`update youssef_private.morning_decisions_v1 set created_at=now()-interval '8 days',
 benchmark=jsonb_set(benchmark,'{until}',to_jsonb($1::date-1)) where id=$2`,[D,metricId]);
await q("update youssef_private.morning_decisions_v1 set created_at=now()-interval '3 days',stock_day=$1::date-3 where id=$2",[D,myId]);
await q("update inventory_stock_uploads set snapshot_day=$1::date-1 where id=$2",[D,up]);
await stock(S,'MOVE',8);await stock(S,'MOVE',-2,'doctor');await stock(S,'MOVE',80,'expiry');
await q('update dawaa_sales_invoices_dashboard_v1 set amount=120 where branch=$1',[S]);
await measure();
await be('anon');
const tracked=async()=> (await memory(S,'متوسط'))[0];
assert.equal((await tracked()).result.average,120);
assert.equal((await memory(S,'move'))[0].result.stock[S+'|MOVE'],6);
await be();
await q('update dawaa_sales_invoices_dashboard_v1 set amount=80 where branch=$1',[S]);
await measure();await be('anon');
assert.equal((await tracked()).result.average,80,'a downward correction wins');
await be();
await q("update dawaa_sales_invoices_dashboard_v1 set created_at=invoice_date where branch=$1 and sale_date=$2::date-4",[S,D]);
await measure();await be('anon');
assert.equal((await tracked()).result,null,'incomplete day is unknown');
await assert.rejects(()=>track(560,'coding'),/الأسبوع/);
await root("update youssef_private.morning_decisions_v1 set expires_at=now()-interval '1 day'");
assert.equal((await morning()).history.length,0);
assert.equal((await tracked()).benchmark.net,700);
for(let i=0;i<24;i++) await decide('review:office::'+i,'mine',[],null);
const first=await memory();
assert.equal(first.length,21);
const next=await memory(null,'',first[19].id);
assert.equal(next[0].id,first[20].id);
await call('youssef_morning_undo_v1($1)',[first[0].id]);
assert.ok(!(await memory()).some(x=>x.id===first[0].id));
await be();
assert.equal(+await call('(select count(*) from public.youssef_items_v1)'),0);
assert.equal(+await call('(select count(*) from youssef_private.tg_outbox_v1)'),0);
await q(`insert into dawaa_sales_invoices_dashboard_v1
 select $1,null,$2::date-1,($2::date-1)::timestamp at time zone 'UTC',now(),null,n
 from generate_series(1,6) n`,[H,D]);
await be('anon');
const days=await call('youssef_review_days_v1()');
assert.equal(days.find(x=>x.branch===H&&x.invoices===7).top,795);
assert.ok(days.every(x=>!('coded' in x)&&!('customer_code' in x)));
await be();
console.log('decision memory: private archive, weekly results, net stock, corrections, incomplete imports, lessons, paging, undo and zero dispatch OK');
await db.close();
console.log('morning review: owner-only, no dispatch, quantities, counts, expiry, history, undo and follow-up OK');
