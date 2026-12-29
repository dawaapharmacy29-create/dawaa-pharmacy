// Run with node scripts/verification/test-inventory-risk-trends.mjs
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const db = new PGlite();
const migration = readFileSync('supabase/migrations/20261229121700_inventory_risk_trends.sql', 'utf8');
const a = 'فرع الشامي';
const b = 'فرع شكري';
const one = '00000000-0000-0000-0000-000000000001';
const two = '00000000-0000-0000-0000-000000000002';
const report = async (branch) =>
  (await db.query('select dawaa_inventory_risk_trends_v1($1) as r', [branch])).rows[0].r;
try {
  await db.exec(`
create role anon;
create role authenticated;
create table inventory_stock_uploads(id uuid primary key,snapshot_day date,kind text,status text,finished_at timestamptz);
create function purchase_review_actor_v1() returns uuid language sql as $$select case when current_setting('test.logged_in',true)='yes' then '${one}'::uuid end$$;
create function dawaa_inventory_current_upload_v1(boolean) returns uuid language sql as $$ select id from inventory_stock_uploads where status='ready' order by finished_at desc limit 1 $$;
create table inventory_stock_batches(upload_id uuid,store_kind text,branch text,product_code text,qty numeric,cost numeric,purchase_day date);
create table inventory_product_costs(product_code text,cost numeric);
create table inventory_sales_daily(branch text, code text,day date,qty numeric);
create table inventory_stock_daily(snapshot_day date,branch text,store text,store_kind text,upload_id uuid,cost_value numeric,near_expiry_value numeric,carried_from date);
create table inventory_expiry_daily_history_v1(snapshot_day date,branch text,store text,upload_id uuid);
create table inventory_liberation_daily(day date,branch text,capital numeric,dead numeric,"over" numeric);
insert into inventory_stock_uploads values ('${one}',current_date,'batches','ready',now());
insert into inventory_stock_daily
 select current_date-i,'${a}',k,k,'${one}',50,3,case when i=2 then current_date-3 end
 from unnest(array['main','doctor','expiry']) k cross join unnest(array[0,1,2,3,121]) i;
insert into inventory_stock_daily values(current_date,'${b}','main','main','${one}',100,1,null),(current_date,'${b}','doctor','doctor','${one}',100,1,null);
insert into inventory_liberation_daily values(current_date-1,'${a}',100,22,15),(current_date-3,'${a}',101,1,2);
insert into inventory_sales_daily values
 ('${a}','active',current_date-90,60),('${a}','active',current_date,30),
 ('${a}','slow',current_date-70,90),('${a}','dead',current_date+1,100),
 ('${a}','returns',current_date-70,-1),('${a}','returns',current_date,1);
insert into inventory_stock_batches values
 ('${one}','main','${a}','active',140,1,null),
 ('${one}','doctor','${a}','active',10,1,null),
 ('${one}','main','${a}','slow',100,1,null),
 ('${one}','doctor','${a}','dead',3,10,null),
 ('${one}','main','${a}','returns',1,2,null),
 ('${one}','expiry','${a}','dead',50,10,null),
 ('${one}','main','${a}','new',5,1,current_date-30),
 ('${one}','main','${b}','nosales',10,4,null);
`);
  await db.exec(migration);
  await db.exec(migration);
  await db.exec('set role anon');
  await assert.rejects(report(null), /not_authorized/);
  await assert.rejects(db.query('select * from inventory_risk_daily_v1'), /permission denied/);
  await assert.rejects(db.query('select capture_inventory_risk_v1($1)', [one]), /permission denied/);
  await db.exec("set test.logged_in='yes'");
  await assert.rejects(report('other'), /inventory_invalid_branch/);
  const r = await report(a);
  assert.equal(r.rows.length, 3); // no carry-forward or unbounded history
  const [current, prior, mismatch] = r.rows;
  assert.deepEqual(
    [current.dead, current.excess, current.near, current.release_dead, current.release_excess],
    [32, 166, 6, 30, 90],
  );
  assert.equal(prior.release_excess, 15);
  assert.equal(prior.excess, null);
  assert.equal(mismatch.release_dead, null);
  assert.equal((await report(b)).rows[0].dead, null); // missing sales
  assert.equal((await report(null)).rows.length, 4);
  await db.exec(`
reset role;
insert into inventory_stock_uploads values ('${two}',current_date,'summary','loading',now()+interval '1 hour');
insert into inventory_stock_batches values ('${two}','main','${a}','dead',4,10,null);
update inventory_stock_daily set upload_id='${two}',near_expiry_value=0 where snapshot_day=current_date;
update inventory_stock_uploads set status='ready' where id='${two}';
`);
  const fresh = (await report(a)).rows[0];
  assert.equal(fresh.dead, 40);
  assert.equal(fresh.near, null);
  assert.equal((await db.query('select * from inventory_risk_daily_v1')).rows.length, 1);
  console.log('inventory risk trends SQL, permissions, coverage and approval passed');
} finally {
  await db.close();
}
