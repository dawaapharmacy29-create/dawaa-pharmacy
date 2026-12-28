import { useEffect,useState, type FormEvent } from 'react';
import { listProcurementDailyReturns, recordProcurementDailyReturn, updateProcurementDailyReturn, type ProcurementDailyReturn as DailyReturn, type ProcurementDailyReturnStatus as Status, type ProcurementDailyReturnIssue as Issue, type ProcurementDailyReturnSource as Source, type ProcurementDailyReturnsData as Data } from '@/lib/purchaseReview/workspaceApi';
import { toast } from 'sonner';

type Form={branch:string;source_kind:Source;source_name:string;document_reference:string;occurred_on:string;issue_kind:Issue;expected_code:string;expected_name:string;expected_quantity:string;received_code:string;received_name:string;received_quantity:string;unit_cost:string;note:string};
const STATUS:Record<Status,string>={open:'قيد المتابعة',sent:'تم تسليم المرتجع',replacement_received:'تم استلام البديل',credit_received:'تم الخصم من حساب المورد',cash_received:'تم استرداد القيمة نقدًا',rejected:'رفض المورد المرتجع',closed:'مغلق'};
const ISSUE:Record<Issue,string>={wrong_item:'صنف وصل بالخطأ',quantity_mismatch:'فرق في الكمية'};
const PAGE=50;
const num=(v:number|null|undefined)=>v==null?'—':Number(v).toLocaleString('ar-EG',{maximumFractionDigits:3});
const money=(v:number|null|undefined)=>v==null?'—':Number(v).toLocaleString('ar-EG',{maximumFractionDigits:2})+' ج';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo'}).format(new Date());
const needsReference=(s:Status)=>s==='sent'||s==='replacement_received'||s==='credit_received'||s==='cash_received';
function emptyForm(branch:string):Form{return {branch:branch||'فرع شكري',source_kind:'supplier',source_name:'',document_reference:'',occurred_on:today(),issue_kind:'wrong_item',expected_code:'',expected_name:'',expected_quantity:'1',received_code:'',received_name:'',received_quantity:'1',unit_cost:'',note:''};}
function nextStatuses(status:Status):Status[]{if(status==='open')return ['sent','rejected'];if(status==='sent')return ['replacement_received','credit_received','cash_received','rejected'];if(['replacement_received','credit_received','cash_received'].includes(status))return ['closed'];return [];}

