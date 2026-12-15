import {useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {useAuth,userHasPermission} from '@/hooks/useAuth';
import {loadGroupRequests, REQUEST_STATUSES, NOTE_LINE, type GroupRequest} from '@/lib/customerServiceTasks/groups';

const PAGE=15;
type ReviewFilter='all'|'ready'|'customer'|'product'|'quantity';
const normalized=(s:string|null|undefined)=>String(s||'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/\s+/g,' ').trim().toLowerCase();
function review(r:GroupRequest):{kind:Exclude<ReviewFilter,'all'>;label:string}{
 if(!r.customer_code)return {kind:'customer',label:'راجع هوية العميل'};
 if(!r.items.length||r.items.some(i=>!i.code||!i.name.trim()))return {kind:'product',label:'راجع وربط الصنف'};
 if(r.items.some(i=>i.qty==null||!Number.isFinite(i.qty)||i.qty<=0))return {kind:'quantity',label:'أكد الكمية'};
 return {kind:'ready',label:'راجع التوفير'};
}
const FILTERS:{key:ReviewFilter;label:string}[]=[{key:'all',label:'كل المفتوحة'},{key:'customer',label:'مراجعة العميل'},{key:'product',label:'مراجعة الأصناف'},{key:'quantity',label:'تأكيد الكمية'},{key:'ready',label:'بيانات المصدر مكتملة مبدئيًا'}];
function suspectName(r:GroupRequest,name:string){
 const n=normalized(name),customer=normalized(r.customer_name);
 return !n||NOTE_LINE.test(name)||/^(عميل|العميل|تمام|اتفان|اتفاق|تم|موجود|لقيته)$/.test(n)||!!customer&&(n===customer||n.startsWith(customer+' '));
}
export default function GroupRequestsInbox({branch,search}:{branch:string;search:string}){
 const {user}=useAuth();
 const canReviewInInventory=userHasPermission(user,'view_purchases');
 const [revision,setRevision]=useState(0);
 const [page,setPage]=useState(1);
 const [filter,setFilter]=useState<ReviewFilter>('all');
 const [expanded,setExpanded]=useState<string|null>(null);
 const [result,setResult]=useState<{key:string;rows?:GroupRequest[];error?:string}>();
 const scope=branch==='shokry'||branch==='فرع شكري'?'فرع شكري':branch==='elshamy'||branch==='فرع الشامي'?'فرع الشامي':branch==='all'?null:undefined;
 const key=JSON.stringify([branch,revision]);
 useEffect(()=>{
  let active=true;
  if(scope===undefined){setResult({key,error:'نطاق الفرع غير معروف'});return;}
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const from=new Date(today+'T00:00:00Z');from.setUTCDate(from.getUTCDate()-60);
  void loadGroupRequests({from:from.toISOString().slice(0,10),to:today,branch:scope,status:null,q:''}).then(rows=>{
   if(active)setResult({key,rows});
  }).catch(e=>{if(active)setResult({key,error:e instanceof Error?e.message:String(e)});});
  return()=>{active=false;};
 },[key,scope]);
 useEffect(()=>setPage(1),[branch,search,revision,filter]);
 const current=result?.key===key?result:undefined;
 const rows=current?.rows;
 const open=useMemo(()=>Array.from(new Map((rows||[]).filter(r=>['new','sourcing','available','notified'].includes(r.status)).map(r=>[r.fingerprint,r])).values()),[rows]);
 const q=normalized(search);
 const counts=open.reduce((acc,r)=>{acc[review(r).kind]++;return acc;},{ready:0,customer:0,product:0,quantity:0});
 const filtered=open.filter(r=>(filter==='all'||review(r).kind===filter)&&normalized([r.customer_name,r.customer_code,r.customer_phone,r.doctor,r.details,...r.items.flatMap(i=>[i.name,i.code])].join(' ')).includes(q));
 const pages=Math.max(1,Math.ceil(filtered.length/PAGE));
 const p=Math.min(page,pages);
 return <section className="rounded-2xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] p-3 space-y-2">
 <div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-black">طلبات الواتساب المفتوحة — آخر ٦٠ يومًا</h2><p className="text-xs">مصدر مستقل · لا تُجمع أعداده مع سجل التطبيق قبل المطابقة. الأسماء والكميات غير المؤكدة تحتاج مراجعة. الربط الإداري والرصيد وأدلة البيع تُراجع من مركز المخزون.</p></div><button type="button" className="btn-secondary text-xs" onClick={()=>setRevision(v=>v+1)}>تحديث طلبات الواتساب</button></div>
 {!current?<p>جاري تحميل الطلبات...</p>:current.error?<p role="alert">تعذر تحميل طلبات الواتساب: {current.error}</p>:<>
 <div className="grid grid-cols-2 gap-2 md:grid-cols-5">{FILTERS.map(f=><button key={f.key} type="button" aria-pressed={filter===f.key} onClick={()=>setFilter(f.key)} className={filter===f.key?'btn-primary text-right':'btn-secondary text-right'}><div className="text-xs">{f.label}</div><div className="text-lg font-black">{f.key==='all'?open.length:counts[f.key]}</div></button>)}</div>
 <p className="text-xs">تصنيف أول إجراء مطلوب، وليس إثباتًا لصحة البيانات أو توفر الصنف. نتائج البحث: {filtered.length}</p>
 <div className="space-y-2">{filtered.slice((p-1)*PAGE,p*PAGE).map(r=>{
 const next=review(r);const coded=r.items.filter(i=>i.code);const candidates=r.items.filter(i=>!i.code&&!suspectName(r,i.name));const suspect=r.items.filter(i=>!i.code&&suspectName(r,i.name));
 return <article key={r.fingerprint} className="rounded-xl border border-[var(--dawaa-theme-border)] p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><div className="font-black">{r.customer_name||'عميل غير مؤكد'} <span className="text-xs opacity-70">{r.customer_code||'بدون كود'}</span></div><div className="text-xs opacity-70">{r.branch} · {r.day} · {r.doctor||'غير منسوب لدكتور'}</div></div><div className="text-xs font-bold">{REQUEST_STATUSES[r.status]} · {next.label}</div></div>
 <div className="mt-2 grid gap-1 text-sm">{coded.map((i,n)=><div key={'c'+n}>{i.name} <span className="text-xs opacity-70">كود {i.code} · {i.qty??'كمية تحتاج تأكيد'}</span></div>)}{candidates.map((i,n)=><div key={'u'+n} className="text-xs text-[var(--dawaa-status-warning-text)]">صنف محتمل: {i.name} · {i.qty??'كمية تحتاج تأكيد'}</div>)}{!coded.length&&!candidates.length&&<div className="text-xs">لا توجد بنود صالحة للعرض دون مراجعة الرسالة.</div>}</div>
 {canReviewInInventory&&<div className="mt-2 flex flex-wrap gap-2"><Link className="btn-primary text-xs" to={'/inventory-stock?'+new URLSearchParams({tab:'request_links',branch:r.branch,request:r.fingerprint}).toString()}>تصحيح بيانات الطلب وربط الأصناف</Link><Link className="btn-secondary text-xs" to={'/inventory-stock?'+new URLSearchParams({tab:'request_fulfillment',branch:r.branch,request:r.fingerprint}).toString()}>متابعة التوفر والبيع</Link></div>}
 <button type="button" className="btn-secondary mt-2 text-xs" aria-expanded={expanded===r.fingerprint} onClick={()=>setExpanded(v=>v===r.fingerprint?null:r.fingerprint)}>{expanded===r.fingerprint?'إخفاء الرسالة':'عرض الرسالة الأصلية ومراجعة التفاصيل'}</button>
 {expanded===r.fingerprint&&<div className="mt-2 space-y-2 text-xs"><div>الهاتف: {r.customer_phone||'غير مسجل'} · المرسل: {r.sender||'غير مسجل'}</div>{suspect.length>0&&<div>نصوص غير مؤكدة كأصناف: {suspect.map(i=>i.name).join(' · ')}</div>}<div className="whitespace-pre-wrap break-words rounded-lg bg-[var(--dawaa-theme-surface-2)] p-2">{r.body||r.details||'لا يوجد نص'}</div>{r.status_note&&<div>ملاحظة: {r.status_note}</div>}</div>}
 </article>;
 })}</div>
 {!filtered.length&&<p className="text-xs">لا توجد طلبات واتساب مفتوحة مطابقة للبحث.</p>}
 <div className="flex justify-between text-xs"><button type="button" className="btn-secondary" disabled={p<=1} onClick={()=>setPage(p-1)}>السابق</button><span>{p} / {pages}</span><button type="button" className="btn-secondary" disabled={p>=pages} onClick={()=>setPage(p+1)}>التالي</button></div>
 </>}
 </section>;
}
