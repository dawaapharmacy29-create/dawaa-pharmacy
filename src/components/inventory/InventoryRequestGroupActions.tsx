import {useEffect,useState} from 'react';
import {Loader2,RefreshCw} from 'lucide-react';
import {toast} from 'sonner';
import {supabase} from '@/supabaseClient';
type Action='notify_task'|'close'|'reopen';
type Group={fingerprint:string;branch:string;request_day:string;customer:string|null;customer_code:string|null;status:string;customer_verified:boolean;total_items:number;excluded:number;linked:number;sold:number;stock_day:string|null;stock:Array<{code:string;needed:number;available:number;negative:boolean}>;can_notify:boolean;can_close:boolean;notify_task_id:string|null;task_status:string|null;closure_id:string|null};
const label:Record<Action,string>={notify_task:'إنشاء مهمة إبلاغ في خدمة العملاء',close:'إغلاق الطلب بعد مطابقة كل البنود',reopen:'إعادة فتح الطلب للمراجعة'};
const n=(v:number)=>Number(v).toLocaleString('ar-EG',{maximumFractionDigits:3});
export default function InventoryRequestGroupActions({branch,q,fingerprint='',onChanged}:{branch:string;q:string;fingerprint?:string;onChanged:()=>void}){
 const [rev,setRev]=useState(0),[state,setState]=useState<{key:string;rows?:Group[];error?:string}>();
 const [draft,setDraft]=useState<{g:Group;action:Action;note:string;checked:boolean}|null>(null),[busy,setBusy]=useState(false);
 const [pageState,setPageState]=useState({key:'',page:1});
 const key=JSON.stringify([branch,rev]),current=state?.key===key?state:undefined;
 useEffect(()=>{let active=true;void(async()=>{try{const {data,error}=await supabase.rpc('list_inventory_request_group_actions_v1',{p_branch:branch||null});if(error)throw new Error(error.message);if(data?.complete!==true||!Array.isArray(data.rows))throw new Error('تعذر التحقق من جاهزية الطلبات');if(active)setState({key,rows:data.rows as Group[]});}catch(e){if(active)setState({key,error:e instanceof Error?e.message:String(e)});}})();return()=>{active=false;};},[key,branch]);
 const rows=current?.rows?.filter(g=>(!fingerprint||g.fingerprint===fingerprint)&&[g.customer,g.customer_code,g.branch,g.request_day,...g.stock.map(s=>s.code)].join(' ').toLowerCase().includes(q.trim().toLowerCase()))??[];
 const scope=JSON.stringify([key,q,fingerprint]),page=pageState.key===scope?pageState.page:1;
 async function save(){
  if(!draft||busy||!draft.checked||!draft.note.trim())return;
  setBusy(true);try{const {data,error}=await supabase.rpc('act_inventory_request_group_v1',{p_fingerprint:draft.g.fingerprint,p_action:draft.action,p_note:draft.note.trim()});if(error)throw new Error(error.message==='customer_already_has_daily_task_review_first'?'العميل له مهمة بالفعل اليوم؛ راجعها في خدمة العملاء قبل إنشاء مهمة أخرى':error.message);if(data?.saved!==true)throw new Error('تعذر تأكيد القرار');setDraft(null);setRev(v=>v+1);onChanged();toast.success('تم حفظ القرار وسجل المراجعة');}catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 return <div className="space-y-3 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
  <h3 className="font-black">قرارات الطلب بالكامل وخدمة العملاء</h3>
  <p className="text-xs opacity-80">القائمة للطلبات ذات الربط الإداري، والإغلاقات المعتمدة بهذا المسار. مهمة الإبلاغ تُنشأ في قائمة خدمة العملاء الفعلية ولا ترسل رسالة. لا تُنشأ إلا بعد تأكيد كل البنود والكمية والهوية ورصيد الصيدلية اليوم. لا يُغلق الطلب إلا بعد مطابقة بيع جميع البنود، مع إعادة فحص الدليل عند الاعتماد. شراء العميل لأي صنف آخر لا يثبت توفير طلبه.</p>
  {!current?<p className="text-xs flex items-center gap-1"><Loader2 size={15} className="animate-spin"/> جاري فحص الجاهزية</p>:current.error?<p className="text-xs">{current.error} <button className="btn-secondary" type="button" onClick={()=>setRev(v=>v+1)}><RefreshCw size={14}/> إعادة المحاولة</button></p>:null}
  {current?.rows&&rows.length===0&&<p className="text-xs">لا توجد طلبات بربط إداري في النطاق. ابدأ بتأكيد الأصناف والكميات من شاشة الربط.</p>}
  {rows.slice((page-1)*20,page*20).map(g=><article key={g.fingerprint} className="rounded-lg border p-3 space-y-2 text-xs">
   <b className="text-sm">{g.customer||'العميل'} · {g.customer_code||'بلا كود'}</b><div>{g.branch} · {g.request_day} · {g.customer_verified?'هوية مؤكدة':'هوية تحتاج مراجعة'}</div>
   <div className="grid grid-cols-3 gap-2"><div>بنود الطلب<b className="block">{n(g.total_items-g.excluded)}</b></div><div>صنف وكمية مؤكدة<b className="block">{n(g.linked)}</b></div><div>بيع مطابق<b className="block">{n(g.sold)}</b></div></div>
   <div>مستبعد كمحادثة لا تمثل صنفًا: {n(g.excluded)} · رصيد {g.stock_day||'—'}</div>
   {g.stock.map(s=><p key={s.code}>كود {s.code} · مطلوب {n(s.needed)} · رصيد مؤرخ بعد الشهر الحالي بالصيدلية {n(s.available)}{s.negative?' · رصيد سالب يحتاج مراجعة':''}</p>)}
   {g.notify_task_id&&<p className="font-bold">مهمة خدمة العملاء موجودة · {g.task_status||'تحتاج مراجعة'}</p>}
   {g.closure_id&&<p className="font-bold">{g.sold===g.linked&&g.linked===g.total_items-g.excluded&&g.linked>0&&g.customer_verified&&g.status==='delivered'?'تم إغلاق الطلب بالأدلة':'الإغلاق السابق يحتاج مراجعة الأدلة الحالية'}</p>}
   <div className="flex flex-wrap gap-2">{g.can_notify&&!g.notify_task_id&&<button type="button" className="btn-secondary text-xs" disabled={busy} onClick={()=>setDraft({g,action:'notify_task',note:'',checked:false})}>{label.notify_task}</button>}{g.can_close&&!g.closure_id&&<button type="button" className="btn-primary text-xs" disabled={busy} onClick={()=>setDraft({g,action:'close',note:'',checked:false})}>{label.close}</button>}{g.closure_id&&<button type="button" className="btn-secondary text-xs" disabled={busy} onClick={()=>setDraft({g,action:'reopen',note:'',checked:false})}>{label.reopen}</button>}</div>
   {draft?.g.fingerprint===g.fingerprint&&<div className="border rounded-lg p-2 space-y-2"><b>{label[draft.action]}</b><label className="block">ملاحظة التحقق / السبب<input className="input-field" value={draft.note} onChange={e=>setDraft(v=>v?{...v,note:e.target.value}:null)}/></label><label className="flex gap-2"><input type="checkbox" checked={draft.checked} onChange={e=>setDraft(v=>v?{...v,checked:e.target.checked}:null)}/>{draft.action==='notify_task'?'راجعت توفر كل البنود فعليًا بالوحدة والصلاحية المناسبة':draft.action==='close'?'راجعت أدلة البيع لكل بند وأؤكد إغلاق الطلب الأصلي':'أؤكد إعادة فتح الطلب للمراجعة'}</label><button className="btn-primary text-xs" type="button" disabled={busy||!draft.checked||!draft.note.trim()} onClick={()=>void save()}>تأكيد القرار</button><button className="btn-secondary ms-2 text-xs" type="button" disabled={busy} onClick={()=>setDraft(null)}>إلغاء</button></div>}
  </article>)}
  {rows.length>20&&<div className="flex justify-between"><button type="button" className="btn-secondary" disabled={page<=1} onClick={()=>setPageState({key:scope,page:page-1})}>السابق</button><span className="text-xs">{n(page)} / {n(Math.ceil(rows.length/20))}</span><button type="button" className="btn-secondary" disabled={page*20>=rows.length} onClick={()=>setPageState({key:scope,page:page+1})}>التالي</button></div>}
 </div>;
}
