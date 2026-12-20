#!/usr/bin/env node
// Exercise the actual transfer RPC against isolated stock and sales evidence.
// No live database or customer data is accessed.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const shokry = 'فرع شكري';
const shami = 'فرع الشامي';
const older = readFileSync('supabase/migrations/20261207123046_inventory_request_links_purchase_transfer_v1.sql', 'utf8');
const oldFunction = older.slice(older.indexOf('CREATE OR REPLACE FUNCTION public.dawaa_inventory_transfer_list_v1'));
const migration = readdirSync('supabase/migrations').find(name => name.endsWith('_inventory_transfer_warehouse_first_v1.sql'));
assert.ok(migration);

async function list(view='recommended', source=null, q='', offset=0, limit=10000) {
  const { rows } = await db.query(
    'select public.dawaa_inventory_transfer_list_v1(null,$1,$2,$3,$4,$5) data',
    [view,source,q,offset,limit],
  );
  return rows[0].data;
}

async function stock(branch, code, kind, qty, days, unit='علبة'){
  await db.query(`insert into inventory_stock_batches
    values ('00000000-0000-4000-8000-000000000001', $1, $2, $3, $4, $4, $5, $6,
    case when $7::int is null then null else (now() at time zone 'Africa/Cairo')::date+$7::int end)`,
    [branch, kind==='doctor'?(branch===shokry?'م. د.وائل':'م. د.معاذ'):branch,kind,code,unit,qty,days]);
}

async function sales(branch,code,q){
  await db.query(`insert into inventory_sales_daily
    values ($1,$2,$2,(now() at time zone 'Africa/Cairo')::date,$3,2),
           ($1,$2,$2,(now() at time zone 'Africa/Cairo')::date-40,$3::numeric*2,2)`,[branch,code,q]);
}

async function demand(code, sender=shokry, target=shami, targetDoctor=0){
  await sales(sender,code,6);
  await sales(target,code,12);
  await stock(target,code,'main',1,150);
  if(targetDoctor)await stock(target,code,'doctor',targetDoctor,150);
}
const resultFor=(result,code,sender=shokry)=>result.rows.find(row=>row.code===code&&row.source_branch===sender);
const lotQty=(r,kind)=>r.lots.filter(l=>l.store_kind===kind).reduce((sum,l)=>sum+l.qty,0);

