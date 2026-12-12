import {useEffect,useMemo,useState} from 'react';
import {Loader2,RefreshCw} from 'lucide-react';
import {toast} from 'sonner';
import {supabase} from '@/supabaseClient';
import InventoryRequestGroupActions from './InventoryRequestGroupActions';
type Sale={line_id:string;invoice_id:string;invoice_number:string|null;invoice_at:string;quantity:number;line_total:number};
type Event={id:string;action:Action;created_at:string;note:string;current_evidence:boolean;voided_at:string|null;void_reason:string|null;sale_evidence:Sale|null};
type Action='notified'|'unreachable'|'declined'|'sale_confirmed';
type Row={fingerprint:string;item_no:number;branch:string;request_day:string;source_item:{name?:string;qty?:number|null};code:string;qty:number|null;method:string;customer_code:string|null;display_customer:string|null;customer_verified:boolean;product_name:string|null;dated_stock:number;stock:Array<{store:string;store_kind:string;qty:number;expiry:string|null}>;supplier_orders:Array<{supplier_name:string;reference:string;sent_day:string;expected_day:string|null;unit:string;ordered_qty:number;received_qty:number;cancelled_at:string|null}>;candidates:Sale[];events:Event[]};
type Data={complete:true;day:string|null;latest_sales_detail_day:string|null;linked_items:number;manual_qty_items:number;sale_candidate_items:number;rows:Row[]};
const LABEL:Record<Action,string>={notified:'تم إبلاغ العميل',unreachable:'تعذر التواصل',declined:'العميل لم يعد بحاجة للصنف',sale_confirmed:'تمت مطابقة البيع إداريًا'};
const num=(x:number|null|undefined)=>x==null?'غير مؤكدة':Number(x).toLocaleString('ar-EG',{maximumFractionDigits:3});
const dt=(x:string)=>new Date(x).toLocaleString('ar-EG',{timeZone:'Africa/Cairo'});
const PAGE=25;
export default function InventoryRequestFulfillment({branch,q,fingerprint='',onChanged}:{branch:string;q:string;fingerprint?:string;onChanged:()=>void}){
 const [rev,setRev]=useState(0);
 const [state,setState]=useState<{key:string;data?:Data;error?:string}>();
 const [view,setView]=useState<'all'|'review'|'confirmed'>('all');
 const [pageState,setPageState]=useState({key:'',page:1});
 const [draft,setDraft]=useState<{row:Row;action:Action;sale?:Sale;note:string;checked:boolean}|null>(null);
 const [reversal,setReversal]=useState<{event:Event;reason:string}|null>(null);
 const [busy,setBusy]=useState(false);
 const key=JSON.stringify([branch,rev]),current=state?.key===key?state:undefined,data=current?.data;
 useEffect(()=>{let active=true;void(async()=>{try{const {data,error}=await supabase.rpc('list_inventory_request_fulfillment_v1',{p_branch:branch||null});if(error)throw new Error(error.message);if(!data||data.complete!==true||!Array.isArray(data.rows))throw new Error('تعذر التحقق من سجل المتابعة');if(active)setState({key,data:data as Data});}catch(e){if(active)setState({key,error:e instanceof Error?e.message:String(e)});}})();return()=>{active=false;};},[key,branch]);
 function refresh(){setRev(v=>v+1);onChanged();}
 async function save(){
  if(!draft||busy||!draft.checked||!draft.note.trim()||draft.row.qty==null)return;
  setBusy(true);try{const {data,error}=await supabase.rpc('record_inventory_request_fulfillment_v1',{p_fingerprint:draft.row.fingerprint,p_item_no:draft.row.item_no,p_source_item:draft.row.source_item,p_code:draft.row.code,p_qty:draft.row.qty,p_action:draft.action,p_note:draft.note.trim(),p_sale_line:draft.sale?.line_id??null});if(error)throw new Error(error.message);if(data?.saved!==true)throw new Error('تعذر تأكيد الحفظ');setDraft(null);refresh();toast.success('تم حفظ دليل المتابعة دون تغيير حالة الطلب الأصلي أو الحوافز');}catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 async function undo(){
  if(!reversal||busy||!reversal.reason.trim())return;
  setBusy(true);try{const {data,error}=await supabase.rpc('void_inventory_request_fulfillment_v1',{p_event:reversal.event.id,p_reason:reversal.reason.trim()});if(error)throw new Error(error.message);if(data?.saved!==true)throw new Error('تعذر تأكيد التراجع');setReversal(null);refresh();toast.success('تم تسجيل التراجع مع الاحتفاظ بالسجل');}catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 const rows=useMemo(()=>data?.rows.filter(r=>{
  const confirmed=r.events.some(e=>e.action==='sale_confirmed'&&!e.voided_at&&e.current_evidence);
  return (!fingerprint||r.fingerprint===fingerprint)&&(view==='all'||(view==='confirmed'?confirmed:!confirmed))&&[r.product_name,r.code,r.display_customer,r.customer_code,r.branch,r.source_item.name].join(' ').toLowerCase().includes(q.trim().toLowerCase());
 })??[],[data,q,view,fingerprint]);
 const scope=JSON.stringify([key,view,q,fingerprint]),page=pageState.key===scope?pageState.page:1;
 if(!current)return <p className="flex gap-2 p-4 text-sm"><Loader2 className="animate-spin" size={16}/> جاري تحميل أدلة التوفير والبيع</p>;
 if(current.error||!data)return <p className="p-3 text-sm">{current.error||'تعذر التحميل'} <button type="button" className="btn-secondary" onClick={()=>setRev(v=>v+1)}><RefreshCw size={14}/> إعادة المحاولة</button></p>;
 return <div className="space-y-4">
  <InventoryRequestGroupActions key={rev} branch={branch} q={q} fingerprint={fingerprint} onChanged={refresh}/>
  <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-2"><h3 className="font-black">متابعة توفير طلب العميل والبيع</h3><p className="text-xs opacity-80">طلبات الواتساب المرتبطة بصنف · الرصيد بتاريخ {data.day||'غير متاح'} · أحدث يوم بتفاصيل المبيعات {data.latest_sales_detail_day||'غير متاح'}. الرصيد والفواتير أدلة للمراجعة؛ لا تعني حجزًا أو تسليمًا. تأكيد التواصل أو البيع يسجل دليلاً إداريًا فقط ولا يغلق الطلب الأصلي أو يغير حافزًا أو يرسل رسالة.</p>{fingerprint&&<p className="text-xs font-bold">المؤشرات التالية تخص نطاق الفرع كله.</p>}<div className="grid grid-cols-3 gap-2 text-xs"><div>بنود مرتبطة<b className="block text-lg">{num(data.linked_items)}</b></div><div>صنف وكمية مؤكدة<b className="block text-lg">{num(data.manual_qty_items)}</b></div><div>بنود لها فاتورة مرشحة<b className="block text-lg">{num(data.sale_candidate_items)}</b></div></div></div>
  <div className="flex flex-wrap gap-2">{([['all','الكل'],['review','تحتاج متابعة'],['confirmed','بيع مطابق معتمد']] as const).map(([v,label])=><button type="button" key={v} className="btn-secondary text-xs" aria-pressed={view===v} onClick={()=>{setView(v);setDraft(null);setReversal(null);}}>{label}</button>)}</div>
  {rows.length===0&&<p className="p-4 text-xs">لا توجد بنود في هذا النطاق. أكمل الربط من تبويب «ربط طلبات العملاء بالشراء».</p>}
  {rows.slice((page-1)*PAGE,page*PAGE).map(r=>{
   const activeSale=r.events.find(e=>e.action==='sale_confirmed'&&!e.voided_at);
   const ready=r.method==='manual'&&r.qty!=null&&r.qty>0&&r.customer_verified;
   const isDraft=draft?.row.fingerprint===r.fingerprint&&draft.row.item_no===r.item_no;
   return <article className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-2" key={r.fingerprint+'|'+r.item_no}>
    <b>{r.product_name||r.code} · {r.code}</b><p className="text-xs">{r.branch} · {r.request_day} · {r.display_customer||'عميل غير مؤكد'} · {r.customer_code||'بلا كود'} · {r.customer_verified?'هوية مطابقة للفرع والكود':'هوية تحتاج مراجعة'}</p>
    <div className="grid grid-cols-2 gap-2 text-xs"><div>الكمية المؤكدة<b className="block">{num(r.qty)}</b></div><div>رصيد بتاريخ صلاحية صالح (الفرع ومخزنه)<b className="block">{num(r.dated_stock)}</b></div></div>
    {r.stock.map(s=><div key={s.store} className="text-xs">{s.store} · {num(s.qty)} · أقرب صلاحية {s.expiry?.slice(0,7)||'—'}</div>)}
    {r.supplier_orders.length>0&&<details><summary className="cursor-pointer text-xs font-bold">طلبيات المورد والاستلام المسجل</summary>{r.supplier_orders.map((s,i)=><p key={i} className="text-xs mt-1">{s.supplier_name} · {s.reference} · طلب {num(s.ordered_qty)} {s.unit} · استلام مؤكد {num(s.received_qty)} · {s.cancelled_at?'ملغى المتبقي':'وصول متوقع '+(s.expected_day||'—')}</p>)}</details>}
    {!ready&&<p className="text-xs font-bold">قبل تسجيل قرار: أكد الصنف والكمية من شاشة الربط، وتأكد من هوية العميل.</p>}
    {activeSale&&<p className="text-xs font-bold">{activeSale.current_evidence?'بيع مطابق معتمد للمراجعة النهائية':'دليل البيع السابق لم يعد مطابقًا للبيانات الحالية؛ راجع الاعتماد وتراجع عنه عند الحاجة'}</p>}
    {ready&&!activeSale&&<div className="flex flex-wrap gap-2">{(['notified','unreachable','declined'] as const).map(action=><button type="button" className="btn-secondary text-xs" key={action} disabled={busy} onClick={()=>{setReversal(null);setDraft({row:r,action,note:'',checked:false});}}>{LABEL[action]}</button>)}</div>}
    <details open={r.candidates.length>0}><summary className="cursor-pointer text-xs font-bold">فواتير مرشحة بعد الطلب ({r.candidates.length})</summary>{r.candidates.length===0&&<p className="text-xs">لا يوجد بيع مطابق في البيانات المرفوعة حاليًا؛ لا يعني عدم البيع، فقد يتأخر رفع الملف.</p>}{r.candidates.map(s=><div key={s.line_id} className="border-t py-2 flex flex-wrap justify-between gap-2 text-xs"><span>فاتورة {s.invoice_number||s.invoice_id} · {dt(s.invoice_at)} · كمية {num(s.quantity)} · قيمة البند {num(s.line_total)} ج</span><button type="button" className="btn-secondary text-xs" disabled={busy||!ready||!!activeSale||r.qty==null||s.quantity<r.qty} onClick={()=>{setReversal(null);setDraft({row:r,action:'sale_confirmed',sale:s,note:'',checked:false});}}>تأكيد المطابقة</button></div>)}</details>
    {isDraft&&draft&&<div className="rounded-lg border p-2 space-y-2 text-xs"><b>{LABEL[draft.action]}{draft.sale?' · فاتورة '+(draft.sale.invoice_number||draft.sale.invoice_id):''}</b><label className="block">مرجع وملاحظة التحقق<input className="input-field" value={draft.note} onChange={e=>setDraft(v=>v?{...v,note:e.target.value}:null)}/></label><label className="flex gap-2"><input type="checkbox" checked={draft.checked} onChange={e=>setDraft(v=>v?{...v,checked:e.target.checked}:null)}/>{draft.action==='sale_confirmed'?'تحققت من هوية العميل والصنف ووحدة الكمية وأن البيع يخص هذا الطلب وليس مرتجعًا أو طلبًا آخر':'تم هذا التواصل فعليًا وراجعت هوية العميل والصنف'}</label><button className="btn-primary text-xs" type="button" disabled={busy||!draft.checked||!draft.note.trim()} onClick={()=>void save()}>حفظ الدليل</button><button className="btn-secondary text-xs ms-2" type="button" disabled={busy} onClick={()=>setDraft(null)}>إغلاق</button></div>}
    {r.events.length>0&&<details><summary className="cursor-pointer text-xs font-bold">سجل القرارات ({r.events.length})</summary>{r.events.map(e=><div key={e.id} className="border-t py-2 text-xs"><b>{LABEL[e.action]}</b> · {dt(e.created_at)} · {e.voided_at?'تم التراجع':e.current_evidence?'دليل حالي':'يحتاج مراجعة'}<p>{e.note}{e.void_reason?' · سبب التراجع: '+e.void_reason:''}</p>{e.sale_evidence&&<p>فاتورة {e.sale_evidence.invoice_number||e.sale_evidence.invoice_id} · كمية {num(e.sale_evidence.quantity)}</p>}{!e.voided_at&&<button type="button" className="btn-secondary text-xs" disabled={busy} onClick={()=>{setDraft(null);setReversal({event:e,reason:''});}}>تراجع عن الاعتماد</button>}{reversal?.event.id===e.id&&<div className="mt-2"><input className="input-field" placeholder="سبب التراجع" value={reversal.reason} onChange={e=>setReversal(v=>v?{...v,reason:e.target.value}:null)}/><button type="button" className="btn-primary text-xs" disabled={busy||!reversal.reason.trim()} onClick={()=>void undo()}>تأكيد التراجع</button><button type="button" className="btn-secondary text-xs ms-2" disabled={busy} onClick={()=>setReversal(null)}>إغلاق</button></div>}</div>)}</details>}
   </article>;
  })}
  <div className="flex justify-between items-center"><button className="btn-secondary text-xs" disabled={page<=1} onClick={()=>setPageState({key:scope,page:page-1})}>السابق</button><span className="text-xs">صفحة {num(page)} من {num(Math.max(1,Math.ceil(rows.length/PAGE)))}</span><button className="btn-secondary text-xs" disabled={page*PAGE>=rows.length} onClick={()=>setPageState({key:scope,page:page+1})}>التالي</button></div>
 </div>;
}
