import {useEffect,useMemo,useState} from 'react';
import {Loader2,Search,RefreshCw} from 'lucide-react';
import {toast} from 'sonner';
import {supabase} from '@/supabaseClient';
import {requestProductCompatibility} from '@/lib/customerServiceTasks/productSearch';
import InventoryRequestSourceReview from './InventoryRequestSourceReview';
import InventoryRequestIdentityReview from './InventoryRequestIdentityReview';
type Stock={branch:string;store:string;store_kind:string;qty:number;dated_usable:number;undated:number;nearest_expiry:string|null};
type Item={fingerprint:string;item_no:number;branch:string;request_day:string;source_item:{name?:string;qty?:number|null};code:string|null;qty:number|null;method:'manual'|'code'|'exact_name'|'excluded'|'unmatched';customer:string|null;customer_code:string|null;customer_link:string;product_name:string|null;stock:Stock[];last_invoice_day:string|null;supplier:string|null;invoices7:number|null};
type Group={fingerprint:string;branch:string;request_day:string;display_customer:string|null;customer_code:string|null;customer_link:string};
type Data={complete:true;day:string;summary:{groups:number;no_items:number;items:number;linked:number;excluded:number;unmatched:number;customers_linked:number};rows:Item[];unparsed:Group[]};
type Product={code:string;name:string;name_variants:number;score?:number;reason?:string;compatibility?:ReturnType<typeof requestProductCompatibility>};
const num=(v:number|null|undefined)=>v==null?'—':Number(v).toLocaleString('ar-EG',{maximumFractionDigits:2});
const methodLabel:Record<Item['method'],string>={manual:'ربط إداري مؤكد',code:'كود مسجل',exact_name:'اسم مطابق فريد - راجع العبوة',excluded:'ليس بند صنف',unmatched:'يحتاج ربط'};
const PAGE=25;
export default function InventoryRequestLinks({day,branch,q,fingerprint='',onChanged}:{day:string;branch:string;q:string;fingerprint?:string;onChanged:()=>void}){
 const [rev,setRev]=useState(0);
 const key=JSON.stringify([day,branch,rev]);
 const [result,setResult]=useState<{key:string;data?:Data;error?:string}>();
 const current=result?.key===key?result:undefined;
 const data=current?.data;
 const [view,setView]=useState<'all'|'unmatched'|'linked'|'excluded'|'unparsed'|'identity'>(fingerprint?'all':'unmatched');
 const [pageState,setPageState]=useState({key:'',page:1});
 const [edit,setEdit]=useState<Item|null>(null);
 const [sourceGroup,setSourceGroup]=useState<string|null>(null);
 const [query,setQuery]=useState('');
 const [picked,setPicked]=useState<Product|null>(null);
 const [quantity,setQuantity]=useState('');
 const [saving,setSaving]=useState(false);
 const [suggestions,setSuggestions]=useState<{key:string;rows?:Product[];error?:string}>();
 const [hits,setHits]=useState<{q:string;rows?:Product[];error?:string}>();
 useEffect(()=>{let active=true;void(async()=>{try{const {data,error}=await supabase.rpc('dawaa_inventory_request_links_v1',{p_expected_day:day,p_branch:branch||null});if(error)throw new Error(error.message);if(!data||data.complete!==true||data.day!==day||!Array.isArray(data.rows)||!Array.isArray(data.unparsed))throw new Error('تعذر التحقق من بيانات الطلبات');if(active)setResult({key,data:data as Data});}catch(e){if(active)setResult({key,error:e instanceof Error?e.message:String(e)});}})();return()=>{active=false;};},[key,day,branch]);
 useEffect(()=>{if(!edit||query.trim().length<2)return;let active=true;const term=query.trim();const t=setTimeout(()=>{void(async()=>{try{const {data,error}=await supabase.rpc('search_inventory_request_products_v1',{p_query:term});if(error)throw new Error(error.message);if(active)setHits({q:term,rows:Array.isArray(data)?data as Product[]:[]});}catch(e){if(active)setHits({q:term,error:e instanceof Error?e.message:String(e)});}})();},300);return()=>{active=false;clearTimeout(t);};},[query,edit]);
 useEffect(() => {
  if (!edit || edit.method !== 'unmatched') return;
  let active = true;
  const suggestionKey = edit.fingerprint + '|' + edit.item_no;
  void (async () => {
   try {
    const { data, error } = await supabase.rpc('suggest_inventory_request_products_v1', {
     p_fingerprint: edit.fingerprint,
     p_item_no: edit.item_no,
     p_source_item: edit.source_item,
    });
    if (error) throw new Error(error.message);
    if (!Array.isArray(data)) throw new Error('تعذّر التحقق من الترشيحات');
    const rows = (data as Product[])
     .map((product) => ({
      ...product,
      compatibility: requestProductCompatibility(edit.source_item.name || '', product.name),
     }))
     .filter((product) => product.compatibility !== 'conflict')
     .sort((a, b) => Number(b.compatibility === 'compatible') - Number(a.compatibility === 'compatible'));
    if (active) setSuggestions({ key: suggestionKey, rows });
   } catch (error) {
    if (active) setSuggestions({ key: suggestionKey, error: error instanceof Error ? error.message : String(error) });
   }
  })();
  return () => { active = false; };
 }, [edit]);
 function open(r:Item){setEdit(r);setQuery(r.code||r.source_item.name||'');setPicked(r.code?{code:r.code,name:r.product_name||r.code,name_variants:1}:null);setQuantity(r.qty==null?'':String(r.qty));}
 async function save(decision:'linked'|'not_item'|'reset'){
  if(!edit||saving)return;
  const qty=quantity.trim()===''?null:Number(quantity);
  if(decision==='linked'&&(!picked||(qty!==null&&(!Number.isFinite(qty)||qty<=0)))){toast.error('اختار الصنف الصحيح وأدخل كمية موجبة أو اتركها غير مؤكدة');return;}
  setSaving(true);
  try{const {data,error}=await supabase.rpc('set_inventory_request_item_link_v1',{p_fingerprint:edit.fingerprint,p_item_no:edit.item_no,p_source_item:edit.source_item,p_decision:decision,p_code:decision==='linked'?picked!.code:null,p_qty:decision==='linked'?qty:null});if(error)throw new Error(error.message);if(data?.saved!==true)throw new Error('تعذر تأكيد الحفظ');setEdit(null);setRev(v=>v+1);onChanged();toast.success('تم حفظ قرار الربط؛ ستظهر البيانات المحدثة في الطلبية والتحويلات');}catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setSaving(false);}
 }
 const term=q.trim().toLowerCase();
 const filtered=useMemo(()=>data?.rows.filter(r=>(!fingerprint||r.fingerprint===fingerprint)&&(view==='all'||(view==='linked'?r.code!==null:view==='excluded'?r.method==='excluded':r.method==='unmatched'))&&[r.source_item.name,r.product_name,r.code,r.customer,r.customer_code,r.branch].join(' ').toLowerCase().includes(term))??[],[data,view,term,fingerprint]);
 const groups=useMemo(()=>data?.unparsed.filter(r=>(!fingerprint||r.fingerprint===fingerprint)&&[r.display_customer,r.customer_code,r.branch,r.request_day].join(' ').toLowerCase().includes(term))??[],[data,term,fingerprint]);
 const prioritized=useMemo(()=>[...filtered].sort((a,b)=>{
 const priority=(r:Item)=>Number(r.customer_link==='linked_id')*4+Number(r.qty!=null&&r.qty>0)*2+Number(r.source_item.qty!=null&&r.source_item.qty>0);
 return priority(b)-priority(a)||a.request_day.localeCompare(b.request_day)||a.fingerprint.localeCompare(b.fingerprint)||a.item_no-b.item_no;
}),[filtered]);
 const total=view==='unparsed'?groups.length:view==='all'?Math.max(groups.length,prioritized.length):prioritized.length;
 const scope=JSON.stringify([key,view,term,fingerprint]);
 const page=pageState.key===scope?pageState.page:1;
 if(!current)return <div className="flex items-center gap-2 p-5"><Loader2 className="animate-spin"/> جاري تحميل ربط الطلبات</div>;
 if(current.error||!data)return <div className="p-3 text-sm">{current.error||'تعذر التحميل'} <button className="btn-secondary" onClick={()=>setRev(v=>v+1)}><RefreshCw size={14}/> إعادة المحاولة</button></div>;
 return <div className="space-y-4">
  <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3"><h3 className="font-black">ربط طلبات العملاء بالمخزون والشراء</h3><p className="text-xs opacity-75 mt-1">طلبات الواتساب المفتوحة آخر ٦٠ يومًا · رصيد {data.day}. لا يتم إنشاء طلب مكرر أو تغيير حالة العميل أو احتساب حافز. تطابق الاسم اقتراح للمراجعة، والكمية المؤكدة تسجل فقط بعد التحقق من وحدة العبوة. الفاتورة لا تثبت الاستلام.</p>
   {fingerprint&&<p className="mt-2 text-xs font-bold">المؤشرات التالية تخص نطاق الفرع كله.</p>}<div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-xs">{[['سجلات مفتوحة',data.summary.groups],['طلبات بهوية عميل مطابقة',data.summary.customers_linked],['بنود مرتبطة بصنف',data.summary.linked],['سجلات بلا بنود مستخرجة',data.summary.no_items]].map(([label,value])=><div key={label} className="rounded-lg border p-2">{label}<b className="block text-lg">{num(Number(value))}</b></div>)}</div>
   <p className="mt-2 text-xs opacity-80">لم يتم التحقق من الطلبيات المعلقة عند المورد. يمكن مراجعة الرسالة الأصلية واستخراج البنود هنا. لا تدخل في كميات الشراء قبل مراجعة الكود والكمية. تُعرض أولًا البنود ذات هوية العميل المطابقة والكمية المعلومة، ثم الأقدم داخل نفس الأولوية.</p>
  </div>
  <div className="flex flex-wrap gap-2">{([['all','كل مراحل المراجعة',data.summary.items],['unmatched','يحتاج ربط',data.summary.unmatched],['linked','صنف مرتبط',data.summary.linked],['excluded','ليس صنفًا',data.summary.excluded],['unparsed','بلا بنود مستخرجة',data.summary.no_items],['identity','مراجعة الهوية',data.summary.groups-data.summary.customers_linked]] as const).filter(([v])=>v!=='all'||!!fingerprint).map(([v,label,n])=><button key={v} type="button" aria-pressed={view===v} className={'rounded-lg border px-3 py-2 text-xs font-bold '+(view===v?'bg-[var(--dawaa-theme-primary)] text-white':'border-[var(--dawaa-theme-border)]')} onClick={()=>{setView(v);setEdit(null);setSourceGroup(null);}}>{label}{!fingerprint&&<> · {num(n)}</>}</button>)}</div>
  {(view==='identity'||view==='all')&&<InventoryRequestIdentityReview branch={branch} q={q} fingerprint={fingerprint} onSaved={()=>{setRev(v=>v+1);onChanged();}}/>}
  {(view==='unparsed'||view==='all')&&groups.slice((page-1)*PAGE,page*PAGE).map(g=><div key={g.fingerprint} className="rounded-lg border p-3 text-sm"><b>{g.display_customer||'عميل غير مؤكد'} · {g.customer_code||'بلا كود'}</b><p className="text-xs">{g.branch} · {g.request_day} · {g.customer_link==='linked_id'?'هوية عميل مطابقة':'هوية العميل تحتاج مراجعة'} · راجع الرسالة الأصلية لاستخراج الصنف.</p><button type="button" className="btn-secondary mt-2 text-xs" onClick={()=>setSourceGroup(sourceGroup===g.fingerprint?null:g.fingerprint)}>فتح الرسالة الأصلية واستخراج البنود</button>{sourceGroup===g.fingerprint&&<InventoryRequestSourceReview key={g.fingerprint} fingerprint={g.fingerprint} onClose={()=>setSourceGroup(null)} onSaved={()=>{setSourceGroup(null);setRev(v=>v+1);onChanged();}}/>}</div>)}
  {view!=='identity'&&view!=='unparsed'&&prioritized.slice((page-1)*PAGE,page*PAGE).map(r=><article key={r.fingerprint+'|'+r.item_no} className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-2">
   <div className="flex flex-wrap justify-between gap-2"><div><b>{r.source_item.name||'اسم غير واضح'}</b><p className="text-xs opacity-75">{r.branch} · {r.request_day} · {r.customer||'عميل غير مؤكد'} · {r.customer_code||'بلا كود'} · {r.customer_link==='linked_id'?'هوية عميل مطابقة':'هوية تحتاج مراجعة'}</p><p className="text-xs">{methodLabel[r.method]} {r.code?' · '+r.code+' · '+(r.product_name||''):''}</p><p className="text-xs">كمية النص: {num(r.source_item.qty)} · كمية مؤكدة: {num(r.qty)}</p><p className="text-xs font-bold">{r.customer_link!=='linked_id'?'الخطوة التالية: مراجعة هوية العميل':!r.code?'الخطوة التالية: تأكيد كود الصنف والعبوة':r.qty==null||r.qty<=0?'الخطوة التالية: تأكيد الكمية ووحدة العبوة':'الخطوة التالية: مراجعة التوفر ودليل التنفيذ'}</p></div><button className="btn-secondary text-xs" disabled={saving} onClick={()=>open(r)}>{r.code?'مراجعة الربط':'ربط الصنف / مراجعة النص'}</button></div>
   {r.code&&<><div className="grid gap-2 sm:grid-cols-2">{['فرع شكري','فرع الشامي'].map(b=><div key={b} className="rounded-lg border p-2 text-xs"><b>{b}</b>{r.stock.filter(s=>s.branch===b).length===0?<p>لا يوجد سجل رصيد للصنف في الملف</p>:r.stock.filter(s=>s.branch===b).map(s=><div key={s.store} className="mt-1">{s.store} · مسجل {num(s.qty)}{s.store_kind==='expiry'?' (مستبعد من التوفر)': ' · صلاحية بعد الشهر الحالي '+num(s.dated_usable)+' · بلا تاريخ '+num(s.undated)}{s.nearest_expiry?' · '+s.nearest_expiry.slice(0,7):''}</div>)}</div>)}</div><p className="text-xs">آخر فاتورة شراء بالفرع: {r.last_invoice_day||'لا يوجد دليل مسجل'} · {r.supplier||'—'} · فواتير الأسبوع {num(r.invoices7)}. لا يعتبر توفرًا أو استلامًا مؤكدًا.</p></>}
   {edit?.fingerprint===r.fingerprint&&edit.item_no===r.item_no&&<div className="rounded-lg border p-3 space-y-2">{r.method==='unmatched'&&suggestions?.key===r.fingerprint+'|'+r.item_no&&<div className="space-y-1"><b className="text-xs">ترشيحات من الكتالوج · راجع الاسم والتركيز والعبوة</b>{suggestions.error?<p className="text-xs">تعذر تحميل الترشيحات؛ استخدم البحث.</p>:suggestions.rows?.length?suggestions.rows.map(p=><button key={p.code} type="button" className="block w-full rounded-lg border p-2 text-right text-xs" onClick={()=>{setPicked(p);setQuery(p.code);}}>{p.code} · {p.name} · {(p.compatibility==='incomplete'||p.name_variants>1)?'مواصفات ناقصة أو إصدار يحتاج تأكيد':'ترشيح حسب الوصف'}</button>):<p className="text-xs">لا يوجد ترشيح مناسب؛ ابحث بالاسم أو الكود.</p>}</div>}<label className="text-xs font-bold">ابحث بالكود أو الاسم الكامل والتركيز</label><div className="flex gap-2 items-center"><Search size={16}/><input className="input-field" value={query} onChange={e=>{setQuery(e.target.value);setPicked(null);}} placeholder="الكود أو اسم الصنف"/></div>
    {query.trim().length>=2&&hits?.q===query.trim()?(hits.error?<p className="text-xs">{hits.error}</p>:<div className="max-h-48 overflow-y-auto space-y-1">{hits.rows?.map(p=><button key={p.code} type="button" onClick={()=>setPicked(p)} aria-pressed={picked?.code===p.code} className={'block w-full rounded-lg border p-2 text-right text-xs '+(picked?.code===p.code?'border-[var(--dawaa-theme-primary)]':'')}>{p.code} · {p.name}{p.name_variants>1?' · أسماء متعددة؛ تحقق من العبوة':''}</button>)}{hits.rows?.length===0&&<p className="text-xs">لا توجد نتائج؛ ابحث بتهجئة مختلفة.</p>}</div>):query.trim().length>=2?<p className="text-xs">جاري البحث…</p>:null}
    {picked&&<p className="text-xs font-bold">المختار: {picked.name} · {picked.code}</p>}
    <label className="text-xs">الكمية المؤكدة (اختياري)<input className="input-field" type="number" min="0.01" step="any" value={quantity} onChange={e=>setQuantity(e.target.value)} placeholder="اتركها فارغة إذا غير مؤكدة"/></label>
    <div className="flex flex-wrap gap-2"><button className="btn-primary text-xs" disabled={!picked||saving} onClick={()=>void save('linked')}>حفظ الربط</button><button className="btn-secondary text-xs" disabled={saving} onClick={()=>void save('not_item')}>ليس طلب صنف</button><button className="btn-secondary text-xs" disabled={saving} onClick={()=>void save('reset')}>إلغاء الربط اليدوي</button><button className="btn-secondary text-xs" disabled={saving} onClick={()=>setEdit(null)}>إغلاق</button></div>
   </div>}
  </article>)}
  {view!=='identity'&&total===0&&<p className="p-4 text-xs">{fingerprint?'لا توجد بنود في هذا العرض للطلب المحدد؛ راجع الهوية أو حالة الطلب أو جرّب تبويب المتابعة.':'لا توجد نتائج.'}</p>}
  {view!=='identity'&&<div className="flex justify-between items-center"><button className="btn-secondary text-xs" disabled={page<=1} onClick={()=>setPageState({key:scope,page:page-1})}>السابق</button><span className="text-xs">صفحة {num(page)} من {num(Math.max(1,Math.ceil(total/PAGE)))}</span><button className="btn-secondary text-xs" disabled={page*PAGE>=total} onClick={()=>setPageState({key:scope,page:page+1})}>التالي</button></div>}
 </div>;
}
