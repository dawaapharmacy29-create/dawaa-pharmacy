import {useEffect,useMemo,useState} from 'react';
import {loadGroupRequests, REQUEST_STATUSES, type GroupRequest} from '@/lib/customerServiceTasks/groups';

const PAGE=30;
export default function GroupRequestsInbox({branch,search}:{branch:string;search:string}){
 const [revision,setRevision]=useState(0);
 const [page,setPage]=useState(1);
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
 useEffect(()=>setPage(1),[branch,search,revision]);
 const current=result?.key===key?result:undefined;
 const rows=current?.rows;
 const open=useMemo(()=>Array.from(new Map((rows||[]).filter(r=>['new','sourcing','available','notified'].includes(r.status)).map(r=>[r.fingerprint,r])).values()),[rows]);
 const q=search.trim().toLowerCase();
 const filtered=open.filter(r=>[r.customer_name,r.customer_code,r.customer_phone,r.doctor,r.details,...r.items.flatMap(i=>[i.name,i.code])].join(' ').toLowerCase().includes(q));
 const pages=Math.max(1,Math.ceil(filtered.length/PAGE));
 const p=Math.min(page,pages);
 return <section className="rounded-2xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] p-3 space-y-2">
 <div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-black">طلبات الواتساب المفتوحة — آخر ٦٠ يومًا</h2><p className="text-xs">مصدر مستقل · لا تُجمع أعداده مع سجل التطبيق قبل المطابقة. الأسماء والكميات غير المؤكدة تحتاج مراجعة.</p></div><button type="button" className="btn-secondary text-xs" onClick={()=>setRevision(v=>v+1)}>تحديث طلبات الواتساب</button></div>
 {!current?<p>جاري تحميل الطلبات...</p>:current.error?<p role="alert">تعذر تحميل طلبات الواتساب: {current.error}</p>:<>
 <p className="text-sm font-bold">مفتوحة: {open.length} · نتائج البحث: {filtered.length}</p>
 <div className="overflow-x-auto"><table className="w-full text-xs text-right"><thead><tr>{['الفرع','التاريخ','العميل / الكود','الصنف / الكود / الكمية','الدكتور','الحالة'].map(t=><th key={t} className="p-2">{t}</th>)}</tr></thead><tbody>{filtered.slice((p-1)*PAGE,p*PAGE).map(r=><tr key={r.fingerprint} className="border-t border-[var(--dawaa-theme-border)]"><td className="p-2">{r.branch}</td><td className="p-2">{r.day}</td><td className="p-2">{r.customer_name||'غير مؤكد'} / {r.customer_code||'بلا كود'}</td><td className="p-2">{r.items.length?r.items.map((i,n)=><div key={n}>{i.name} · {i.code||'كود غير مؤكد'} · {i.qty??'كمية غير مؤكدة'}</div>):'يحتاج استخراج البنود'}</td><td className="p-2">{r.doctor||'غير منسوب'}</td><td className="p-2">{REQUEST_STATUSES[r.status]}</td></tr>)}</tbody></table></div>
 {!filtered.length&&<p className="text-xs">لا توجد طلبات واتساب مفتوحة مطابقة للبحث.</p>}
 <div className="flex justify-between text-xs"><button type="button" className="btn-secondary" disabled={p<=1} onClick={()=>setPage(p-1)}>السابق</button><span>{p} / {pages}</span><button type="button" className="btn-secondary" disabled={p>=pages} onClick={()=>setPage(p+1)}>التالي</button></div>
 </>}
 </section>;
}
