import {useState} from 'react';
import {FileUp, Search, ClipboardCheck} from 'lucide-react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {toast} from 'sonner';
import {supabase} from '@/lib/supabase';
import {Panel,SectionTitle} from '@/components/dashboard/DashboardPrimitives';
import {readNativeCount,summarizeNativeCount,type NativeCountRow} from '@/lib/inventory/nativeBConnectCount';
type DocumentRow={id:string;document_no:string;source_name:string;review_status:'pending'|'approved'|'rejected';review_note:string|null;reviewed_at:string|null;rows:NativeCountRow[];matched_codes:number;code_count:number};
const btn='rounded-xl border border-[var(--dawaa-theme-border)] px-3 py-2 text-sm font-bold disabled:opacity-50';
const cairoDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const errorMessage=(e:unknown)=>{const msg=String((e as {message?:string})?.message||e);if(msg.includes('native_document_conflict'))return 'مستند سبق رفعه بنتائج مختلفة؛ راجع المصدر، لم يتم الاستبدال';if(msg.includes('unmatched_daily_plan'))return 'أصناف خارج خطة الفرع في تاريخ الجرد';return msg;};
export default function NativeCountReview({branch,actor}:{branch:string;actor:string}){
 const qc=useQueryClient(),[day,setDay]=useState(cairoDay),[preview,setPreview]=useState<Awaited<ReturnType<typeof readNativeCount>>|null>(null),[confirmed,setConfirmed]=useState(false),[reading,setReading]=useState(false),[expanded,setExpanded]=useState<string|null>(null),[notes,setNotes]=useState<Record<string,string>>({});
 const key=['native-count-documents',actor,branch,day];
 const docs=useQuery({queryKey:key,queryFn:async()=>{const {data,error}=await supabase.rpc('list_native_inventory_count_v1',{p_branch:branch,p_day:day});if(error)throw error;return (data||[]) as DocumentRow[];},staleTime:0});
 const stage=useMutation({mutationFn:async()=>{if(!preview||preview.errors.length||!confirmed)throw Error('راجع الملف وأكد الفرع');const {data,error}=await supabase.rpc('stage_native_inventory_count_v1',{p_branch:branch,p_filename:preview.fileName,p_sha:preview.sha,p_rows:preview.rows});if(error)throw error;return data;},onSuccess:()=>{const days=[...new Set(preview?.rows.map(r=>r.recorded_local.slice(0,10)))];if(days.length)setDay(days.sort()[days.length-1]);setPreview(null);setConfirmed(false);void qc.invalidateQueries({queryKey:['native-count-documents',actor,branch]});void qc.invalidateQueries({queryKey:['inventory-manager-report',actor,branch]});toast.success('تم حفظ المستندات للمراجعة؛ المستندات السابقة المطابقة لا تتكرر');},onError:e=>toast.error(errorMessage(e))});
 const review=useMutation({mutationFn:async({id,decision}:{id:string;decision:'approved'|'rejected'})=>{const {error}=await supabase.rpc('review_native_inventory_count_v1',{p_id:id,p_decision:decision,p_note:notes[id]?.trim()||null});if(error)throw error;},onSuccess:()=>{void qc.invalidateQueries({queryKey:key});void qc.invalidateQueries({queryKey:['inventory-manager-report',actor,branch]});toast.success('تم تسجيل قرار مراجعة المستند');},onError:e=>toast.error(errorMessage(e))});
 const summary=preview?.summary||[];
 const [filter,setFilter]=useState<'all'|'pending'|'approved'|'rejected'>('pending');
 const [search,setSearch]=useState('');
 const visibleDocs=(docs.data||[]).filter(d=>(filter==='all'||d.review_status===filter)&&(!search.trim()||[d.document_no,d.source_name,...d.rows.map(r=>r.user_name)].some(s=>s.toLowerCase().includes(search.trim().toLowerCase()))));
 return <Panel className="p-5 space-y-4">
 <SectionTitle icon={<ClipboardCheck className="h-5 w-5"/>} title="مراجعة واعتماد النتائج" subtitle="ملف Excel الأصلي من تقرير الجرد الدوري المغلق، ملف واحد لكل الفرع ويمكن أن يحتوي على عدة مستندات. لا ترسل ملف التكليف TXT هنا."/>
 <div className="rounded-2xl border border-dashed border-[var(--dawaa-theme-accent-border)] bg-[var(--dawaa-theme-soft)] p-4 space-y-2"><div className="flex items-center gap-2 font-black"><FileUp className="h-5 w-5"/>رفع نتيجة الجرد الأصلية</div>
 <p className="text-sm">الفرع المحدد: <strong>{branch}</strong> · الملف الأصلي لا يحتوي على اسم الفرع، لذلك تأكد منه قبل الحفظ.</p>
 <input aria-label="رفع نتائج الجرد الأصلية" type="file" accept=".xlsx,.xls" disabled={reading||stage.isPending} onChange={async e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(!file)return;setPreview(null);setConfirmed(false);setReading(true);try{setPreview(await readNativeCount(file));}catch(err){toast.error(errorMessage(err));}finally{setReading(false);}}}/>
 {reading?<p>جاري قراءة الملف...</p>:null}</div>
 {preview?<div className="space-y-3 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
 <strong>{preview.fileName}</strong><p>عدد المستندات: {new Set(preview.rows.map(r=>r.document)).size} · عدد الأصناف بالمستندات: {summary.length} · عجز محتمل: {summary.filter(r=>r.status==='shortage').length} · اختلاف صلاحية فقط: {summary.filter(r=>r.status==='expiry_only').length}</p>
 {preview.errors.length?<div role="alert" className="text-sm"><strong>الملف غير صالح للحفظ:</strong>{preview.errors.slice(0,15).map((e,i)=><p key={i}>{e}</p>)}</div>:null}
 <div className="max-h-64 overflow-auto"><table className="w-full text-right text-xs"><thead><tr><th>المستند</th><th>الصنف</th><th>قبل</th><th>بعد</th><th>العجز المحتمل</th></tr></thead><tbody>{summary.map(r=><tr key={r.document+':'+r.code}><td>{r.document}</td><td>{r.name} · {r.code} · {r.unit}</td><td>{r.before}</td><td>{r.after}</td><td>{r.conflict?'تعارض':r.shortage}</td></tr>)}</tbody></table></div>
 <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>أؤكد أن الملف من {branch}</label>
 <button className={btn} disabled={!confirmed||!!preview.errors.length||stage.isPending} onClick={()=>stage.mutate()}>حفظ النتائج للمراجعة</button>
 </div>:null}
 <div className="flex flex-wrap items-center gap-3"><strong>سجل المستندات</strong><input type="date" value={day} onChange={e=>{if(e.target.value){setDay(e.target.value);setExpanded(null);}}}/><button className={btn} onClick={()=>void docs.refetch()}>تحديث</button></div>
 <div className="flex flex-wrap gap-2 items-center">{(['pending','approved','rejected','all'] as const).map(k=><button type="button" key={k} aria-pressed={filter===k} className={btn+(filter===k?' bg-[var(--dawaa-theme-soft)]':'')} onClick={()=>setFilter(k)}>{({pending:'بانتظار المراجعة',approved:'معتمدة',rejected:'مرفوضة',all:'الكل'})[k]} ({(docs.data||[]).filter(d=>k==='all'||d.review_status===k).length})</button>)}<label className="inline-flex items-center gap-2"><Search className="h-4 w-4"/><input className={btn} aria-label="بحث المستندات" placeholder="رقم المستند أو المستخدم" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
 {docs.isLoading?<p>جاري التحميل...</p>:docs.isError?<p role="alert">تعذر تحميل المستندات: {errorMessage(docs.error)}</p>:!docs.data?.length?<p className="dawaa-caption">لا توجد نتائج محفوظة في التاريخ المختار</p>:!visibleDocs.length?<p className="dawaa-caption">لا توجد مستندات تطابق التصفية المختارة.</p>:visibleDocs.map(d=>{
 const sums=summarizeNativeCount(d.rows),matched=d.matched_codes===d.code_count&&d.code_count>0,conflicts=sums.some(r=>r.conflict);
 return <div className="space-y-2 rounded-xl border border-[var(--dawaa-theme-border)] p-3" key={d.id}>
 <div className="flex flex-wrap items-center justify-between gap-2"><strong>مستند {d.document_no} · {d.code_count} صنف</strong><span className={'dawaa-badge '+(d.review_status==='approved'?'dawaa-badge--success':d.review_status==='rejected'?'dawaa-badge--danger':'dawaa-badge--warning')}>{d.review_status==='approved'?'معتمد كمستند':d.review_status==='rejected'?'مرفوض':'بانتظار المراجعة'}</span></div>
 <p className="text-sm">مطابق لخطة الفرع: {d.matched_codes} / {d.code_count} · مستخدم B-Connect: {[...new Set(d.rows.map(r=>r.user_name))].join('، ')} · عجز محتمل {sums.filter(r=>r.status==='shortage').length}</p>
 {!matched?<p className="text-sm font-bold">لا يمكن الاعتماد حتى تطابق الأكواد خطة الجرد في تاريخها.</p>:null}
 <button className={btn} onClick={()=>setExpanded(expanded===d.id?null:d.id)}>{expanded===d.id?'إخفاء':'مراجعة الأصناف'}</button>
 {expanded===d.id?<div className="space-y-2">
 <div className="max-h-96 overflow-auto"><table className="w-full text-right text-xs"><thead><tr><th>الصنف</th><th>قبل</th><th>بعد</th><th>العجز</th><th>ملاحظة</th></tr></thead><tbody>{sums.map(r=><tr key={r.code}><td>{r.name} · {r.code} · {r.unit}</td><td>{r.before}</td><td>{r.after}</td><td>{r.shortage??'—'}</td><td>{r.conflict?'تعارض':r.status==='expiry_only'?'صلاحية فقط':r.status==='surplus'?'زيادة':r.status==='shortage'?'عجز محتمل':'مطابق'}</td></tr>)}</tbody></table></div>
 {d.review_status==='pending'?<><input className={btn} placeholder="ملاحظة المراجعة (إلزامية للرفض)" maxLength={500} value={notes[d.id]||''} onChange={e=>setNotes(old=>({...old,[d.id]:e.target.value}))}/><div className="flex flex-wrap gap-2"><button className={btn} disabled={!matched||conflicts||review.isPending} onClick={()=>review.mutate({id:d.id,decision:'approved'})}>اعتماد المستند كدليل جرد</button><button className={btn} disabled={!notes[d.id]?.trim()||review.isPending} onClick={()=>review.mutate({id:d.id,decision:'rejected'})}>رفض المستند</button></div></>:null}
 {d.review_note?<p>{d.review_note}</p>:null}
 </div>:null}</div>;
 })}
 <p className="dawaa-caption text-xs">الاعتماد هنا للمستند فقط، وليس خصم عجز أو إثبات إنجاز موظف؛ الأصناف غير الواردة في الملف لا تعتبر صفراً أو مجرودة. الكميات من تقرير البرنامج وليست رصيد خطة التكليف.</p>
 </Panel>;
}
