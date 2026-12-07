import type { InvOrder } from './stock';

export const PURCHASE_GROUPS = ['الأدوية','المستلزمات','الإكسسوارات والعناية','غير مؤكد - مراجعة'] as const;
export type PurchaseGroup = typeof PURCHASE_GROUPS[number];
export type PurchaseDecision = 'buy' | 'review' | 'defer' | 'transfer';
export const PURCHASE_DECISIONS: Record<PurchaseDecision,string> = {
  buy:'شراء أولوية', review:'مراجعة قبل الشراء', defer:'تأجيل', transfer:'تحويل فقط',
};

// Inferred display group, not a verified pharmaceutical classification.
export function purchaseGroup(name: string): PurchaseGroup {
  const n=(name||'').toLowerCase();
  if (/(cotton candy|cotton pads?|make[ -]?up|roll[ -]?on|deodorant|diapers?|pampers|always|carefree|حفاض|بامبرز|فوط صحية|مزيل عرق|قطن (مكياج|اذن|أذن)|shampoo|conditioner|hair mask|شامبو|بلسم|ماسك|cleanser|face wash|serum|lotion|sunscreen|sun screen|\bspf\b|micellar|toothpaste|toothbrush|معجون أسنان|فرشاة أسنان|teether|pacifier|feeding bottle|ببرونة|ببرونه|لهاية|مشط|hair brush|nail clipper|perfume|body mist|عطر|مكياج|اكسسوار|إكسسوار)/i.test(n)) return 'الإكسسوارات والعناية';
  if (/(^\s*(syringes?|syring|seringes?)\b|سرنج[ةات]*|سرنجه|\b(cannulas?|canulas?|cannulae|catheters?|gauze|gause|dressing|bandages?|sutures?|scalpels?|lancets?)\b|كانيول|كانول|قسطرة|دريسينج|رباط (ضاغط|جبس)|شاش|غيار قيصري|\bcotton\b.*\b(gm|gram|g)\b|^\s*cotton\s*[- ]*[0-9]|قطن.*(جرام|جم)|^\s*قطن\s*$|^\s*(alice\s+)?gloves?\s*$|\b(examination|surgical|sterile|medical|latex|nitrile)\b.*\bgloves?\b|\bgloves?\b.*\b(examination|surgical|sterile|medical|latex|nitrile)\b|\b(infusion|giving|blood|iv)\s+sets?\b|urine bag|wound plaster|umbilical plaster|قفاز طبي|جوانتي|محبس ثلاثي|وصلات محاليل|test strips?|glucometer|thermometer|شرائط قياس|جهاز قياس|ترمومتر)/i.test(n)) return 'المستلزمات';
  if (/(baby milk|infant formula|aptamil|bebelac|\bnan [123]\b|لبن أطفال|supplement|multivitamin|مكمل غذائي)/i.test(n)) return 'غير مؤكد - مراجعة';
  if (/(\b(tabs?|tablets?|caps?|capsules?|softgels?|amps?|ampoules?|vials?|inj|injections?|syrup|suppositories|suppository|supp|suspension|oral solution|inhaler|effervescent)\b|[0-9](tabs?|caps?|amps?|vials?|inj)\b|قرص|اقراص|أقراص|كبسول|أمبول|امبول|حقن|لبوس|تحاميل|شراب|فوار)/i.test(n)) return 'الأدوية';
  return 'غير مؤكد - مراجعة';
}

export type SmartPurchase = {
  group:PurchaseGroup; decision:PurchaseDecision; qty:number; cost:number;
  reason:string; candidateQty:number;
};

export function purchaseProposal(row:InvOrder, days:number):SmartPurchase {
  const group=purchaseGroup(row.name);
  const result=(decision:PurchaseDecision,reason:string,qty=0,candidateQty=qty):SmartPurchase=>({group,decision,reason,qty,candidateQty,cost:Math.round(qty*row.cost*100)/100});
  if(row.buy_qty<=0)return result('transfer','الاحتياج مغطى بالتحويل المقترح');
  if(row.q30==null||row.q90==null||row.cost_source==null)return result('review','بيانات القرار غير مكتملة');
  if(row.qty<0)return result('review','رصيد سالب: تحقق من الرصيد الفعلي');
  if(group==='غير مؤكد - مراجعة')return result('review','تصنيف الصنف يحتاج تأكيد');
  if(row.cost_source!=='stock_cost'||row.cost<=0)return result('review','تأكيد تكلفة الشراء أولاً');
  const stock=Math.max(0,row.qty)+Math.max(0,row.transfer_qty);
  const q30=Math.max(0,row.q30);
  const rate=Math.min(q30/30,Math.max(0,row.rate30)/30);
  const accessory=group==='الإكسسوارات والعناية';
  const horizon=accessory?Math.min(days,7):days;
  const repeated=q30>=2&&row.n90>=(accessory?5:3);
  const customerNeed=row.requests>0&&stock<=0;
  if(!repeated){
    if(row.requests>0)return result('review','طلب عميل يحتاج تأكيد الكمية؛ الحركة غير كافية');
    return result('defer','حركة حديثة أو تكرار بيع غير كافيين');
  }
  const gap=Math.max(0,Math.ceil(rate*horizon-stock));
  const qty=Math.min(Math.max(0,Math.floor(row.buy_qty)),Math.max(gap,customerNeed?1:0));
  if(qty<=0)return row.requests>0?result('review','يوجد طلب عميل؛ تحقق من الكمية المتاحة'):result('defer','الرصيد والتحويل يغطيان المدة المختصرة');
  return result('buy',customerNeed?'طلب عميل مع نفاد الرصيد وحركة متكررة':'تعويض احتياج قريب بحركة بيع متكررة',qty);
}

// Allocate separately per branch; requests first, then out of stock, then original server rank.
// The budget is an upper bound, not a target. Never allocate more than the candidate.
export function buildPurchasePlan(rows:InvOrder[], days:number,budget:number|null):Map<InvOrder,SmartPurchase> {
  const entries=rows.map((row,index)=>({row,index,plan:purchaseProposal(row,days)}));
  const output=new Map<InvOrder,SmartPurchase>(entries.map(e=>[e.row,e.plan]));
  const spent=new Map<string,number>();
  for(const e of entries.filter(e=>e.plan.decision==='buy').sort((a,b)=>Number(b.row.requests>0)-Number(a.row.requests>0)||Number(b.row.out)-Number(a.row.out)||a.index-b.index)){
    const used=spent.get(e.row.branch)??0;
    const cents=Math.round(e.plan.cost*100);
    if(budget!=null&&used+cents>Math.floor(budget*100)){
      output.set(e.row,{...e.plan,decision:'defer',qty:0,cost:0,reason:'مؤجل بسبب سقف الميزانية'});
      continue;
    }
    spent.set(e.row.branch,used+cents);
  }
  return output;
}
