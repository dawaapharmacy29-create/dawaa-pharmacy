import {useEffect,useState} from 'react';
import {Loader2} from 'lucide-react';
import {toast} from 'sonner';
import {supabase} from '@/supabaseClient';
type Candidate={id:string;code:string;name:string;phone:string};
type Row={fingerprint:string;branch:string;request_day:string;customer_name:string|null;customer_code:string|null;customer_phone:string|null;customer_id:string|null;candidate:Candidate|null;other_branch_code:boolean;blocked:boolean};
export default function InventoryRequestIdentityReview({branch,q,fingerprint='',onSaved}:{branch:string;q:string;fingerprint?:string;onSaved:()=>void}){
 const [rev,setRev]=useState(0),[state,setState]=useState<{key:string;rows?:Row[];error?:string}>();
 const [draft,setDraft]=useState<{r:Row;code:string;phone:string;note:string;checked:boolean}|null>(null),[busy,setBusy]=useState(false);
 const [paging,setPaging]=useState({key:'',page:1});
 const key=JSON.stringify([branch,rev]),current=state?.key===key?state:undefined;
 useEffect(()=>{let active=true;void(async()=>{try{const {data,error}=await supabase.rpc('list_inventory_request_identity_review_v1',{p_branch:branch||null});if(error)throw new Error(error.message);if(data?.complete!==true||!Array.isArray(data.rows))throw new Error('تعذر التحقق من بيانات الهوية');if(active)setState({key,rows:data.rows as Row[]});}catch(e){if(active)setState({key,error:e instanceof Error?e.message:String(e)});}})();return()=>{active=false;};},[key,branch]);
 const rows=(current?.rows??[]).filter(r=>(!fingerprint||r.fingerprint===fingerprint)&&[r.customer_name,r.customer_code,r.customer_phone,r.branch,r.candidate?.code,r.candidate?.name].join(' ').toLowerCase().includes(q.trim().toLowerCase())).sort((a,b)=>Number(!!b.candidate&&!b.blocked)-Number(!!a.candidate&&!a.blocked));
 const scope=JSON.stringify([key,q,fingerprint]),page=paging.key===scope?paging.page:1;
 async function save(){
  if(!draft||busy||!draft.checked||!draft.code.trim()||!draft.phone.trim()||!draft.note.trim())return;
  setBusy(true);try{const {data,error}=await supabase.rpc('review_inventory_request_identity_v1',{p_fingerprint:draft.r.fingerprint,p_old_id:draft.r.customer_id,p_old_code:draft.r.customer_code,p_old_phone:draft.r.customer_phone,p_new_code:draft.code.trim(),p_verified_phone:draft.phone.trim(),p_note:draft.note.trim()});if(error)throw new Error(error.message);if(data?.saved!==true)throw new Error('تعذر تأكيد الحفظ');setDraft(null);setRev(v=>v+1);onSaved();toast.success('تم حفظ الهوية بعد مراجعة التطابق وسجل التعديل');}catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
 }
 return <section className="space-y-3 text-xs"><h3 className="font-black text-sm">مراجعة هوية العميل</h3><p>الترشيح مبني على هاتف فريد داخل الفرع وكود فريد، وليس تشابه الاسم. راجع المصدر واتصل بالعميل عند الحاجة. لا تُعدل هوية لها دليل بيع أو متابعة أو مهمة سابقة من هذا المسار.</p>
 {!current?<p className="flex gap-2"><Loader2 size={15} className="animate-spin"/> جاري تحميل الحالات</p>:current.error?<p>{current.error} <button className="btn-secondary" onClick={()=>setRev(v=>v+1)}>إعادة المحاولة</button></p>:<>
 <p>نتائج البحث: {rows.length} · حالات لها مرشح: {rows.filter(r=>r.candidate).length} · تحتاج مراجعة أدلة سابقة: {rows.filter(r=>r.blocked).length}</p>
 {rows.slice((page-1)*20,page*20).map(r=><article key={r.fingerprint} className="border rounded-lg p-3 space-y-2"><b>{r.customer_name||'اسم غير مؤكد'} · {r.customer_code||'بلا كود'}</b><div>{r.branch} · {r.request_day} · هاتف المصدر: <bdi>{r.customer_phone||'غير متاح'}</bdi></div>
 {r.other_branch_code&&<p className="font-bold">الكود موجود في فرع آخر؛ لا تنقل الطلب تلقائيًا.</p>}{r.candidate?<p>مرشح داخل نفس الفرع: {r.candidate.name} · {r.candidate.code} · <bdi>{r.candidate.phone}</bdi></p>:<p>لا يوجد مرشح فريد بالهاتف.</p>}
 {r.blocked?<p>يوجد دليل متابعة/بيع/مهمة سابق؛ يلزم مراجعة المسار السابق قبل تغيير الهوية.</p>:<button type="button" className="btn-secondary" disabled={busy} onClick={()=>setDraft({r,code:r.candidate?.code||'',phone:r.candidate?.phone||r.customer_phone||'',note:'',checked:false})}>مراجعة واعتماد الهوية</button>}
 {draft?.r.fingerprint===r.fingerprint&&<div className="border rounded-lg p-3 space-y-2"><label className="block">كود العميل الصحيح داخل الفرع<input className="input-field" value={draft.code} onChange={e=>setDraft(v=>v?{...v,code:e.target.value}:null)}/></label><label className="block">هاتف تم التحقق منه<input className="input-field" value={draft.phone} onChange={e=>setDraft(v=>v?{...v,phone:e.target.value}:null)}/></label><label className="block">سبب التصحيح ودليل التحقق<input className="input-field" value={draft.note} onChange={e=>setDraft(v=>v?{...v,note:e.target.value}:null)}/></label><label className="flex gap-2"><input type="checkbox" checked={draft.checked} onChange={e=>setDraft(v=>v?{...v,checked:e.target.checked}:null)}/> راجعت هوية العميل مع المصدر وتأكدت من الكود والهاتف والفرع.</label><button className="btn-primary" disabled={busy||!draft.checked||!draft.note.trim()||!draft.code.trim()||!draft.phone.trim()} onClick={()=>void save()}>اعتماد التصحيح</button><button className="btn-secondary ms-2" disabled={busy} onClick={()=>setDraft(null)}>إلغاء</button></div>}
 </article>)}
 {!rows.length&&<p>لا توجد حالات في نطاق البحث.</p>}
 {rows.length>20&&<div className="flex justify-between"><button className="btn-secondary" disabled={page<=1} onClick={()=>setPaging({key:scope,page:page-1})}>السابق</button><span>{page} / {Math.ceil(rows.length/20)}</span><button className="btn-secondary" disabled={page*20>=rows.length} onClick={()=>setPaging({key:scope,page:page+1})}>التالي</button></div>}
 </>}
 </section>;
}