function ReturnCard({row,canRecord,onUpdate}:{row:DailyReturn;canRecord:boolean;onUpdate:(id:string,status:Status,reference:string,note:string)=>Promise<void>}){
 const options=nextStatuses(row.status);
 const [status,setStatus]=useState<Status>(options[0]??row.status),[reference,setReference]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{const next=nextStatuses(row.status);setStatus(next[0]??row.status);setReference('');setNote('');},[row.id,row.status]);
 async function submit(e:FormEvent){e.preventDefault();if(!note.trim()){toast.error('اكتب ملاحظة الإجراء');return;}if(needsReference(status)&&!reference.trim()){toast.error('اكتب رقم مستند أو مرجع الإجراء');return;}setBusy(true);try{await onUpdate(row.id,status,reference,note);setNote('');setReference('');}catch(err){toast.error(err instanceof Error?err.message:String(err));}finally{setBusy(false);}}
 return <article className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs">
  <details>
   <summary className="cursor-pointer list-none"><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="text-sm">{row.expected_name}{row.issue_kind==='wrong_item'?' ← '+row.received_name:' · فرق '+num(row.difference_quantity)}</b><div className="mt-1 opacity-75">{row.branch} · {row.occurred_on} · {row.source_kind==='supplier'?'المورد':'المخزن'}: {row.source_name} · مستند {row.document_reference}</div></div><span className="rounded-lg border px-2 py-1 font-bold">{STATUS[row.status]}</span></div></summary>
   <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
    <div>نوع الفرق<b className="block">{ISSUE[row.issue_kind]}</b></div>
    <div>المطلوب<b className="block">{row.expected_code||'—'} · {row.expected_name} · {num(row.expected_quantity)}</b></div>
    <div>المستلم<b className="block">{row.received_code||'—'} · {row.received_name} · {num(row.received_quantity)}</b></div>
    <div>سعر الشراء للوحدة<b className="block">{money(row.unit_cost)}</b></div>
    <div>كمية الفرق<b className="block">{num(row.difference_quantity)}</b></div>
    <div>قيمة الفرق التقديرية<b className="block">{money(row.estimated_value)}</b></div>
    <div className="sm:col-span-2">ملاحظة التسجيل<b className="block">{row.note}</b></div>{row.status_note&&<div className="sm:col-span-2">آخر إجراء<b className="block">{row.status_note}{row.resolution_reference?' · مرجع '+row.resolution_reference:''}</b></div>}
   </div>
   <p className="mt-2 opacity-75">قيمة تقديرية للمتابعة؛ لا تغيّر كشف المورد أو المخزون تلقائيًا.</p>
   {row.events.length>0&&<details className="mt-3 border-t pt-2"><summary className="cursor-pointer font-bold">سجل الإجراءات · {num(row.events.length)}</summary><div className="mt-2 space-y-2">{row.events.map(e=><div key={e.id} className="border-t pt-2">{e.from_status?STATUS[e.from_status]+' ← ':''}{STATUS[e.to_status]} · {new Date(e.created_at).toLocaleString('ar-EG',{timeZone:'Africa/Cairo'})}{e.document_reference?' · '+e.document_reference:''}<div>{e.note}</div></div>)}</div></details>}
   {canRecord&&options.length>0&&<form className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-2" onSubmit={submit}>
    <label>الإجراء التالي<select className="input-field mt-1" value={status} onChange={e=>setStatus(e.target.value as Status)}>{options.map(o=><option key={o} value={o}>{STATUS[o]}</option>)}</select></label>
    <label>مرجع المستند{needsReference(status)&&<span className="text-red-700"> *</span>}<input className="input-field mt-1" maxLength={200} value={reference} onChange={e=>setReference(e.target.value)} placeholder="إذن المرتجع أو الفاتورة البديلة"/></label>
    <label className="sm:col-span-2">ملاحظة الإجراء<input className="input-field mt-1" maxLength={1000} value={note} onChange={e=>setNote(e.target.value)} placeholder="اكتب نتيجة المتابعة"/></label>
    <button className="btn-secondary sm:col-span-2" disabled={busy}>{busy?'جارٍ الحفظ…':'حفظ الإجراء'}</button>
   </form>}
  </details>
 </article>;
}

