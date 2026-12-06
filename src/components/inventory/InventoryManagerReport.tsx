import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/lib/supabase';
import {Panel,SectionTitle} from '@/components/dashboard/DashboardPrimitives';
type Roster={staff_account_id:string;name:string;hr_branch:string;account_branch:string;eligible:boolean;reason:string};
type Line={name?:string;staff_id?:string;zone?:string;assigned:number;approved_evidence:number;pending_evidence:number;no_evidence?:number;duplicate_evidence?:number};
type Report={roster:Roster[];assigned:number;approved_evidence:number;pending_evidence:number;no_evidence:number;duplicate_evidence:number;unmatched_codes:number;pending_documents:number;approved_documents:number;staff:Line[];zones:Line[]};
const cairo=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const startCycle=(day:string)=>{const [y,m,d]=day.split('-').map(Number);return new Date(Date.UTC(y,m-1-(d<26?1:0),26)).toISOString().slice(0,10);};
const dateClass='rounded-lg border border-[var(--dawaa-theme-border)] p-2 text-sm';
export default function InventoryManagerReport({branch,actor}:{branch:string;actor:string}){
 const [from,setFrom]=useState(()=>startCycle(cairo())),[to,setTo]=useState(cairo),[showExcluded,setShowExcluded]=useState(false);
 const valid=!!from&&!!to&&from<=to&&(Date.parse(to)-Date.parse(from))/864e5<=92;
 const query=useQuery({queryKey:['inventory-manager-report',actor,branch,from,to],enabled:valid,queryFn:async()=>{const {data,error}=await supabase.rpc('inventory_daily_manager_report_v1',{p_branch:branch,p_from:from,p_to:to});if(error)throw error;return data as Report;},staleTime:0});
 const d=query.data;
 const coverage=d&&d.assigned?Math.round(d.approved_evidence/d.assigned*100):null;
 const table=(rows:Line[],byStaff:boolean)=><div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead><tr>{[byStaff?'المسؤول عن التكليف':'نوع الصنف','مطلوب','دليل معتمد','بانتظار المراجعة','بلا دليل معتمد أو منتظر','التغطية'].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.staff_id||r.zone} className="border-t border-[var(--dawaa-theme-border)]"><td className="p-2 font-bold">{r.name||r.zone}</td><td>{r.assigned}</td><td>{r.approved_evidence}</td><td>{r.pending_evidence}</td><td>{r.assigned-r.approved_evidence-r.pending_evidence}</td><td>{r.assigned?Math.round(r.approved_evidence/r.assigned*100)+'%':'—'}</td></tr>)}</tbody></table></div>;
 return <Panel className="p-5 space-y-4">
 <SectionTitle title="مركز متابعة الجرد" subtitle={branch+' · حالة الفريق الآن، ونتائج الجرد للفترة المحددة'}/>
 <div className="flex flex-wrap items-center gap-2"><button className={dateClass} onClick={()=>{setFrom(cairo());setTo(cairo());}}>اليوم</button><button className={dateClass} onClick={()=>{setFrom(startCycle(cairo()));setTo(cairo());}}>الدورة الحالية</button><label>من <input type="date" className={dateClass} value={from} onChange={e=>setFrom(e.target.value)}/></label><label>إلى <input type="date" className={dateClass} value={to} onChange={e=>setTo(e.target.value)}/></label><button className={dateClass} disabled={!valid} onClick={()=>void query.refetch()}>تحديث</button></div>
 {!valid?<p role="alert">اختر فترة صحيحة لا تتجاوز 93 يومًا.</p>:query.isLoading?<p>جاري تحميل المؤشرات...</p>:query.isError?<p role="alert">تعذر تحميل تقرير الجرد؛ اضغط تحديث.</p>:d?<>
 <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{[{label:'مطلوب جرده',value:d.assigned},{label:'دليل معتمد',value:d.approved_evidence},{label:'بانتظار المراجعة',value:d.pending_evidence},{label:'تغطية موثقة',value:coverage===null?'—':coverage+'%'}].map(k=><div key={k.label} className="rounded-xl border border-[var(--dawaa-theme-border)] p-3"><p className="text-xs dawaa-caption">{k.label}</p><strong className="text-2xl">{k.value}</strong></div>)}</div>
 <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-2"><strong>قرارات تحتاج انتباهك</strong><p>{d.pending_documents} مستند ينتظر المراجعة · {d.no_evidence} تكليف بلا دليل · {d.unmatched_codes} صنف/يوم خارج التكليف · {d.duplicate_evidence} تكليف له أكثر من مستند</p>{!d.assigned?<p className="text-sm">لا توجد تكليفات مسجلة لهذه الفترة. لا يمكن تقييم الالتزام أو نسبة الإنجاز بعد.</p>:null}</div>
 <div className="space-y-2"><div className="flex flex-wrap justify-between"><strong>الفريق المتاح للتكليف الآن ({d.roster.filter(r=>r.eligible).length})</strong><button className={dateClass} onClick={()=>setShowExcluded(!showExcluded)}>{showExcluded?'إخفاء':'عرض'} المستبعدين ({d.roster.filter(r=>!r.eligible).length})</button></div><div className="grid gap-2 md:grid-cols-2">{d.roster.filter(r=>r.eligible||showExcluded).map(r=><div className="rounded-lg border border-[var(--dawaa-theme-border)] p-2" key={r.staff_account_id}><strong>{r.name}</strong><p className="text-xs dawaa-caption">{r.reason} · {r.hr_branch||'فرع غير محدد'}</p></div>)}</div><p className="text-xs dawaa-caption">أهلية التكليف ليست تأكيد حضور. النقل أو توقف الحساب يمنع التكليف الخاطئ؛ التغطية بين الفروع تحتاج سجل تغطية معتمد.</p></div>
 <details open><summary className="cursor-pointer font-bold">متابعة تكليفات المساعدين</summary>{d.staff.length?table(d.staff,true):<p className="text-sm dawaa-caption">لا توجد تكليفات خلال الفترة.</p>}<p className="text-xs dawaa-caption">المؤشر يربط الدليل بالصنف المكلف به، لا يثبت أن الموظف بنفسه نفذ الجرد. لا يحسب نقاطًا أو خصومات أو تقييمًا نهائيًا.</p></details>
 <details><summary className="cursor-pointer font-bold">التغطية حسب نوع الصنف</summary>{d.zones.length?table(d.zones,false):<p className="text-sm dawaa-caption">لا توجد بيانات تغطية لهذه الفترة.</p>}</details>
 </>:null}
 </Panel>;
}
