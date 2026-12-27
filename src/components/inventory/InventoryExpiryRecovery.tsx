import {useEffect,useState} from 'react';
import {Loader2,RefreshCw,Download} from 'lucide-react';
import {toast} from 'sonner';
import {supabase} from '@/supabaseClient';
import {download,exportSheets,type Col} from '@/lib/inventory/stock';
type Evidence={source_kind?:'formal';formal_return_id?:string;return_number?:string|null;items?:unknown;return_reason?:string|null;store:string;serial:string;line_no:number;branch:string;invoice_day:string;supplier:string; supplier_invoice_no:string|null;code:string;name:string;expiry:string|null;return_qty:number|null;buy_price:number|null;estimated_value:number|null};
type Kind='cash'|'credit'|'loss';
type Event={id:string;kind:Kind;amount:number;event_day:string;document_reference:string;note:string;voided_at:string|null;void_reason:string|null};
type Review={id:string;branch:string;supplier:string;invoice_day:string;source_evidence:Evidence;decision:'expiry'|'other';confirmed_cost:number|null;return_reference:string|null;note:string;current_evidence:boolean;cash:number;credit:number;loss:number;remaining:number|null;events:Event[]};
type Data={complete:true;month:string;candidates:Evidence[];formal_candidates?:Evidence[];reviews:Review[];formal_returns_count:number;summary:{confirmed_cost:number;cash:number;credit:number;loss:number;remaining:number;changed_sources:number}};
type Draft={kind:'expiry'|'other';row:Evidence;amount:string;reference:string;note:string;checked:boolean}|{kind:Kind;row:Review;amount:string;reference:string;note:string;day:string;checked:boolean}|{kind:'void_review'|'void_event';id:string;note:string;checked:boolean};
const labels={expiry:'تأكيد مرتجع إكسبير',other:'مرتجع لسبب آخر',cash:'استرداد نقدي',credit:'خصم من حساب المورد',loss:'خسارة مؤكدة بمستند',void_review:'إلغاء التصنيف',void_event:'التراجع عن الحركة'};
const num=(x:number|null|undefined)=>x==null?'—':Number(x).toLocaleString('ar-EG',{maximumFractionDigits:2});
const money=(x:number|null|undefined)=>x==null?'غير متاحة':num(x)+' ج';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());
const identity=(e:Evidence)=>e.formal_return_id||e.store+'|'+e.serial+'|'+e.line_no;
const matches=(e:Evidence,q:string)=>[e.branch,e.store,e.supplier,e.code,e.name,e.serial,e.supplier_invoice_no].join(' ').toLowerCase().includes(q.trim().toLowerCase());
const PAGE=20;
export default function InventoryExpiryRecovery({branch,initialMonth,q,delegated=false}:{branch:string;initialMonth:string;q:string;delegated?:boolean}){
 const [month,setMonth]=useState(initialMonth.slice(0,7)),[rev,setRev]=useState(0);
 const [state,setState]=useState<{key:string;data?:Data;error?:string}>();
 const [view,setView]=useState<'unreviewed'|'pending'|'all'>('unreviewed');
 const [draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(false);
 const [pageState,setPageState]=useState({key:'',page:1});
 const key=JSON.stringify([branch,month,rev]),current=state?.key===key?state:undefined,data=current?.data;
 useEffect(()=>{let active=true;void(async()=>{try{const {data,error}=await supabase.rpc('list_inventory_expiry_recovery_v1',{p_branch:branch||null,p_month:month+'-01'});if(error)throw new Error(error.message);if(data?.complete!==true||!Array.isArray(data.candidates)||!Array.isArray(data.reviews))throw new Error('تعذر التحقق من سجل الاسترداد');if(active)setState({key,data:data as Data});}catch(e){if(active)setState({key,error:e instanceof Error?e.message:String(e)});}})();return()=>{active=false;};},[key,branch,month]);
 const supplierTotals=Array.from((data?.reviews??[]).filter(r=>r.decision==='expiry'&&r.current_evidence).reduce((acc,r)=>{const key=JSON.stringify([r.branch,r.supplier]);const s=acc.get(key)??{branch:r.branch,supplier:r.supplier,cost:0,cash:0,credit:0,loss:0,remaining:0};s.cost+=r.confirmed_cost??0;s.cash+=r.cash;s.credit+=r.credit;s.loss+=r.loss;s.remaining+=r.remaining??0;acc.set(key,s);return acc;},new Map<string,{branch:string;supplier:string;cost:number;cash:number;credit:number;loss:number;remaining:number}>()).values()).sort((a,b)=>b.remaining-a.remaining);
 const candidates=[...(data?.formal_candidates??[]),...(data?.candidates??[])].filter(e=>matches(e,q));
 const reviews=data?.reviews.filter(r=>matches(r.source_evidence,q))??[];
 const visibleReviews=reviews.filter(r=>view==='all'||(r.decision==='expiry'&&((r.remaining??0)>0||!r.current_evidence)));
 const total=view==='unreviewed'?candidates.length:visibleReviews.length;
 const scope=JSON.stringify([key,view,q]),page=pageState.key===scope?pageState.page:1;
 const valid=draft&&draft.checked&&draft.note.trim()&&(
   draft.kind==='void_review'||draft.kind==='void_event'||draft.kind==='other'||
   ('amount' in draft&&draft.reference.trim()&&Number.isFinite(Number(draft.amount))&&Number(draft.amount)>0)
 );
 async function save(){
  if(!draft||!valid||busy)return;
  setBusy(true);
  try{
   let res;
   if(draft.kind==='void_review'||draft.kind==='void_event')res=await supabase.rpc(draft.kind==='void_review'?'void_inventory_expiry_review_v1':'void_inventory_expiry_recovery_v1',draft.kind==='void_review'?{p_review:draft.id,p_reason:draft.note}:{p_event:draft.id,p_reason:draft.note});
   else if(draft.kind==='expiry'&&draft.row.formal_return_id)res=await supabase.rpc('review_inventory_expiry_formal_v1',{p_return:draft.row.formal_return_id,p_evidence:draft.row,p_cost:Number(draft.amount),p_reference:draft.reference,p_note:draft.note});
   else if(draft.kind==='expiry'||draft.kind==='other')res=await supabase.rpc('review_inventory_expiry_return_v1',{p_store:draft.row.store,p_serial:draft.row.serial,p_line:draft.row.line_no,p_evidence:draft.row,p_decision:draft.kind,p_cost:draft.kind==='expiry'?Number(draft.amount):null,p_reference:draft.kind==='expiry'?draft.reference:null,p_note:draft.note});
   else if('day' in draft)res=await supabase.rpc('record_inventory_expiry_recovery_v1',{p_review:draft.row.id,p_kind:draft.kind,p_amount:Number(draft.amount),p_day:draft.day,p_reference:draft.reference,p_note:draft.note});
   else throw new Error('قرار غير صالح');
   if(res.error)throw new Error(res.error.message);
   if(res.data?.saved!==true)throw new Error('تعذر تأكيد الحفظ');
   setDraft(null);setRev(v=>v+1);toast.success('تم حفظ القرار في سجل متابعة الإكسبير؛ دون قيد مالي آلي');
  }catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 async function exportData(){
  if(!data||busy)return;
  setBusy(true);
  try{
   const rc:Col<Review>[]=[
    {header:'الفرع',width:18,value:r=>r.branch},{header:'المورد',width:30,value:r=>r.supplier},{header:'الصنف',width:40,value:r=>r.source_evidence.name},{header:'الكود',width:16,value:r=>r.source_evidence.code},{header:'المخزن',width:25,value:r=>r.source_evidence.store},{header:'الفاتورة',width:22,value:r=>r.source_evidence.serial},{header:'رقم السطر',width:15,value:r=>r.source_evidence.line_no},{header:'تاريخ الفاتورة',width:20,value:r=>r.invoice_day},{header:'كمية المرتجع',width:18,value:r=>r.source_evidence.return_qty},{header:'السبب',width:22,value:r=>r.decision==='expiry'?'إكسبير':'سبب آخر'},{header:'تكلفة مؤكدة',width:20,value:r=>r.confirmed_cost},{header:'استرداد نقدي',width:18,value:r=>r.cash},{header:'خصم مورد',width:18,value:r=>r.credit},{header:'خسارة مؤكدة',width:18,value:r=>r.loss},{header:'متبقي',width:18,value:r=>r.remaining},{header:'سلامة الدليل',width:22,value:r=>r.current_evidence?'مطابق':'تغير المصدر - مستبعد من الإجمالي'},{header:'مرجع الإرجاع',width:25,value:r=>r.return_reference},{header:'ملاحظة',width:40,value:r=>r.note}
   ];
   const ec:Col<Evidence>[]=[{header:'الفرع',width:18,value:e=>e.branch},{header:'المكان',width:24,value:e=>e.store},{header:'المورد',width:30,value:e=>e.supplier},{header:'الصنف',width:40,value:e=>e.name},{header:'الكود',width:18,value:e=>e.code},{header:'الفاتورة',width:20,value:e=>e.serial},{header:'السطر',width:12,value:e=>e.line_no},{header:'تاريخ الفاتورة',width:18,value:e=>e.invoice_day},{header:'الصلاحية',width:18,value:e=>e.expiry},{header:'الكمية',width:18,value:e=>e.return_qty},{header:'قيمة تقديرية غير مؤكدة',width:25,value:e=>e.estimated_value}];
   const events=reviews.flatMap(r=>r.events.map(e=>({...e,branch:r.branch,supplier:r.supplier,code:r.source_evidence.code,serial:r.source_evidence.serial})));
   type ER=typeof events[number];
   const evc:Col<ER>[]=[{header:'الفرع',width:18,value:e=>e.branch},{header:'المورد',width:28,value:e=>e.supplier},{header:'الكود',width:16,value:e=>e.code},{header:'الفاتورة',width:18,value:e=>e.serial},{header:'نوع الحركة',width:24,value:e=>labels[e.kind]},{header:'المبلغ',width:16,value:e=>e.amount},{header:'التاريخ',width:18,value:e=>e.event_day},{header:'مرجع المستند',width:30,value:e=>e.document_reference},{header:'الملاحظة',width:35,value:e=>e.note},{header:'الحالة',width:20,value:e=>e.voided_at?'ملغاة':'فعالة'},{header:'سبب الإلغاء',width:35,value:e=>e.void_reason}];
   download(await exportSheets([{name:'مرتجعات تحتاج مراجعة',rows:candidates,cols:ec as Col<never>[]},{name:'المتابعة المالية',rows:reviews,cols:rc as Col<never>[]},{name:'مستندات الاسترداد',rows:events,cols:evc as Col<never>[]}],'متابعة إكسبير فواتير الشراء · '+month+' · تشمل متبقي الشهور السابقة · يشمل سطور الفواتير والمستندات الرسمية المعتمدة؛ سجل إداري وليس حساب المورد الرسمي.'),'استرداد-الإكسبير-'+month+'.xlsx');toast.success('تم تصدير سجل المتابعة');
  }catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 return <section className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-3">
  <h3 className="font-black">استرداد قيمة الإكسبير من الموردين</h3>
  <p className="text-xs opacity-80">سجل موحد لمراجعة سطور مرتجعات الفواتير ومستندات الإكسبير الرسمية التي تم إرجاعها فعليًا، ولا ينشئ قيودًا مالية أو يعدل المخزون. راجع أصل إذن الإرجاع والتكلفة والوحدة والمستند المالي. لا تعتبر خروج الصنف استردادًا. يشمل شهر الفاتورة المحدد والمتبقي المفتوح من الشهور السابقة، ولا يمثل كشف تدفقات شهرية.</p>
  <div className="flex flex-wrap items-center gap-2 text-xs"><label>شهر الفاتورة <input type="month" className="input-field !w-auto" max={today().slice(0,7)} value={month} onChange={e=>{if(e.target.value){setMonth(e.target.value);setDraft(null);}}}/></label><button className="btn-secondary" disabled={!data||busy} onClick={()=>void exportData()}><Download size={15}/> إكسيل المتابعة</button></div>
  {!current?<div className="flex gap-2 text-xs"><Loader2 className="animate-spin" size={15}/> جاري تحميل بيانات المرتجعات</div>:current.error?<p className="text-xs">{current.error} <button className="btn-secondary" onClick={()=>setRev(v=>v+1)}><RefreshCw size={14}/> إعادة المحاولة</button></p>:null}
  {data&&<>
   <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
    {([['مرتجع إكسبير بتكلفة مؤكدة',data.summary.confirmed_cost],['استرداد نقدي',data.summary.cash],['خصم حساب المورد',data.summary.credit],['متبقي للمراجعة والاسترداد',data.summary.remaining],['خسارة مؤكدة',data.summary.loss],['تقدير سطور الفواتير غير المصنفة فقط',data.candidates.reduce((s,e)=>s+(e.estimated_value??0),0)]] as const).map(([l,v])=><div className="border rounded-lg p-2" key={l}>{l}<b className="block text-lg">{money(v)}</b></div>)}
   </div>
   <p className="text-xs">مصادر تغيرت ومستبعدة من الإجماليات: {num(data.summary.changed_sources)} · مستندات إكسبير رسمية مسجلة: {num(data.formal_returns_count)}. لا تدخل الإجماليات إلا بعد اعتماد التكلفة، مع مراجعة التكرار بين المصدرين.</p>
   {supplierTotals.length>0&&<details><summary className="cursor-pointer text-xs font-bold">ملخص الموردين حسب الفرع ({supplierTotals.length})</summary>{supplierTotals.map(s=><div key={s.branch+'|'+s.supplier} className="border-t py-2 text-xs"><b>{s.branch} · {s.supplier}</b><p>تكلفة {money(s.cost)} · نقدي {money(s.cash)} · خصم {money(s.credit)} · خسارة {money(s.loss)} · متبقي {money(s.remaining)}</p></div>)}</details>}
   <div className="flex flex-wrap gap-2">{([['unreviewed','يحتاج تصنيف',candidates.length],['pending','متبقي / مصدر تغير',reviews.filter(r=>r.decision==='expiry'&&((r.remaining??0)>0||!r.current_evidence)).length],['all','كل المصنف',reviews.length]] as const).map(([v,l,c])=><button key={v} aria-pressed={view===v} className="btn-secondary text-xs" onClick={()=>{setView(v);setDraft(null);}}>{l} · {num(c)}</button>)}</div>
   {view==='unreviewed'?candidates.slice((page-1)*PAGE,page*PAGE).map(e=><article key={identity(e)} className="rounded-lg border p-2 text-xs space-y-2"><b className="text-sm">{e.name}{e.formal_return_id?' · مستند رسمي':' · '+e.code}</b>{e.formal_return_id&&<details><summary>تفاصيل بنود المستند الرسمي</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(e.items??[],null,2)}</pre></details>}<div>{e.branch} · {e.store} · {e.supplier}</div><div>فاتورة {e.serial} / بند {e.line_no} · {e.invoice_day} · صلاحية {e.expiry||'—'}</div><div>كمية مرتجعة {num(e.return_qty)} · قيمة تقديرية {money(e.estimated_value)}</div><div className="flex flex-wrap gap-2"><button className="btn-secondary" disabled={busy||!e.estimated_value} onClick={()=>setDraft({kind:'expiry',row:e,amount:'',reference:'',note:'',checked:false})}>تأكيد إكسبير</button>{!e.formal_return_id&&<button className="btn-secondary" disabled={busy} onClick={()=>setDraft({kind:'other',row:e,amount:'',reference:'',note:'',checked:false})}>سبب آخر</button>}</div></article>):visibleReviews.slice((page-1)*PAGE,page*PAGE).map(r=><article key={r.id} className="rounded-lg border p-2 text-xs space-y-2"><b className="text-sm">{r.source_evidence.name} · {r.source_evidence.formal_return_id?'مستند رسمي':r.source_evidence.code}</b>{r.source_evidence.formal_return_id&&<details><summary>بنود المستند</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(r.source_evidence.items??[],null,2)}</pre></details>}<p>{r.branch} · {r.supplier} · فاتورة {r.source_evidence.serial} · {r.invoice_day}</p><p>{r.decision==='expiry'?'إكسبير مؤكد إداريًا':'مرتجع لسبب آخر'} · {r.return_reference||'—'} · {r.note}</p>{!r.current_evidence&&<p className="font-bold">تغير مصدر الفاتورة؛ توقف عن التسوية وراجع الدليل.</p>}
    {r.decision==='expiry'&&<><div className="grid grid-cols-2 sm:grid-cols-5 gap-2"><span>تكلفة <b>{money(r.confirmed_cost)}</b></span><span>نقدي <b>{money(r.cash)}</b></span><span>خصم <b>{money(r.credit)}</b></span><span>خسارة <b>{money(r.loss)}</b></span><span>متبقي <b>{money(r.remaining)}</b></span></div>{!delegated&&r.current_evidence&&(r.remaining??0)>0&&<div className="flex flex-wrap gap-2">{(['cash','credit','loss'] as const).map(kind=><button key={kind} className="btn-secondary" disabled={busy} onClick={()=>setDraft({kind,row:r,amount:'',reference:'',note:'',day:today(),checked:false})}>{labels[kind]}</button>)}</div>}</>}
    {r.events.map(e=><div key={e.id} className="border-t pt-2">{labels[e.kind]} · {money(e.amount)} · {e.event_day} · {e.document_reference} · {e.note} {e.voided_at?'· ملغاة: '+e.void_reason:!delegated&&<button className="btn-secondary ms-1" disabled={busy} onClick={()=>setDraft({kind:'void_event',id:e.id,note:'',checked:false})}>تراجع</button>}</div>)}
    {!delegated&&!r.events.some(e=>!e.voided_at)&&<button className="btn-secondary" disabled={busy} onClick={()=>setDraft({kind:'void_review',id:r.id,note:'',checked:false})}>إلغاء التصنيف للمراجعة</button>}
   </article>)}
   {total===0&&<p className="text-xs">لا توجد نتائج في هذا النطاق.</p>}
   {total>PAGE&&<div className="flex justify-between text-xs"><button className="btn-secondary" disabled={page<=1} onClick={()=>setPageState({key:scope,page:page-1})}>السابق</button><span>{page} / {Math.ceil(total/PAGE)}</span><button className="btn-secondary" disabled={page*PAGE>=total} onClick={()=>setPageState({key:scope,page:page+1})}>التالي</button></div>}
  </>}
  {draft&&<div className="rounded-lg border p-3 space-y-2 text-xs" role="group" aria-label="مراجعة القرار"><b>{labels[draft.kind]}{'row' in draft?' · '+('source_evidence' in draft.row?draft.row.source_evidence.name:draft.row.name):''}</b>
   {'amount' in draft&&draft.kind!=='other'&&<><label className="block">المبلغ المؤكد بالجنيه<input className="input-field" type="number" step="0.01" min="0.01" value={draft.amount} onChange={e=>setDraft(v=>v&&'amount' in v?{...v,amount:e.target.value}:v)}/></label><label className="block">مرجع المستند (مرجع فريد لكل بند تسوية)<input className="input-field" value={draft.reference} onChange={e=>setDraft(v=>v&&'reference' in v?{...v,reference:e.target.value}:v)}/></label></>}
   {'day' in draft&&<label className="block">تاريخ المستند<input className="input-field" type="date" max={today()} value={draft.day} onChange={e=>setDraft(v=>v&&'day' in v?{...v,day:e.target.value}:v)}/></label>}
   <label className="block">ملاحظة التحقق / السبب<input className="input-field" value={draft.note} onChange={e=>setDraft(v=>v?{...v,note:e.target.value}:null)}/></label><label className="flex gap-2"><input type="checkbox" checked={draft.checked} onChange={e=>setDraft(v=>v?{...v,checked:e.target.checked}:null)}/> أؤكد مراجعة المستند والكمية والقيمة، وأن القرار لا يكرر مرتجعًا أو تسوية مسجلة.</label><button className="btn-primary" disabled={busy||!valid} onClick={()=>void save()}>حفظ القرار</button><button className="btn-secondary ms-2" disabled={busy} onClick={()=>setDraft(null)}>إغلاق</button>
  </div>}
 </section>;
}