try {
  await db.exec(`
    create table inventory_stock_uploads(id uuid, snapshot_day date, kind text);
    create table inventory_stock_batches(upload_id uuid,branch text,store text,store_kind text,
      product_code text,product_name text,unit text,qty numeric,expiry date);
    create table inventory_sales_daily(branch text,code text,name text,day date,qty numeric,invoices integer);
    create table fixture_requests(branch text,code text,fingerprint text);
    create function purchase_review_actor_v1() returns uuid language plpgsql as $$
    begin
      if current_setting('fixture.authorized',true) is distinct from 'yes' then raise exception 'not_authorized'; end if;
      return '00000000-0000-4000-8000-000000000002'::uuid;
    end $$;
    create function dawaa_inventory_current_upload_v1(boolean) returns uuid language sql stable as $$
      select '00000000-0000-4000-8000-000000000001'::uuid
    $$;
    create function inventory_request_resolved_items_v1(text)
      returns table(branch text,code text,fingerprint text) language sql stable as $$
      select branch,code,fingerprint from fixture_requests
    $$;
    insert into inventory_stock_uploads values ('00000000-0000-4000-8000-000000000001',(now() at time zone 'Africa/Cairo')::date,'batches');
    set fixture.authorized='yes';
  `);
  // Screenshot example: 5.67 main + 7 doctor, with earlier pharmacy expiry.
  await demand('72697');
  await stock(shokry,'72697','main',5.67,100);
  await stock(shokry,'72697','doctor',7,150);

  // Warehouse insufficiency, older safe pharmacy lot, and duplicate rows per expiry.
  await demand('split');
  await stock(shokry,'split','main',10,100);
  await stock(shokry,'split','doctor',0.5,140);
  await stock(shokry,'split','doctor',0.5,140);
  await demand('fefo');
  await stock(shokry,'fefo','main',10,100);
  await stock(shokry,'fefo','doctor',1,150);
  await stock(shokry,'fefo','doctor',5,160);
  await demand('safe-only');
  await stock(shokry,'safe-only','main',10,100);
  await stock(shokry,'safe-only','doctor',5,45);
  await stock(shokry,'safe-only','doctor',5,-1);
  await stock(shokry,'safe-only','doctor',5,null);
  // Receiving warehouse is counted once in the combined shortage.
  await demand('covered',shokry,shami,2);
  await stock(shokry,'covered','main',10,150);
  await stock(shokry,'covered','doctor',7,150);
  // Guard rails must retain their previous behavior.
  await demand('reserve');
  await stock(shokry,'reserve','main',1,100);
  await stock(shokry,'reserve','doctor',2,150);
  await demand('request');
  await stock(shokry,'request','doctor',10,150);
  await db.exec(`insert into fixture_requests values ('فرع شكري','request','req-1')`);
  await demand('negative');
  await stock(shokry,'negative','main',-1,100);
  await stock(shokry,'negative','doctor',12,150);
  await demand('unit');
  await stock(shokry,'unit','main',10,100);
  await stock(shokry,'unit','doctor',12,150,'شريط');
  await demand('reverse',shami,shokry);
  await stock(shami,'reverse','main',10,100);
  await stock(shami,'reverse','doctor',7,150);

  await db.exec(oldFunction);
  const before=await list();
  assert.equal(resultFor(before,'72697').lots[0].store,shokry,'old function chooses pharmacy');
  await db.exec(readFileSync('supabase/migrations/'+migration,'utf8'));
  const after=await list();
  assert.equal(after.source_policy,'warehouse_first_v1');
  const example=resultFor(after,'72697');
  assert.equal(example.suggested_qty,2);
  assert.equal(example.source_qty,12.67);
  assert.equal(example.source_main,5.67);
  assert.equal(example.source_doctor,7);
  assert.equal(example.source_doctor_transfer,2);
  assert.equal(example.source_main_transfer,0);
  assert.equal(example.lots.length,1);
  assert.equal(example.lots[0].store,'م. د.وائل');
  assert.equal(example.source_doctor-example.source_doctor_transfer,5);
  assert.equal(example.target_main+example.suggested_qty,3);
  const split=resultFor(after,'split');
  assert.deepEqual(split.lots.map(l=>[l.store_kind,l.qty]),[['doctor',1],['main',1]]);
  assert.equal(split.source_main_transfer,1);
  assert.equal(split.source_doctor_transfer,1);
  const fefo=resultFor(after,'fefo');
  assert.deepEqual(fefo.lots.map(l=>[l.store_kind,l.qty]),[['doctor',1],['doctor',1]]);
  assert.ok(fefo.lots[0].expiry<fefo.lots[1].expiry);
  assert.deepEqual(resultFor(after,'safe-only').lots.map(l=>[l.store_kind,l.qty]),[['main',2]]);
  assert.equal(resultFor(after,'reverse',shami).lots[0].store,'م. د.معاذ');
  for(const code of ['covered','reserve','request','negative','unit'])assert.equal(resultFor(after,code),undefined,code);
  const review=await list('review');
  for(const code of ['reserve','request','negative','unit']) {
    const r=resultFor(review,code);
    assert.ok(r?.reason,code);
    assert.deepEqual(r.lots,[]);
    assert.equal(r.suggested_qty,0);
  }
  // Identical suggestions/direction counts; only the locations of eligible units change.
  assert.deepEqual(after.stats,before.stats);
  assert.deepEqual(after.directions,before.directions);
  assert.deepEqual(after.rows.map(r=>[r.source_branch,r.code,r.suggested_qty]),before.rows.map(r=>[r.source_branch,r.code,r.suggested_qty]));
  for(const r of after.rows){
    assert.equal(lotQty(r,'main'),r.source_main_transfer);
    assert.equal(lotQty(r,'doctor'),r.source_doctor_transfer);
    assert.equal(r.source_main_transfer+r.source_doctor_transfer,r.suggested_qty);
    assert.ok(r.source_safe-r.suggested_qty>=r.source_reserve);
    assert.ok(r.suggested_qty<=r.shortage);
    assert.ok(r.lots.every(l=>l.qty>0&&l.qty<=l.available));
    assert.equal(new Set(r.lots.map(l=>[l.store_kind,l.store,l.expiry].join('|'))).size,r.lots.length);
  }
  const paged=await list('recommended',null,'',0,1);
  assert.equal(paged.total,after.total);
  assert.deepEqual(paged.rows,after.rows.slice(0,1));
  const filtered=await list('recommended',shokry,'72697');
  assert.deepEqual(filtered.rows,[example]);
  await db.exec("set fixture.authorized='no'");
  await assert.rejects(list(),/not_authorized/);
  console.log('PASS: actual SQL warehouse-first allocation, FEFO, combined stock, reserve, expiry, requests, units, deduplication, reverse direction, paging and authorization guard.');
} finally {
  await db.close();
}
