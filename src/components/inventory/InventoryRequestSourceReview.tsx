import {useEffect,useState} from 'react';
import {Loader2} from 'lucide-react';
import {toast} from 'sonner';
import {supabase} from '@/supabaseClient';

type Source={fingerprint:string;body:string|null;details:string|null;items:unknown;customer_verified:boolean};
type DraftItem={name:string;qty:string};
export default function InventoryRequestSourceReview({fingerprint,onSaved,onClose}:{fingerprint:string;onSaved:()=>void;onClose:()=>void}){
 const [source,setSource]=useState<Source|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const [items,setItems]=useState<DraftItem[]>([{name:'',qty:''}]),[note,setNote]=useState(''),[checked,setChecked]=useState(false),[saving,setSaving]=useState(false);
 useEffect(()=>{let active=true;void(async()=>{try{const {data,error}=await supabase.rpc('get_inventory_request_source_v1',{p_fingerprint:fingerprint});if(error)throw new Error(error.message);if(!data||data.fingerprint!==fingerprint)throw new Error('تعذر التحقق من المصدر');if(active){setSource(data as Source);setError('');}}catch(e){if(active)setError(e instanceof Error?e.message:String(e));}})();return()=>{active=false;};},[fingerprint,retry]);
 const valid=items.length>0&&items.every(i=>i.name.trim()&&(!i.qty.trim()||(Number.isFinite(Number(i.qty))&&Number(i.qty)>0&&Number(i.qty)<=100000)));
 async function save(){
  if(!source||saving||!valid||!checked||!note.trim())return;
  setSaving(true);
  try{const {data,error}=await supabase.rpc('extract_inventory_request_items_v1',{p_fingerprint:fingerprint,p_body:source.body,p_details:source.details,p_items:items.map(i=>({name:i.name.trim(),qty:i.qty.trim()?Number(i.qty):null})),p_note:note.trim()});if(error)throw new Error(error.message);if(data?.saved!==true)throw new Error('تعذر تأكيد الحفظ');toast.success('تم استخراج البنود من الطلب الأصلي؛ راجع ربط الصنف والكمية بعد ذلك');onSaved();}catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setSaving(false);}
 }
 return <div className="mt-3 rounded-xl border p-3 space-y-3 text-xs">
  <div className="flex justify-between items-center"><b>مراجعة الرسالة الأصلية واستخراج البنود</b><button type="button" className="btn-secondary" disabled={saving} onClick={onClose}>إغلاق</button></div>
  {error?<p>{error} <button className="btn-secondary" onClick={()=>{setError('');setRetry(v=>v+1);}}>إعادة المحاولة</button></p>:!source?<p className="flex gap-2 items-center"><Loader2 size={14} className="animate-spin"/> جاري فتح المصدر</p>:<>
   <p>{source.customer_verified?'هوية العميل مطابقة':'هوية العميل تحتاج مراجعة؛ استخراج الصنف لا يثبت هوية العميل'}</p>
   <div className="rounded-lg bg-[var(--dawaa-theme-soft)] p-3"><b>النص الأصلي (للمراجعة فقط)</b><p className="mt-2 whitespace-pre-wrap break-words" dir="auto">{source.body||'لا يوجد نص مسجل'}</p>{source.details&&<p className="mt-2 whitespace-pre-wrap break-words">التفاصيل: {source.details}</p>}</div>
   <p>اكتب الأصناف المذكورة بوضوح فقط مع التركيز والشكل إن وردا. لا تخمن كمية أو اسمًا غير واضح؛ الكمية المكتوبة هنا هي كمية النص وليست اعتمادًا للشراء.</p>
   {items.map((item,i)=><div key={i} className="flex flex-wrap gap-2 items-end"><label className="flex-1 min-w-[180px]">الصنف {i+1}<input className="input-field" value={item.name} maxLength={300} onChange={e=>setItems(old=>old.map((x,j)=>j===i?{...x,name:e.target.value}:x))}/></label><label className="w-28">كمية النص<input className="input-field" type="number" min="0.01" step="any" value={item.qty} onChange={e=>setItems(old=>old.map((x,j)=>j===i?{...x,qty:e.target.value}:x))} placeholder="غير واضحة"/></label><button type="button" className="btn-secondary" disabled={items.length===1||saving} onClick={()=>setItems(old=>old.filter((_,j)=>i!==j))}>حذف</button></div>)}
   <button type="button" className="btn-secondary" disabled={saving||items.length>=30} onClick={()=>setItems(old=>[...old,{name:'',qty:''}])}>إضافة بند</button>
   <label className="block">ملاحظة التحقق<input className="input-field" maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label>
   <label className="flex gap-2"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> قرأت الرسالة الأصلية وتأكدت أن البنود المكتوبة منها، دون إضافة أو تخمين.</label>
   <button type="button" className="btn-primary" disabled={saving||!valid||!checked||!note.trim()} onClick={()=>void save()}>حفظ البنود في الطلب الأصلي</button>
  </>}
 </div>;
}
