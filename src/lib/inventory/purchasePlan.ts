import type { InvOrder } from './stock';

export const PURCHASE_GROUPS = ['الأدوية','المستلزمات','الإكسسوارات والعناية','التغذية والمكملات','غير مؤكد - مراجعة','غير قابل للشراء'] as const;
export type PurchaseGroup = typeof PURCHASE_GROUPS[number];
export type PurchaseDecision = 'buy' | 'review' | 'defer' | 'transfer';
export const PURCHASE_DECISIONS: Record<PurchaseDecision,string> = {
  buy:'شراء أولوية', review:'مراجعة قبل الشراء', defer:'تأجيل', transfer:'تحويل فقط',
};

// Inferred display group, not a verified pharmaceutical classification.
export function purchaseGroup(name: string): PurchaseGroup {
  const n=(name||'').toLowerCase().normalize('NFKC').trim();
  // Explicit non-stock ledger rows, not real purchase items.
  if (/^(?:ك+ا+ش+\s*ب+ا+ك+|cash\s*back|ملغ[ىي]\s*\d*|cancelled\s*\d*)$/i.test(n)) return 'غير قابل للشراء';
  // Specific reviewed product families take precedence over presentation words.
  if (/\b(?:nizapex|fucidin|fucicort|betaderm|kenacomb|elica\s*m|momenta|carbamide|diprosalic|kerella|lamifen|iverzine|miconaz|oracure|voltaren|reparil|iruxol|garamycin|texacort|mupirax|betadine|healosol|otrivin|bivatracin|polyfresh|tobradex|nasonex|prisoline|otal|oxymet|rhinex|dexatrol|hyfresh|picola[xs]|vidrop|cetal|notussil|pulmicort|lantus|novorapid|ap(idra)|tresiba|mixtard|betolvex|influva[cx]|ondalenz|melacryst|zithotrac|lidocaine|amrizole|duspatalin|enemax|piperacillin|tazobactam|depakine|azathioprine|seloken|spasulance|medalgesic|sodium\s+chloride|water\s+solvent|catafast|urivin|acetylcisteine|urosolvine|gaviscon|epimag|downoprazol|lolawest|tussistop|simethicone|levohistam|human\s+albumin|methyltechno\d*|ivypront|flamotal|empacoza|norhinose|vaxigrip|hemoclar|nostamine|fenistil|ryaltris|terramycin|toujeo|megamox|omnic|memexa|flixonase|deltarhino|dentinox|esomium|clindasol|tobrin|farcolin|faktu|clexane|insulin\s+actrapid|bronchicum|pridocaine|nystatin|nitrong|erastapex)\b/i.test(n)) return 'الأدوية';
  if (/(?:baby\s+check|silkplast|بلاستر|جهاز محلول|سن قلم انسولين|كمام[ةه]|mask\s+medical|جوانت[ىي]|tempo\s+cool|alcohol\s*70|alcohol\s*1\s*litt?er)/i.test(n)) return 'المستلزمات';
  if (/(?:hero\s*baby|hero\s*vi(?:tamin)?|hero\s*nutrasense|nestogen|pedi amil|pediamil|melatonin|neutragaia|vita\s*d3|limitless|lacto\s*[123]|nido|bebelac|aptamil|infant\s*formula|baby\s*milk|\bnan\s*[123]|لبن أطفال|omega\s*3|limitless|supplement|multivitamin|مكمل غذائي)/i.test(n)) return 'التغذية والمكملات';
  if (/(?:\btissues?\b|molfix|sofy|molped|gillette|gillete|orovex|private\s+extrathin|shower\s+gel|سوفى|سوڤي|مناديل|cotton\s*buds?|قطن اذن|قطن أذن)/i.test(n)) return 'الإكسسوارات والعناية';
  if (/(cotton candy|cotton pads?|make[ -]?up|roll[ -]?on|deodorant|diapers?|pampers|always|carefree|حفاض|بامبرز|فوط صحية|مزيل عرق|قطن (مكياج|اذن|أذن)|shampoo|conditioner|hair mask|شامبو|بلسم|ماسك|cleanser|face wash|serum|lotion|sunscreen|sun screen|\bspf\b|micellar|toothpaste|toothbrush|معجون أسنان|فرشاة أسنان|teether|pacifier|feeding bottle|ببرونة|ببرونه|لهاية|مشط|hair brush|nail clipper|perfume|body mist|عطر|مكياج|اكسسوار|إكسسوار)/i.test(n)) return 'الإكسسوارات والعناية';
  if (/(^\s*(syringes?|syring|seringes?)\b|سرنج[ةات]*|سرنجه|\b(cannulas?|canulas?|cannulae|catheters?|gauze|gause|dressing|bandages?|sutures?|scalpels?|lancets?)\b|كانيول|كانول|قسطرة|دريسينج|رباط (ضاغط|جبس)|شاش|غيار قيصري|\bcotton\b.*\b(gm|gram|g)\b|^\s*cotton\s*[- ]*[0-9]|قطن.*(جرام|جم)|^\s*قطن\s*$|^\s*(alice\s+)?gloves?\s*$|\b(examination|surgical|sterile|medical|latex|nitrile)\b.*\bgloves?\b|\bgloves?\b.*\b(examination|surgical|sterile|medical|latex|nitrile)\b|\b(infusion|giving|blood|iv)\s+sets?\b|urine bag|wound plaster|umbilical plaster|قفاز طبي|جوانتي|محبس ثلاثي|وصلات محاليل|test strips?|glucometer|thermometer|شرائط قياس|جهاز قياس|ترمومتر)/i.test(n)) return 'المستلزمات';
  if (/(baby milk|infant formula|aptamil|bebelac|\bnan [123]\b|لبن أطفال|supplement|multivitamin|مكمل غذائي)/i.test(n)) return 'التغذية والمكملات';
  if (/(\b(tabs?|tablets?|caps?|capsules?|softgels?|amps?|ampoules?|vials?|inj|injections?|syrup|suppositories|suppository|supp|suspension|oral solution|inhaler|effervescent|syr|syp|sus|susp|sach|sachets?|lozenges?)\b|[0-9](tabs?|caps?|amps?|vials?|inj|sach|susp|syr)\b|قرص|اقراص|أقراص|كبسول|أمبول|امبول|حقن|لبوس|تحاميل|شراب|فوار)/i.test(n)) return 'الأدوية';
  return 'غير مؤكد - مراجعة';
}

