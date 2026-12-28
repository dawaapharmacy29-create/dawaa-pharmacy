// node --experimental-strip-types --test tests/reconciliation-queue.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditQueue, shiftIssue, supplierIssue, transferIssue } from '../src/lib/purchaseReview/reviewQueue.ts';

const today = '2026-12-27';
const day = { date:'2026-12-26', covered:true, invoiceTotal:3000, missing:[], repeated:[],
  equalCash:[], trace:{ rows:[{s:{cash_handover:10}}] } };
const row = { status:'review', day, issues:[], review:{remaining:[],resolved:false,stale:false} };
const open = (kind,left) => ({ subject:{kind}, left });

test('no resolved, matched or grace-period-only cases in the action list', () => {
  const results = auditQueue([
    {...row,status:'matched'},
    {...row,review:{...row.review,resolved:true}},
    {...row,status:'timing'},
    {...row,issues:[{waiting:true}]},
    {...row,status:'missing',day:{...day,date:today,covered:false}},
  ],today);
  assert.equal(results.count,0);
  assert.equal(results.waiting.length,3);
});

test('one placement per branch and day, sorted by outstanding amounts, all reasons preserved', () => {
  const make = (vault, remaining) => ({...row,review:{...row.review,vault,remaining}});
  const first = make('shokry',[open('cash',30)]);
  const second = make('shamy',[open('cash',80),open('wallet',30)]);
  const more = [...Array(5)].map((_,i) => ({...first,day:{...day,date:'2026-12-0'+(i+1)}}));
  const q = auditQueue([first,second,...more],today);
  assert.equal(q.count,7);
  assert.equal(q.buckets.length,1);
  assert.equal(q.buckets[0].reason,'cash');
  assert.equal(q.buckets[0].items[0],second);
  assert.equal(q.buckets[0].items[0].review.remaining.length,2);
});

test('partial coverage, repeat flags, stale reviews and mixed Visa problems stay actionable', () => {
  const q = auditQueue([
    {...row,day:{...day,missing:['ليلي']}},
    {...row,day:{...day,covered:false}},
    {...row,day:{...day,equalCash:[1]}},
    {...row,review:{...row.review,stale:true}},
    {...row,issues:[{waiting:true},{}],review:{...row.review,remaining:[open('invoices',15)]}},
    {...row,day:{...day,invoiceTotal:null}},
    {...row,day:{...day,trace:{rows:[{s:{cash_handover:null}}]}}},
  ],today);
  assert.deepEqual(q.buckets.map(g=>g.reason),['closing','coverage','repeated','stale','invoices','sales','estimate']);
});

test('shift review respects the ledger mismatch flag and does not price incomplete days', () => {
  const names = ['صباحي','مسائي','ليلي'];
  const d = { date:day.date,mismatch:false,shifts:names.map(shift_type=>({shift_type,cash_handover:32})) };
  const v = {opening_date:'2026-01-01',last_date:day.date};
  const check = (fields={},vault=v)=>shiftIssue({...d,...fields},vault,names,today);
  assert.equal(check().needsReview,false);
  assert.equal(check({mismatch:true}).needsReview,true);
  assert.equal(check({shifts:d.shifts.slice(0,2)}).comparable,false);
  assert.equal(check({shifts:[...d.shifts,d.shifts[1]]}).needsReview,true);
  assert.equal(check({shifts:d.shifts.map(s=>({...s,cash_handover:null}))}).comparable,false);
  assert.equal(check({}, {...v,last_date:null}).needsReview,true);
  assert.equal(check({date:today,mismatch:true}).needsReview,false);
});

test('only actionable supplier entries and transfers need review', () => {
  for (const status of ['pending','conflict','before']) assert.ok(supplierIssue({status}));
  for (const status of ['linked','ignored']) assert.equal(supplierIssue({status}),null);
  assert.ok(supplierIssue({status:'linked',possibleManual:true}));
  assert.ok(supplierIssue({status:'linked',outside:75}));
  assert.match(supplierIssue({status:'conflict',conflictReason:'اختلاف المبلغ'}),/المبلغ/);
  assert.equal(transferIssue({date:today,days:1},false),null);
  assert.equal(transferIssue({confirmed_at:today},true),null);
  assert.ok(transferIssue({date:day.date,days:3},true));
  assert.ok(transferIssue({date:null},false));
});
