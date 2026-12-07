import { describe,it,expect } from 'vitest';
import { purchaseGroup,purchaseProposal,buildPurchasePlan,effectivePurchaseGroup } from './purchasePlan';
import type { InvOrder } from './stock';

const row=(over:Partial<InvOrder>={}):InvOrder=>({
  branch:'فرع شكري',code:'1',name:'Example 20 tablet',company:'',qty:0,
  rate30:30,n90:12,requests:0,need:21,transfer_qty:0,buy_qty:21,
  cost:10,buy_cost:210,in_budget:true,out:true,q30:30,q90:90,
  cost_source:'stock_cost', ...over,
});
describe('conservative purchase review',()=>{
  it('splits inferred categories and retains ambiguous items for review',()=>{
    expect(purchaseGroup('Pampers diapers')).toBe('الإكسسوارات والعناية');
    expect(purchaseGroup('gauze sterile')).toBe('المستلزمات');
    expect(purchaseGroup('Example 20 tablet')).toBe('الأدوية');
    expect(purchaseGroup('unknown cream')).toBe('غير مؤكد - مراجعة');
  });
  it('distinguishes reviewed families, nutrition and service rows',()=>{
    expect(purchaseGroup('NIZAPEX SHAMPOO')).toBe('الأدوية');
    expect(purchaseGroup('BETOLVEX 2 Pre-filled syringes')).toBe('الأدوية');
    expect(purchaseGroup('FUCIDIN CREAM 30 GM')).toBe('الأدوية');
    expect(purchaseGroup('HUMAN ALBUMIN 20% 250 ML')).toBe('الأدوية');
    expect(purchaseGroup('سرنجة انسولين 100 وحدة امريكي BD')).toBe('المستلزمات');
    expect(purchaseGroup('HERO BABY MILK 1')).toBe('التغذية والمكملات');
    expect(purchaseGroup('كاااااش بااااك')).toBe('غير قابل للشراء');
    expect(purchaseGroup('S 10')).toBe('غير مؤكد - مراجعة');
    expect(purchaseProposal(row({name:'كاااااش بااااك'}),7).qty).toBe(0);
  });
  it('honors a code override in both branches and recalculates the decision',()=>{
    const a=row({code:'X',name:'unknown cream'}),b=row({code:'X',name:'unknown cream',branch:'فرع الشامي'});
    expect(effectivePurchaseGroup(a,{'X':'الأدوية'})).toBe('الأدوية');
    const p=buildPurchasePlan([a,b],7,null,{'X':'الأدوية'});
    expect(p.get(a)?.qty).toBe(7);expect(p.get(b)?.qty).toBe(7);
    expect(buildPurchasePlan([a,b],7,null,{'X':'غير قابل للشراء'}).get(b)?.decision).toBe('defer');
  });
  it('holds conflicting product identities even with a manual category',()=>{
    const a=row({code:'72124',name:'ملغى9'}), b=row({code:'72124',name:'sofy maxi',branch:'فرع الشامي'});
    const p=buildPurchasePlan([a,b],7,null,{'72124':'الإكسسوارات والعناية'});
    expect(p.get(a)?.decision).toBe('review');expect(p.get(b)?.qty).toBe(0);
    expect(purchaseProposal(row({name:'كاااااش بااااك'}),7,{'1':'الأدوية'}).qty).toBe(0);
  });
  it('does not subtract an unverified theoretical transfer',()=>{
    const r=row({buy_qty:0,transfer_qty:21,linked_evidence:true,usable_qty:0,verified_transfer_qty:0,expired_qty:0});
    expect(purchaseProposal(r,7).qty).toBe(7);
    expect(purchaseProposal({...r,verified_transfer_qty:4},7).qty).toBe(3);
    expect(purchaseProposal({...r,verified_transfer_qty:7},7).decision).toBe('transfer');
    expect(purchaseProposal({...r,evidence_day:'2026-12-07',last_purchase_invoice_day:'2026-12-07'},7).decision).toBe('review');
    expect(purchaseProposal({...r,qty:7,usable_qty:0,expired_qty:7},7).qty).toBe(7);
  });
  it('holds an already pending supplier item from repeat purchase',()=>{
    const r=row({pending_supplier_lines:1});
    expect(purchaseProposal(r,7).decision).toBe('review');
    expect(purchaseProposal(r,7).qty).toBe(0);
  });
  it('uses a short replenishment window and never exceeds theoretical quantity',()=>{
    expect(purchaseProposal(row(),7).qty).toBe(7);
    expect(purchaseProposal(row({transfer_qty:4,buy_qty:17}),7).qty).toBe(3);
    expect(purchaseProposal(row({buy_qty:2}),7).qty).toBe(2);
  });
  it('does not propose low-demand or sufficiently covered stock for purchase',()=>{
    expect(purchaseProposal(row({q30:1,n90:2}),7).decision).toBe('defer');
    expect(purchaseProposal(row({qty:9,out:false}),7).decision).toBe('defer');
    expect(purchaseProposal(row({name:'shampoo',q30:2,n90:4}),7).decision).toBe('defer');
  });
  it('holds incomplete, negative, estimated cost and unclassified lines for review',()=>{
    for(const r of [row({q30:undefined}),row({qty:-1}),row({cost_source:'estimated_from_price'}),row({name:'unknown cream'}),row({requests:1,q30:0,n90:0})]){
      expect(purchaseProposal(r,7).decision).toBe('review');
      expect(purchaseProposal(r,7).qty).toBe(0);
    }
    expect(purchaseProposal(row({buy_qty:0,transfer_qty:21}),7).decision).toBe('transfer');
  });
  it('respects separate branch caps, prioritizes requests, and does not force spending',()=>{
    const a=row({code:'a'}), b=row({code:'b',requests:1}), c=row({code:'c',branch:'فرع الشامي'});
    const p=buildPurchasePlan([a,b,c],7,75);
    expect(p.get(b)?.cost).toBe(70);
    expect(p.get(a)?.decision).toBe('defer');
    expect(p.get(c)?.cost).toBe(70);
    expect(buildPurchasePlan([a],7,1000).get(a)?.cost).toBe(70);
  });
});
