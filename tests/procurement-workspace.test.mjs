// node --experimental-strip-types --test tests/procurement-workspace.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { monthRange, monthSummary } from '../src/lib/purchaseReview/ledger.ts';
import { purchaseBonus, searchText, supplierRows } from '../src/lib/purchaseReview/workspace.ts';
import { effectivePurchaseGroup } from '../src/lib/inventory/purchasePlan.ts';
import { getRoutePermissions, hasPermission } from '../src/lib/core/permissionSystem.ts';

test('calendar boundaries include the 26th and the 31st, then reset',()=>{
  assert.deepEqual(monthRange('2026-12-26'),{from:'2026-12-01',to:'2026-12-31',key:'2026-12'});
  assert.equal(monthRange('2026-12-31',1).from,'2027-01-01');
  assert.equal(monthRange('2028-02-05').to,'2028-02-29');
});
test('cash and credit across both branches, no other month, excluded invoice or transfer',()=>{
  const line={branch:'فرع الشامي',payment:'cash',store:'A',day:'2026-12-01',invoices:1,net:1_000_000,supplier_code:'1'};
  const data={suppliers:[{code:'X',excluded:true}],lines:[line,{...line,branch:'فرع شكري',payment:'credit',store:'B',day:'2026-12-31',net:550_000},
    {...line,supplier_code:'X'},{...line,excluded:true},{...line,day:'2027-01-01'},{...line,day:'2026-11-30'}]};
  const total=monthSummary(data,monthRange('2026-12-27')).total;
  assert.equal(total.invoices,2);
  assert.equal(total.excluded,2_000_000);
  assert.equal(purchaseBonus(total.net).amount,0);
  assert.equal(purchaseBonus(total.net).exceededBy,50_000);
  assert.equal(purchaseBonus(1_500_000).amount,1_000);
  assert.equal(purchaseBonus(1_400_000).amount,2_000);
  assert.equal(purchaseBonus(1_400_000.01).amount,1_000);
  assert.equal(purchaseBonus(1_500_000.01).amount,0);
  assert.equal(purchaseBonus(1_500_000.01).exceededBy,0.01);
  assert.throws(()=>purchaseBonus(NaN));
  assert.throws(()=>purchaseBonus(-1));
});
test('inventory classifier respects an override and search accepts Arabic digits',()=>{
  assert.equal(effectivePurchaseGroup({name:'Shampoo',code:'1'}),'الإكسسوارات والعناية');
  assert.equal(effectivePurchaseGroup({name:'Shampoo',code:'1'},{1:'الأدوية'}),'الأدوية');
  assert.equal(searchText(' ١٢٧٧٣ '),'12773');
});
test('an ordinary assistant cannot enter and delegated access does not grant purchases admin',()=>{
  const [key]=getRoutePermissions('/procurement');
  assert.equal(key,'view_procurement_workspace');
  assert.equal(hasPermission('assistant', key),false);
  const u={role:'assistant',permissions:{[key]:true,manage_procurement_operations:true}};
  assert.equal(hasPermission(u,key),true);
  assert.equal(hasPermission(u,'manage_purchases'),false);
  assert.equal(hasPermission(u,'manage_payroll'),false);
});
test('delegation never replaces the owner check on financial or destructive operations',()=>{
  const sql=['20261227131000_procurement_workspace_v1.sql','20261227131800_procurement_operations_v1.sql'].map(n=>readFileSync(new URL('../supabase/migrations/'+n,import.meta.url),'utf8')).join('\n');
  assert.match(sql,/dawaa_current_staff_account_id_strict/);
  assert.match(sql,/public\.confirm_inventory_supplier_receipt_v1/);
  assert.match(sql,/public\.record_inventory_request_fulfillment_v1/);
  assert.doesNotMatch(sql,/public\.(?:void_|cancel_|delete_|add_purchase_review_payment|record_inventory_expiry_recovery|import_purchase)/);
});

import { assistantHomePath } from '../src/lib/navigation/assistantHome.ts';
test('purchasing has its own landing, daily service and ordinary assistants retain theirs',()=>{
  assert.equal(assistantHomePath(k=>k==='view_procurement_workspace'),'/procurement');
  assert.equal(assistantHomePath(()=>true),'/customer-service-tasks');
  assert.equal(assistantHomePath(()=>false),'/assistant-operational-log');
});

test('one supplier row per code, keeping the actual branch invoices and unrounded totals', () => {
  const line = { day:'2026-12-10', branch:'فرع شكري', store:'A', payment:'credit',
    supplier_code:'77', invoices:2, net:10.125 };
  const data = {
    suppliers:[{code:'77',name:'مورد مشترك'}, {code:'78',name:'مورد مشترك'}, {code:'99',excluded:true}],
    lines:[
      line, {...line, payment:'cash',net:1.875,invoices:1},
      {...line,branch:'فرع الشامي',store:'B',net:20},
      {...line,supplier_code:'78',net:31},
      {...line,supplier_code:'99'}, {...line,excluded:true}, {...line,day:'2026-11-30'},
    ],
  };
  const { suppliers, total } = monthSummary(data, monthRange('2026-12-27'));
  const rows = supplierRows(suppliers);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => [r.code,r.net,r.invoices]), [['77',32,5],['78',31,2]]);
  assert.equal(rows.reduce((sum,r) => sum + r.net,0), total.net);
  assert.equal(rows.reduce((sum,r) => sum + r.invoices,0), total.invoices);
  assert.equal(rows[0].branches.length, 2);
  assert.equal(supplierRows(suppliers,'فرع شكري',' ٧٧ ')[0].net, 12);
  assert.equal(supplierRows(suppliers,'فرع الشامي','مشترك')[0].invoices, 2);
  assert.equal(supplierRows(suppliers,'فرع الشامي','٧٨').length, 0);
  assert.equal(supplierRows(suppliers,'','99').length, 0);
  assert.equal(supplierRows(suppliers,'','77')[0].branches.find(b=>b.branch==='فرع شكري').cash,1.875);
  assert.deepEqual(supplierRows([]), []);
});