export type PurchaseCategoryOverrides = Record<string, PurchaseGroup>;
export function effectivePurchaseGroup(row: Pick<InvOrder,'name'|'code'>, overrides: PurchaseCategoryOverrides = {}): PurchaseGroup {
  return Object.prototype.hasOwnProperty.call(overrides,row.code) ? overrides[row.code] : purchaseGroup(row.name);
}

export type SmartPurchase = {
  group:PurchaseGroup; decision:PurchaseDecision; qty:number; cost:number;
  reason:string; candidateQty:number;
};

export function purchaseProposal(row:InvOrder, days:number, overrides:PurchaseCategoryOverrides={}):SmartPurchase {
  const group=effectivePurchaseGroup(row,overrides);
  const result=(decision:PurchaseDecision,reason:string,qty=0,candidateQty=qty):SmartPurchase=>({group,decision,reason,qty,candidateQty,cost:Math.round(qty*row.cost*100)/100});
  if(purchaseGroup(row.name)==='غير قابل للشراء'||group==='غير قابل للشراء')return result('defer','كود خدمة أو صنف مستبعد من الشراء');
  if((row.pending_supplier_lines??0)>0)return result('review','طلبية مسجلة لدى المورد لم يكتمل استلامها؛ راجع المتبقي قبل تكرار الشراء');
  if(!row.linked_evidence&&row.buy_qty<=0)return result('transfer','الاحتياج مغطى بالتحويل النظري');
  if(row.linked_evidence&&(row.verified_transfer_qty==null||row.usable_qty==null))return result('review','تعذر التحقق من الرصيد والتحويل');
  if(row.q30==null||row.q90==null||row.cost_source==null)return result('review','بيانات القرار غير مكتملة');
  if(row.qty<0)return result('review','رصيد سالب: تحقق من الرصيد الفعلي');
  if(group==='غير مؤكد - مراجعة')return result('review','تصنيف الصنف يحتاج تأكيد');
  if(row.cost_source!=='stock_cost'||row.cost<=0)return result('review','تأكيد تكلفة الشراء أولاً');
  const incoming=row.linked_evidence?Math.max(0,row.verified_transfer_qty??0):Math.max(0,row.transfer_qty);
  const own=Math.max(0,row.linked_evidence?(row.usable_qty??0):row.qty);
  const stock=own+incoming;
  const q30=Math.max(0,row.q30);
  const rate=Math.min(q30/30,Math.max(0,row.rate30)/30);
  const accessory=group==='الإكسسوارات والعناية'||group==='التغذية والمكملات';
  const horizon=accessory?Math.min(days,7):days;
  const repeated=q30>=2&&row.n90>=(accessory?5:3);
  const customerNeed=row.requests>0&&stock<=0;
  if(!repeated){
    if(row.requests>0)return result('review','طلب عميل يحتاج تأكيد الكمية؛ الحركة غير كافية');
    return result('defer','حركة حديثة أو تكرار بيع غير كافيين');
  }
  const gap=Math.max(0,Math.ceil(rate*horizon-stock));
  const cap=row.linked_evidence?Math.max(0,Math.ceil(row.need+(row.expired_qty??0))):Math.max(0,Math.floor(row.buy_qty));
  const qty=Math.min(cap,Math.max(gap,customerNeed?1:0));
  if(qty<=0){
    if(row.requests>0)return result('review','يوجد طلب عميل؛ تحقق من الكمية والوحدة قبل التبليغ');
    if(row.linked_evidence&&incoming>0&&own<rate*horizon)return result('transfer','الشراء مؤجل بشرط تنفيذ التحويل الصالح المقترح');
    return result('defer','الرصيد والتحويل يغطيان المدة المختصرة');
  }
  if(row.linked_evidence&&row.evidence_day&&row.last_purchase_invoice_day&&row.last_purchase_invoice_day>=row.evidence_day)
    return result('review','فاتورة شراء بنفس يوم الرصيد أو أحدث؛ تحقق من الاستلام والرصيد لتجنب تكرار الطلب',0,qty);
  if(row.linked_evidence&&(row.outgoing_verified_qty??0)>0)
    return result('review','للصنف تحويل صادر مقترح؛ راجع التوزيع قبل الشراء',0,qty);
  return result('buy',incoming>0&&row.linked_evidence?'الكمية المتبقية بعد تنفيذ التحويل الصالح المقترح':customerNeed?'طلب عميل مع نفاد الرصيد وحركة متكررة':'تعويض احتياج قريب بحركة بيع متكررة',qty);
}

