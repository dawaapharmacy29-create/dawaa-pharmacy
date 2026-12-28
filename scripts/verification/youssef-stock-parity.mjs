// Runs the repository's own SQL in a disposable in-process catalog with synthetic
// inventory. Test stubs only supply the actor/upload and normalized lookup terms.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
const output = buildSync({
  stdin: {
    contents:
      "export {stockResult} from './src/lib/youssefLookup';export {planAssistant} from './src/lib/youssefIntent';",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  external: ['./inventory/stock'],
});
const module = { exports: {} };
new Function('module', output.outputFiles[0].text)(module);
const { stockResult, planAssistant } = module.exports;
const db = new PGlite();
try {
  await db.exec(
    'create role anon;create role authenticated;create table inventory_stock_uploads(id uuid,snapshot_day date);create table inventory_stock_batches(upload_id uuid,branch text,product_code text,product_name text,company text,qty numeric,store_kind text,expiry date,cost numeric,price numeric);create table inventory_sales_daily(day date,code text,name text,branch text,qty numeric);'
  );
  await db.exec(
    "create function purchase_review_actor_v1() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000002'::uuid$$;create function dawaa_inventory_current_upload_v1(boolean) returns uuid language sql as $$select id from inventory_stock_uploads limit 1$$;create function dawaa_inventory_norm_name_v1(text) returns text language sql as $$select lower(trim($1))$$;"
  );
  await db.exec(
    readFileSync('supabase/migrations/20261127100000_inventory_item_search_v1.sql', 'utf8')
  );
  await db.exec(
    readFileSync('supabase/migrations/20261228213000_youssef_inventory_branch_evidence_v1.sql', 'utf8')
  );
  const lookup = async (code) =>
    (await db.query('select dawaa_inventory_item_search_v1(array[$1::text]) as report', [code]))
      .rows[0].report;
  assert.equal((await lookup('80635')).empty, true);
  await db.exec(
    "insert into inventory_stock_uploads values ('00000000-0000-0000-0000-000000000001',(now() at time zone 'Africa/Cairo')::date)"
  );
  for (const [branch, store, qty] of [
    ['فرع شكري', 'main', 1],
    ['فرع الشامي', 'doctor', 2],
    ['فرع الشامي', 'main', 3],
    ['فرع الشامي', 'expiry', 8],
  ]) {
    await db.query(
      "insert into inventory_stock_batches select id,$1,'80635','test 100 ml','demo',$2,$3,snapshot_day+90,10,15 from inventory_stock_uploads",
      [branch, qty, store]
    );
  }
  const data = await lookup('80635');
  assert.deepEqual([data.rows[0].shokry, data.rows[0].shami, data.rows[0].expiry_store], [1, 5, 8]);
  const [step] = planAssistant('صنف 80635 عندنا منه كام؟ اعمل ستوري لو فيه علبتين');
  assert.equal(step.kind, 'design');
  const result = stockResult(step.choice, data.rows, data.day, true);
  assert.deepEqual(
    result.table.rows.map((r) => r[3]),
    [1, 5]
  );
  assert.deepEqual(
    result.products.map((p) => [p.branch, p.qty, p.price]),
    [['فرع الشامي', 5, 15]]
  );
  await db.exec(`
    update inventory_stock_batches set price=77, expiry=expiry+10 where branch='فرع شكري';
    update inventory_stock_batches set price=91, expiry=expiry-20 where store_kind='expiry';
  `);
  const scoped = await lookup('80635');
  const split = stockResult(step.choice, scoped.rows, scoped.day, true);
  assert.deepEqual(split.table.rows.map(r => r[4]), [77, 15]);
  assert.ok(split.table.rows[0][5] > split.table.rows[1][5]);
  assert.equal(split.products[0].expiry, split.table.rows[1][5]);
  assert.equal(scoped.rows[0].price, 91); // Legacy field retained for other consumers.
  await db.exec("update inventory_stock_batches set price=17 where store_kind='doctor'");
  const conflict = await lookup('80635');
  const mixed = stockResult(step.choice, conflict.rows, conflict.day, true);
  assert.equal(mixed.table.rows[1][4], '15 – 17');
  assert.equal(mixed.products[0].price, null);
  assert.equal((await lookup('11119')).rows.length, 0);
  console.log(
    'PASS — original inventory RPC in local PostgreSQL and Youssef agree on both branches, doctor stock, expiry exclusion, price and design threshold.'
  );
} finally {
  await db.close();
}
