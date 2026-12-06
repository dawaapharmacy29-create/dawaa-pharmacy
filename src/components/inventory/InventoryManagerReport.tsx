import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {supabase} from '@/lib/supabase';
import {Panel,SectionTitle,KpiCard} from '@/components/dashboard/DashboardPrimitives';
import {ClipboardList, CheckCircle2, Clock3, ChartNoAxesCombined, ArrowLeft, AlertCircle, Users} from 'lucide-react';
type Roster={staff_account_id:string;name:string;hr_branch:string;account_branch:string;eligible:boolean;reason:string};
type Line={name?:string;staff_id?:string;zone?:string;assigned:number;approved_evidence:number;pending_evidence:number;no_evidence?:number;duplicate_evidence?:number};
type Report={roster:Roster[];assigned:number;approved_evidence:number;pending_evidence:number;no_evidence:number;duplicate_evidence:number;unmatched_codes:number;pending_documents:number;approved_documents:number;staff:Line[];zones:Line[]};
const cairo=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const startCycle=(day:string)=>{const [y,m,d]=day.split('-').map(Number);return new Date(Date.UTC(y,m-1-(d<26?1:0),26)).toISOString().slice(0,10);};
const dateClass='rounded-lg border border-[var(--dawaa-theme-border)] p-2 text-sm';
export default function InventoryManagerReport({branch,actor,mode='reports',onNavigate}:{branch:string;actor:string;mode?:'today'|'reports';onNavigate?:(view:'plan'|'review'|'reports')=>void}){
 const [from,setFrom]=useState(()=>mode==='today'?cairo():startCycle(cairo())),[to,setTo]=useState(cairo),[showExcluded,setShowExcluded]=useState(false);
 const valid=!!from&&!!to&&from<=to&&(Date.parse(to)-Date.parse(from))/864e5<=92;
 const query=useQuery({queryKey:['inventory-manager-report',actor,branch,from,to],enabled:valid,queryFn:async()=>{const {data,error}=await supabase.rpc('inventory_daily_manager_report_v1',{p_branch:branch,p_from:from,p_to:to});if(error)throw error;return data as Report;},staleTime:0});
 const d=query.data;
 const coverage=d&&d.assigned?Math.round(d.approved_evidence/d.assigned*100):null;
 const table=(rows:Line[],byStaff:boolean)=><div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead><tr>{[byStaff?'المسؤول عن التكليف':'نوع الصنف','مطلوب','دليل معتمد','بانتظار المراجعة','بلا دليل معتمد أو منتظر','التغطية'].map(x=><th className="p-2" key={x}>{x}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.staff_id||r.zone} className="border-t border-[var(--dawaa-theme-border)]"><td className="p-2 font-bold">{r.name||r.zone}</td><td>{r.assigned}</td><td>{r.approved_evidence}</td><td>{r.pending_evidence}</td><td>{r.assigned-r.approved_evidence-r.pending_evidence}</td><td>{r.assigned?Math.round(r.approved_evidence/r.assigned*100)+'%':'—'}</td></tr>)}</tbody></table></div>;
 return <Panel className="p-5 space-y-4">
 <SectionTitle title={mode==='today'?'ملخص اليوم':'أداء الفريق وتغطية الجرد'} subtitle={branch+' · '+(mode==='today'?'الأولوية للمهام والقرارات المطلوبة':'دورة 26–25 أو فترة تختارها')}/>
 {mode==='reports'?<div className="flex flex-wrap items-center gap-2"><button className={dateClass} onClick={()=>{setFrom(cairo());setTo(cairo());}}>اليوم</button><button className={dateClass} onClick={()=>{setFrom(startCycle(cairo()));setTo(cairo());}}>الدورة الحالية</button><label>من <input type="date" className={dateClass} value={from} onChange={e=>setFrom(e.target.value)}/></label><label>إلى <input type="date" className={dateClass} value={to} onChange={e=>setTo(e.target.value)}/></label><button className={dateClass} disabled={!valid} onClick={()=>void query.refetch()}>تحديث</button></div>:null}
 {!valid?<p role="alert">اختر فترة صحيحة لا تتجاوز 93 يومًا.</p>:query.isLoading?<p>جاري تحميل المؤشرات...</p>:query.isError?<div role="alert"><p>تعذر تحميل تقرير الجرد.</p><button className={dateClass} onClick={()=>void query.refetch()}>إعادة المحاولة</button></div>:d?<>
 <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
 <KpiCard title="مطلوب جرده" value={String(d.assigned)} subtitle="أصناف التكليفات المسجلة" icon={<ClipboardList className="h-5 w-5"/>}/>
 <KpiCard title="دليل معتمد" value={String(d.approved_evidence)} subtitle="صنف/يوم مطابق للتكليف" icon={<CheckCircle2 className="h-5 w-5"/>} tone="green"/>
 <KpiCard title="بانتظار المراجعة" value={String(d.pending_evidence)} subtitle={d.pending_documents+' مستند قيد المراجعة'} icon={<Clock3 className="h-5 w-5"/>} tone="amber"/>
 <KpiCard title="تغطية التكليفات" value={coverage===null?'—':coverage+'%'} subtitle="ليست نسبة تغطية المخزون كله" icon={<ChartNoAxesCombined className="h-5 w-5"/>}/>
 </div>
 <div className="rounded-2xl border border-[var(--dawaa-theme-border)] p-4">
 <div className="flex items-center gap-2"><AlertCircle className="h-5 w-5"/><h3 className="text-lg font-black">مطلوب منك</h3></div>
 <div className="mt-3 divide-y divide-[var(--dawaa-theme-border)]">
 {[
 {n:d.pending_documents,label:'مستندات بانتظار قرار',hint:'راجع الكميات والفروق واعتمد المستند',to:'review' as const},
 {n:d.unmatched_codes,label:'أصناف خارج التكليف',hint:'تحقق من تاريخ المستند والفرع',to:'review' as const},
 {n:d.duplicate_evidence,label:'أكثر من مستند لنفس التكليف',hint:'راجع التكرار قبل التقييم',to:'review' as const},
 {n:d.no_evidence,label:'تكليفات بلا دليل',hint:'راجع اكتمال رفع ملفات النتائج',to:'reports' as const},
 ].filter(r=>r.n>0).map(r=><div key={r.label} className="flex items-center justify-between gap-3 py-3"><div><p className="font-bold">{r.label} · {r.n}</p><p className="dawaa-caption text-xs">{r.hint}</p></div>{onNavigate?<button className={dateClass+' inline-flex items-center gap-1'} onClick={()=>onNavigate(r.to)}>فتح<ArrowLeft className="h-4 w-4"/></button>:null}</div>)}
 {!d.pending_documents&&!d.unmatched_codes&&!d.duplicate_evidence&&!d.no_evidence?<p className="py-3 text-sm dawaa-caption">{d.assigned?'لا توجد حالات معلقة ضمن المؤشرات الحالية.':'لا توجد تكليفات مسجلة حتى الآن؛ ابدأ بتجهيز خطة اليوم.'}</p>:null}
 </div>
 {mode==='today'&&onNavigate?<div className="mt-3 flex flex-wrap gap-2"><button className={dateClass+' bg-[var(--dawaa-theme-soft)] font-black'} onClick={()=>onNavigate('plan')}>{d.assigned?'فتح تكليفات اليوم':'تجهيز خطة اليوم'} <ArrowLeft className="inline h-4 w-4"/></button><button className={dateClass} onClick={()=>onNavigate('review')}>رفع ومراجعة النتائج</button><button className={dateClass} onClick={()=>onNavigate('reports')}>تقارير الدورة</button></div>:null}
 </div>
 <div className="space-y-2"><div className="flex flex-wrap justify-between"><strong>الفريق المتاح للتكليف الآن ({d.roster.filter(r=>r.eligible).length})</strong><button className={dateClass} onClick={()=>setShowExcluded(!showExcluded)}>{showExcluded?'إخفاء':'عرض'} المستبعدين ({d.roster.filter(r=>!r.eligible).length})</button></div><div className="grid gap-2 md:grid-cols-2">{d.roster.filter(r=>r.eligible||showExcluded).map(r=><div className="rounded-lg border border-[var(--dawaa-theme-border)] p-2" key={r.staff_account_id}><strong>{r.name}</strong><p className="text-xs dawaa-caption">{r.reason} · {r.hr_branch||'فرع غير محدد'}</p></div>)}</div><p className="text-xs dawaa-caption">أهلية التكليف ليست تأكيد حضور. النقل أو توقف الحساب يمنع التكليف الخاطئ؛ التغطية بين الفروع تحتاج سجل تغطية معتمد.</p></div>
 {mode==='reports'?<><details open><summary className="cursor-pointer font-bold">متابعة تكليفات المساعدين</summary>{d.staff.length?table(d.staff,true):<p className="text-sm dawaa-caption">لا توجد تكليفات خلال الفترة.</p>}<p className="text-xs dawaa-caption">المؤشر يربط الدليل بالصنف المكلف به، لا يثبت أن الموظف بنفسه نفذ الجرد. لا يحسب نقاطًا أو خصومات أو تقييمًا نهائيًا.</p></details>
 <details><summary className="cursor-pointer font-bold">التغطية حسب نوع الصنف</summary>{d.zones.length?table(d.zones,false):<p className="text-sm dawaa-caption">لا توجد بيانات تغطية لهذه الفترة.</p>}</details></>:null}
 </>:null}
 </Panel>;
}
