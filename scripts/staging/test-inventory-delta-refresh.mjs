// Synthetic fixtures only; no production connection. Original functions captured for parity.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
const original = "CREATE OR REPLACE FUNCTION public.dawaa_inventory_sales_rebuild_v1(p_from date)\n RETURNS integer\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public', 'pg_catalog'\nAS $function$\ndeclare\n  v_n int;\nbegin\n  delete from public.inventory_sales_daily where day >= p_from;\n  insert into public.inventory_sales_daily (day, branch, code, name, qty, value, invoices)\n  with si as (\n    select s.branch, s.invoice_number, max(s.net_amount) net from public.sales_invoices s\n    where s.invoice_date >= ((p_from - 2)::timestamp at time zone 'UTC') and s.branch in ('فرع شكري', 'فرع الشامي')\n    group by 1, 2)\n  select (i.invoice_date at time zone 'UTC')::date, i.branch, btrim(i.product_code), max(i.product_name),\n         sum(i.quantity - coalesce(nullif(i.raw_data->>'returned_quantity', '')::numeric, 0)),\n         coalesce(sum(i.line_total), 0), count(distinct i.invoice_number)\n  from public.sales_invoice_items_v21 i\n  left join si on si.invoice_number = i.invoice_number and si.branch = i.branch\n  where i.invoice_date >= (p_from::timestamp at time zone 'UTC')\n    and i.branch in ('فرع شكري', 'فرع الشامي')\n    and btrim(coalesce(i.customer_code, '')) not in ('170', '10')\n    and nullif(btrim(coalesce(i.product_code, '')), '') is not null\n    and not public.dawaa_inventory_is_service_v1(i.product_name)\n    and (si.net is null or coalesce(i.line_total, 0) <= greatest(si.net, 0) * 1.3 + 50)\n  group by 1, 2, 3;\n  get diagnostics v_n = row_count;\n  perform public.dawaa_inventory_seller_rebuild_v1(p_from);\n  return v_n;\nend;\n$function$;\nCREATE OR REPLACE FUNCTION public.dawaa_inventory_seller_rebuild_v1(p_from date)\n RETURNS integer\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public', 'pg_catalog'\nAS $function$\ndeclare\n  v_n int;\nbegin\n  delete from public.inventory_sales_seller_daily where day >= p_from or day < (now() at time zone 'Africa/Cairo')::date - 120;\n  insert into public.inventory_sales_seller_daily (day, branch, seller, code, qty, value, invoices)\n  select (i.invoice_date at time zone 'UTC')::date, i.branch,\n         coalesce(public.dawaa_seller_key_v1(s.normalized_seller_name), public.dawaa_seller_key_v1(s.seller_name), 'مش معروف'),\n         btrim(i.product_code),\n         sum(i.quantity - coalesce(nullif(i.raw_data->>'returned_quantity', '')::numeric, 0)),\n         coalesce(sum(i.line_total), 0), count(distinct i.invoice_number)\n  from public.sales_invoice_items_v21 i\n  join public.sales_invoices s on s.id = i.invoice_id\n  where i.invoice_date >= (p_from::timestamp at time zone 'UTC')\n    and i.branch in ('فرع شكري', 'فرع الشامي')\n    and btrim(coalesce(i.customer_code, '')) not in ('170', '10')\n    and nullif(btrim(coalesce(i.product_code, '')), '') is not null\n    and not public.dawaa_inventory_is_service_v1(i.product_name)\n    and coalesce(i.line_total, 0) <= greatest(coalesce(s.net_amount, s.total_amount, 0), 0) * 1.3 + 50\n  group by 1, 2, 3, 4;\n  get diagnostics v_n = row_count;\n  return v_n;\nend;\n$function$;";
const candidate = readFileSync(new URL('./inventory-delta-refresh-candidate.sql', import.meta.url), 'utf8');
const fixture = "\ncreate table public.sales_invoices(id int primary key, invoice_date timestamptz, branch text, invoice_number text, net_amount numeric, total_amount numeric, normalized_seller_name text, seller_name text);\ncreate table public.sales_invoice_items_v21(invoice_id int, invoice_date timestamptz, branch text, invoice_number text, product_code text, product_name text, quantity numeric, raw_data jsonb, line_total numeric, customer_code text);\ncreate table public.inventory_sales_daily(day date, branch text, code text, name text, qty numeric, value numeric, invoices bigint, primary key(day,branch,code));\ncreate table public.inventory_sales_seller_daily(day date, branch text, seller text, code text, qty numeric, value numeric, invoices bigint, primary key(day,branch,seller,code));\ncreate function public.dawaa_inventory_is_service_v1(text) returns boolean language sql immutable as 'select $1 = ''SERVICE''';\ncreate function public.dawaa_seller_key_v1(text) returns text language sql immutable as 'select nullif(btrim($1),'''')';\ninsert into sales_invoices values\n(1,now(),'فرع شكري','A',500,500,'seller-a','A'),\n(2,now(),'فرع الشامي','A',200,200,null,'seller-b'),\n(3,now(),'فرع شكري','B',100,100,'seller-a','A'),\n(4,now()-interval '3 days','فرع شكري','C',100,100,'seller-a','A');\ninsert into sales_invoice_items_v21 values\n(1,now(),'فرع شكري','A',' P1 ','Product',3,'{\"returned_quantity\":\"1\"}',100,'101'),\n(2,now(),'فرع الشامي','A','P1','Product',2,'{}',100,'101'),\n(3,now(),'فرع شكري','B','P2','Product2',1,'{}',30,'101'),\n(3,now(),'فرع شكري','B','P9','SERVICE',1,'{}',30,'101'),\n(3,now(),'فرع شكري','B','PX','Excluded',1,'{}',30,'170'),\n(3,now(),'فرع شكري','B','PY','Over amount',1,'{}',900,'101'),\n(4,now()-interval '3 days','فرع شكري','C','P3','Older',1,'{}',20,'101');\n";
const tables=['inventory_sales_daily','inventory_sales_seller_daily'];
const db = new PGlite();
const rebuild = "select public.dawaa_inventory_sales_rebuild_v1(current_date-2) as n";
async function snapshot(){return Promise.all(tables.map(async t=>(await db.query('select * from public.'+t+' order by 1,2,3,4')).rows));}
async function physical(){return Promise.all(tables.map(async t=>(await db.query('select ctid::text as row_version, * from public.'+t+' order by 2,3,4,5')).rows));}
try {
  await db.exec(fixture);
  await db.exec(original);
  const ref = await db.query(rebuild);
  const baseline = await snapshot();
  assert.equal(baseline[0].length,3);
  assert.equal(baseline[1].length,3);
  const versions = await physical();
  await db.exec(candidate);
  assert.deepEqual((await db.query(rebuild)).rows,ref.rows);
  assert.deepEqual(await snapshot(),baseline,'unchanged results must match');
  assert.deepEqual(await physical(),versions,'unchanged rows must keep their physical versions');
  await db.exec("update sales_invoice_items_v21 set raw_data='{\"returned_quantity\":\"2\"}' where invoice_id=1; delete from sales_invoice_items_v21 where product_code='P2'; update sales_invoices set normalized_seller_name='seller-c' where id=2; insert into sales_invoice_items_v21 values (1,now(),'فرع شكري','A','P4','New',1,'{}',15,'101');");
  const result=await db.query(rebuild);
  const delta=await snapshot();
  await db.exec(original);
  assert.deepEqual((await db.query(rebuild)).rows,result.rows,'same return count');
  assert.deepEqual(await snapshot(),delta,'returns, deletions, seller reassignment and new items match baseline');
  await db.exec(candidate);
  const versions2=await physical();
  await db.query(rebuild);
  assert.deepEqual(await physical(),versions2,'second unchanged refresh must not rewrite rows');
  await db.exec("delete from sales_invoice_items_v21;");
  await db.query(rebuild);
  assert.deepEqual(await snapshot(),[[],[]],'empty source removes stale rollups');
  console.log('PASS: inventory delta parity, unchanged row versions, corrections, empty source');
} finally { await db.close(); }
