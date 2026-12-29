// Run with node scripts/verification/test-inventory-cross-branch.mjs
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

  const patch = readFileSync('supabase/migrations/20261229124606_inventory_cross_branch_alerts.sql', 'utf8');
  const cross = async (view = 'bought', src = null, risk = 'all', q = '') =>
    (
      await db.query(
        'select dawaa_inventory_cross_branch_v1(current_date,(select finished_at from inventory_stock_uploads where id=$1),$2,$3,7,$4,$5,0) r',
        [one, src, view, risk, q],
      )
    ).rows[0].r;
  await db.exec(`
    set test.logged_in='yes';
    alter table inventory_stock_batches add column expiry date default current_date+300, add column product_name text default 'demo',add column unit text default 'box';
    update inventory_stock_batches set expiry=current_date+120 where product_code='dead';
    insert into inventory_sales_daily values ('${b}','dead',current_date,9),('${b}','dead',current_date-1,-1),('${b}','slow',current_date-90,1);
    create table purchase_review_invoice_flags(store text,serial text,excluded boolean);
    create table purchase_review_supplier_terms(supplier_code text,excluded boolean);
    create table purchase_review_invoices(store text,serial text,branch text,invoice_day date,supplier_code text,supplier_name text,net numeric);
    create table purchase_review_invoice_lines(store text,serial text,code text,name text,qty numeric,return_qty numeric,buy_total numeric);
    create function dawaa_cs_is_transfer_supplier_v1(text,text,text) returns boolean language sql as $$select $2='T'$$;
    create function dawaa_real_supplier_v1(text) returns text language sql as $$select nullif($1,'جرد')$$;
    create table sent(role text,kind text,k text);
    create function emit_system_notification_v2(p_recipient_role text,p_notification_type text,p_title text,p_message text,
       p_entity_type text,p_entity_id text,p_action_url text,p_priority text,p_metadata jsonb,p_dedupe_key text,p_requires_action boolean,p_sound_enabled boolean)
    returns void language sql as $$insert into sent values($1,$2,$10)$$;
    insert into purchase_review_invoices select 'store',v,'${b}',current_date,v,v,100 from unnest(array['T','8','flag','exclude','bought','returned','old']) v;
    insert into purchase_review_invoice_flags values ('store','flag',true);
    insert into purchase_review_supplier_terms values ('exclude',true);
    insert into purchase_review_invoice_lines values ('store','old','slow','demo',1,0,100);
  `);
  await db.exec(patch);
  await db.exec(patch);
  assert.equal((await report(a)).rows[0].excess, 166);
  assert.equal((await db.query('select * from sent')).rows.length, 0);
  await db.exec(`insert into purchase_review_invoice_lines
     select 'store',v,'dead','demo',2,case when v='returned' then 2 else 0 end,100
     from unnest(array['T','8','flag','exclude','bought','returned']) v;
    insert into purchase_review_invoice_lines values ('store','bought','dead','demo',2,1,20);`);
  const sent = (await db.query('select * from sent')).rows;
  assert.equal(sent.length, 1);
  assert.equal(sent[0].role, 'general_manager');
  assert.equal(sent[0].kind, 'inventory');
  const state = await cross('bought', a);
  assert.deepEqual([state.sold, state.bought, state.empty, state.prior, state.total], [1, 2, 1, 0, 2]);
  const m = state.rows.find((x) => x.code === 'dead');
  assert.deepEqual([m.bought, m.qty, m.sold, m.near_qty, m.dead, m.src, m.dst], [3, 3, 8, 3, true, a, b]);
  assert.equal((await cross('bought', a, 'over')).total, 1);
  assert.equal((await cross('sold', a, 'near', 'dead')).total, 1);
  assert.equal((await cross('empty', b)).total, 0);
  await assert.rejects(cross('other'), /invalid_scope/);
  await db.exec(
    `insert into inventory_cross_risks_v1 values(current_date-1,'${a}','dead','${one}',4,true,false,null,null,now()-interval '1 day');`,
  );
  const prior = await cross('bought', a, 'dead');
  assert.equal(prior.prior, 1);
  assert.equal(prior.rows[0].near_qty, null);
  assert.equal(prior.rows[0].risk_qty, 4);
  await db.exec("set test.logged_in='no'");
  await assert.rejects(cross(), /not_authorized/);
  await db.exec('set role anon');
  await assert.rejects(db.query('select * from inventory_cross_risks_v1'), /permission denied/);
  await assert.rejects(
    db.query('select * from inventory_cross_buys_v1(current_date,current_date,null)'),
    /permission denied/,
  );
  console.log('Cross-branch filters, evidence, returns, access and notification tests passed');
} finally {
  await db.close();
}