export default function InventorySupplierReturns({branch,q,canRecord,onChanged}:{branch:string;q:string;canRecord:boolean;onChanged:()=>void}){
 const [status,setStatus]=useState<'all'|Status>('all'),[rev,setRev]=useState(0),[page,setPage]=useState(0);
 const [state,setState]=useState<{key:string;data?:Data;error?:string}>();
 const [showForm,setShowForm]=useState(false),[form,setForm]=useState<Form>(()=>emptyForm(branch)),[saving,setSaving]=useState(false);
 const key=JSON.stringify([branch,status,q,rev,page]),current=state?.key===key?state:undefined,data=current?.data;
 useEffect(()=>{let active=true;void(async()=>{try{const data=await listProcurementDailyReturns(branch,status,q,PAGE,page*PAGE);if(active)setState({key,data});}catch(err){if(active)setState({key,error:err instanceof Error?err.message:String(err)});}})();return()=>{active=false;};},[branch,status,q,rev,page,key]);
 useEffect(()=>{setPage(0);},[branch,status,q]);
 function change<K extends keyof Form>(field:K,value:Form[K]){setForm(v=>({...v,[field]:value}));}
 async function create(e:FormEvent){e.preventDefault();const expected=Number(form.expected_quantity),received=Number(form.received_quantity),cost=Number(form.unit_cost);if(!form.source_name.trim()||!form.document_reference.trim()||!form.expected_name.trim()||!form.received_name.trim()||!form.note.trim()){toast.error('اكمل المورد أو المخزن والمستند والصنفين والملاحظة');return;}if(!Number.isFinite(expected)||!Number.isFinite(received)||expected<0||received<0||!Number.isFinite(cost)||cost<=0){toast.error('راجع الكميات وسعر الشراء');return;}if(form.issue_kind==='quantity_mismatch'&&expected===received){toast.error('الكمية المطلوبة والمستلمة متساويتان');return;}if(form.issue_kind==='quantity_mismatch'&&((form.expected_code.trim()&&form.received_code.trim()&&form.expected_code.trim()!==form.received_code.trim())||((!form.expected_code.trim()||!form.received_code.trim())&&form.expected_name.trim().toLowerCase()!==form.received_name.trim().toLowerCase()))){toast.error('لو الصنف مختلف اختار «صنف وصل بالخطأ»؛ فرق الكمية يكون لنفس الصنف');return;}setSaving(true);try{await recordProcurementDailyReturn({branch:form.branch,source_kind:form.source_kind,source_name:form.source_name.trim(),document_reference:form.document_reference.trim(),occurred_on:form.occurred_on,issue_kind:form.issue_kind,expected_code:form.expected_code.trim()||null,expected_name:form.expected_name.trim(),expected_quantity:expected,received_code:form.received_code.trim()||null,received_name:form.received_name.trim(),received_quantity:received,unit_cost:cost,note:form.note.trim()});setForm(emptyForm(branch));setShowForm(false);setRev(v=>v+1);onChanged();toast.success('اتسجل مرتجع التوريد اليومي');}catch(err){toast.error(err instanceof Error?err.message:String(err));}finally{setSaving(false);}}
 async function update(id:string,next:Status,reference:string,note:string){await updateProcurementDailyReturn(id,next,reference.trim(),note.trim());setRev(v=>v+1);onChanged();toast.success('تم تحديث متابعة المرتجع');}
 if(current?.error)return <div className="space-y-3 text-sm"><p role="alert">{current.error}</p><button className="btn-secondary" onClick={()=>setRev(v=>v+1)}>إعادة المحاولة</button></div>;
 if(!data)return <div className="p-4 text-sm" role="status">جارٍ تحميل مرتجعات التوريد…</div>;
 const totalPages=Math.max(1,Math.ceil(data.total/PAGE));
 return <div className="space-y-4 text-sm">
  <p className="text-xs opacity-80">سجل مستقل لفرق التوريد اليومي: صنف وصل بالخطأ أو كمية مختلفة من المورد أو المخزن. سجل السعر والمرجع، ثم تابع التسليم والبديل أو التسوية بمستند. لا ينشئ قيدًا ماليًا آليًا.</p>
  <div className="grid gap-2 sm:grid-cols-3"><div className="rounded-xl border p-3 text-xs">قيد المتابعة<b className="block text-lg">{num(data.summary.open_count)}</b></div><div className="rounded-xl border p-3 text-xs">كل الحالات المفتوحة<b className="block text-lg">{num(data.summary.active_count)}</b></div><div className="rounded-xl border p-3 text-xs">قيمة فروق الشراء المفتوحة<b className="block text-lg">{money(data.summary.active_value)}</b></div></div>
  <div className="flex flex-wrap items-center gap-2"><label className="text-xs">الحالة<select className="input-field mt-1 !w-auto" value={status} onChange={e=>setStatus(e.target.value as 'all'|Status)}><option value="all">كل الحالات</option>{Object.entries(STATUS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>{canRecord&&<button className="btn-primary" onClick={()=>{setForm(emptyForm(branch));setShowForm(v=>!v);}}>{showForm?'إغلاق التسجيل':'تسجيل فرق توريد'}</button>}<span className="text-xs">السجلات: {num(data.total)}</span></div>
  {showForm&&canRecord&&<form className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2" onSubmit={create}>
   <label>الفرع<select className="input-field mt-1" value={form.branch} onChange={e=>change('branch',e.target.value)}><option>فرع شكري</option><option>فرع الشامي</option></select></label>
   <label>الجهة<select className="input-field mt-1" value={form.source_kind} onChange={e=>change('source_kind',e.target.value as Source)}><option value="supplier">مورد / شركة</option><option value="warehouse">مخزن</option></select></label>
   <label>اسم المورد أو المخزن<input className="input-field mt-1" maxLength={200} value={form.source_name} onChange={e=>change('source_name',e.target.value)}/></label>
   <label>رقم الفاتورة أو إذن الاستلام<input className="input-field mt-1" maxLength={200} value={form.document_reference} onChange={e=>change('document_reference',e.target.value)}/></label>
   <label>تاريخ الاستلام<input className="input-field mt-1" type="date" max={today()} value={form.occurred_on} onChange={e=>change('occurred_on',e.target.value)}/></label>
   <label>نوع الفرق<select className="input-field mt-1" value={form.issue_kind} onChange={e=>change('issue_kind',e.target.value as Issue)}><option value="wrong_item">صنف وصل بالخطأ</option><option value="quantity_mismatch">فرق في الكمية</option></select></label>
   <label>الصنف المطلوب · الاسم<input className="input-field mt-1" maxLength={200} value={form.expected_name} onChange={e=>change('expected_name',e.target.value)}/></label>
   <label>الصنف المطلوب · الكود<input className="input-field mt-1" maxLength={80} value={form.expected_code} onChange={e=>change('expected_code',e.target.value)}/></label>
   <label>الصنف المستلم · الاسم<input className="input-field mt-1" maxLength={200} value={form.received_name} onChange={e=>change('received_name',e.target.value)}/></label>
   <label>الصنف المستلم · الكود<input className="input-field mt-1" maxLength={80} value={form.received_code} onChange={e=>change('received_code',e.target.value)}/></label>
   <label>الكمية المطلوبة<input className="input-field mt-1" type="number" min="0" step="0.001" value={form.expected_quantity} onChange={e=>change('expected_quantity',e.target.value)}/></label>
   <label>الكمية المستلمة<input className="input-field mt-1" type="number" min="0" step="0.001" value={form.received_quantity} onChange={e=>change('received_quantity',e.target.value)}/></label>
   <label>سعر شراء الوحدة بالجنيه<input className="input-field mt-1" type="number" min="0.01" step="0.01" value={form.unit_cost} onChange={e=>change('unit_cost',e.target.value)}/></label>
   <label>قيمة الفرق التقديرية<input className="input-field mt-1" readOnly value={money(form.issue_kind==='wrong_item'?Number(form.received_quantity||0)*Number(form.unit_cost||0):Math.abs(Number(form.expected_quantity||0)-Number(form.received_quantity||0))*Number(form.unit_cost||0))}/></label>
   <label className="sm:col-span-2">ملاحظة<input className="input-field mt-1" maxLength={1000} value={form.note} onChange={e=>change('note',e.target.value)}/></label>
   <p className="sm:col-span-2 text-xs opacity-75">القيمة للتدقيق والمتابعة فقط؛ التسوية تحتاج مستندًا وتحديث كشف المورد بالطريقة المعتادة.</p>
   <button className="btn-primary sm:col-span-2" disabled={saving}>{saving?'جارٍ الحفظ…':'حفظ مرتجع التوريد'}</button>
  </form>}
  {data.rows.length===0?<p className="rounded-xl border p-5 text-center text-xs">لا توجد مرتجعات توريد مسجلة في النطاق ده.</p>:<div className="space-y-2">{data.rows.map(row=><ReturnCard key={row.id} row={row} canRecord={canRecord} onUpdate={update}/>)}</div>}
  {data.total>PAGE&&<div className="flex items-center justify-between text-xs"><button className="btn-secondary" disabled={page===0} onClick={()=>setPage(v=>Math.max(0,v-1))}>السابق</button><span>صفحة {num(page+1)} من {num(totalPages)}</span><button className="btn-secondary" disabled={page+1>=totalPages} onClick={()=>setPage(v=>v+1)}>التالي</button></div>}
 </div>;
}