// Allocate separately per branch; requests first, then out of stock, then original server rank.
// The budget is an upper bound, not a target. Never allocate more than the candidate.
export function buildPurchasePlan(rows:InvOrder[], days:number,budget:number|null,overrides:PurchaseCategoryOverrides={}):Map<InvOrder,SmartPurchase> {
  // Conflicting source names for the same code must never generate a buy suggestion.
  // 72124 observed 2026-12-07 as cancelled in Shamy and a Sofy offer in Shokry;
  // retain the hold even in single-branch mode until the catalog identity is reconciled.
  const groupsByCode=new Map<string,Set<PurchaseGroup>>();
  for(const row of rows){const groups=groupsByCode.get(row.code)??new Set<PurchaseGroup>();groups.add(purchaseGroup(row.name));groupsByCode.set(row.code,groups);}
  const entries=rows.map((row,index)=>{
    const plan=purchaseProposal(row,days,overrides);
    if(row.code==='72124'||(groupsByCode.get(row.code)?.size??0)>1){
      return {row,index,plan:{...plan,group:'غير مؤكد - مراجعة' as PurchaseGroup,decision:'review' as PurchaseDecision,qty:0,cost:0,candidateQty:0,reason:'تعارض نوع الصنف لنفس الكود بين السجلات؛ راجع دليل الأصناف قبل الشراء'}};
    }
    return {row,index,plan};
  });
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
