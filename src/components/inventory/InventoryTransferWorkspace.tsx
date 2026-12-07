import { useEffect,useState } from 'react';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/supabaseClient';
import { download,exportSheets,type Col } from '@/lib/inventory/stock';

type View='recommended'|'review'|'surplus';
type Lot={store:string;expiry:string;available:number;qty:number;unit:string|null};
type TransferRow={
  code:string;name:string|null;unit:string|null;source_branch:string;target_branch:string;
  source_qty:number;source_main:number;source_doctor:number;source_usable:number;source_safe:number;
  source_q7:number;source_q30:number;source_q90:number;source_reserve:number;source_expiry:string|null;
  source_near:number;source_undated:number;source_expired:number;source_requests:number;
  target_qty:number;target_main:number;target_doctor:number;target_usable:number;target_q7:number;target_q30:number;target_q90:number;
  target_week_need:number;target_expiry:string|null;target_near:number;target_undated:number;target_expired:number;target_requests:number;
  excess:number;safe_excess:number;shortage:number;suggested_qty:number;reason:string|null;lots:Lot[];
};
type Direction={source_branch:string;target_branch:string;recommended:number;units:number;surplus:number};
type Result={day:string;complete:true;total:number;stats:{recommended:number;review:number;surplus:number;units:number};directions:Direction[];rows:TransferRow[]};
const LABEL:Record<View,string>={recommended:'تحويلات مقترحة',review:'احتياج يحتاج مراجعة',surplus:'فائض الفروع'};
const PAGE=30;
const num=(v:number|null|undefined)=>v==null?'—':Number(v).toLocaleString('ar-EG',{maximumFractionDigits:2});
const short=(v:string)=>v.replace('فرع ','');
const date=(s:string|null)=>s?s.split('-').reverse().join('/'):'غير مسجل';
const route=(r:{source_branch:string;target_branch:string})=>'من '+short(r.source_branch)+' إلى '+short(r.target_branch);
const weekly=(q:number)=>q*7/30;
async function load(day:string,view:View,source:string,q:string,offset:number,limit:number):Promise<Result>{
  const {data,error}=await supabase.rpc('dawaa_inventory_transfer_list_v1',{p_expected_day:day,p_view:view,p_source:source||null,p_query:q,p_offset:offset,p_limit:limit});
  if(error)throw new Error(error.message.includes('inventory_snapshot_changed')?'تم رفع رصيد أحدث؛ حدّث الصفحة':error.message);
  if(!data||data.complete!==true||data.day!==day||!Array.isArray(data.rows)||!Array.isArray(data.directions)||!data.stats)throw new Error('لا يوجد ملف تشغيلات حديث مطابق للرصيد. ارفع ملف B-Connect بالتواريخ ثم أعد التحميل.');
  return data as Result;
}

function Metric({label,value}:{label:string;value:string|number}){
  return <div className="min-w-0"><div className="text-[11px] opacity-75">{label}</div><div className="font-black tabular-nums text-sm">{typeof value==='number'?num(value):value}</div></div>;
}
function Side({row,source}:{row:TransferRow;source:boolean}){
  const r=row;
  const name=source?r.source_branch:r.target_branch;
  const qty=source?r.source_qty:r.target_qty;
  const main=source?r.source_main:r.target_main;
  const doctor=source?r.source_doctor:r.target_doctor;
  const q30=source?r.source_q30:r.target_q30;
  const q7=source?r.source_q7:r.target_q7;
  const expiry=source?r.source_expiry:r.target_expiry;
  const near=source?r.source_near:r.target_near;
  const undated=source?r.source_undated:r.target_undated;
  const expired=source?r.source_expired:r.target_expired;
  return <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-2">
    <div className="flex items-center justify-between gap-2"><b>{source?'المرسل':'المستلم'} · {short(name)}</b><span className="font-black text-lg">{num(qty)}</span></div>
    <div className="text-xs opacity-75">رصيد صيدلية {num(main)} · مخزن الدكتور {num(doctor)}</div>
    <div className="grid grid-cols-2 gap-2">
      <Metric label="بيع آخر ٧ أيام" value={q7}/><Metric label="متوسط بيع أسبوعي (٣٠ يوم)" value={weekly(q30)}/>
      <Metric label={source?'احتياطي ١٤ يوم':'احتياج أسبوعي مستهدف'} value={source?r.source_reserve:r.target_week_need}/>
      <Metric label={source?'فائض صالح بعد الاحتياطي':'ناقص لتغطية الأسبوع'} value={source?r.safe_excess:r.shortage}/>
      <Metric label="أقرب صلاحية غير منتهية" value={date(expiry)}/>
      <Metric label="الرصيد المسجل بعد التحويل" value={qty+(source?-r.suggested_qty:r.suggested_qty)}/>
    </div>
    {(near>0||undated>0||expired>0)&&<p className="text-xs opacity-80">قريب من الانتهاء {num(near)} · بلا تاريخ {num(undated)} · منتهي {num(expired)}</p>}
  </div>;
}

export default function InventoryTransferWorkspace({day,branch,q}:{day:string;branch:string;q:string}){
  const [view,setView]=useState<View>('recommended');
  const [source,setSource]=useState(branch);
  const [pageState,setPageState]=useState({scope:'',page:1});
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<{key:string;data?:Result;error?:string}>();
  const [exporting,setExporting]=useState(false);
  const scope=JSON.stringify([day,view,source,q.trim(),retry]);
  const page=pageState.scope===scope?pageState.page:1;
  const key=JSON.stringify([scope,page]);
  const current=result?.key===key?result:undefined;
  const data=current?.data;
  useEffect(()=>{
    let cancelled=false;
    const timer=setTimeout(()=>{void load(day,view,source,q,(page-1)*PAGE,PAGE).then(data=>{if(!cancelled)setResult({key,data});}).catch(e=>{if(!cancelled)setResult({key,error:e instanceof Error?e.message:String(e)});});},250);
    return()=>{cancelled=true;clearTimeout(timer);};
  },[day,view,source,q,page,key]);
  async function exportAll(){
    if(!data||exporting)return;
    setExporting(true);
    try{
      const full=await load(day,view,source,q,0,10000);
      if(full.rows.length!==full.total)throw new Error('عدد النتائج أكبر من حد التصدير؛ اختار فرع مرسل أو بحث أضيق.');
      const cols:Col<TransferRow>[]=[
        {header:'كود الصنف',width:15,value:r=>r.code},{header:'اسم الصنف',width:42,value:r=>r.name},{header:'الوحدة',width:14,value:r=>r.unit},
        {header:'من فرع',width:16,value:r=>r.source_branch},{header:'إلى فرع',width:16,value:r=>r.target_branch},
        {header:'كمية التحويل المقترحة',width:20,value:r=>r.suggested_qty},{header:'الكمية المعتمدة',width:19,value:()=>null},
        {header:'رصيد المرسل',width:16,value:r=>r.source_qty},{header:'صيدلية المرسل',width:16,value:r=>r.source_main},{header:'مخزن المرسل',width:16,value:r=>r.source_doctor},
        {header:'بيع المرسل 7 أيام',width:18,value:r=>r.source_q7},{header:'بيع المرسل 30 يوم',width:18,value:r=>r.source_q30},{header:'متوسط أسبوعي للمرسل',width:20,value:r=>weekly(r.source_q30)},
        {header:'احتياطي المرسل 14 يوم',width:20,value:r=>r.source_reserve},{header:'فائض المرسل النظري',width:19,value:r=>r.excess},{header:'فائض صالح مؤكد',width:19,value:r=>r.safe_excess},
        {header:'أقرب صلاحية المرسل',width:20,value:r=>r.source_expiry},{header:'منتهي في المرسل',width:18,value:r=>r.source_expired},{header:'قريب من الانتهاء في المرسل',width:23,value:r=>r.source_near},{header:'بلا تاريخ في المرسل',width:19,value:r=>r.source_undated},
        {header:'رصيد المستلم',width:16,value:r=>r.target_qty},{header:'صيدلية المستلم',width:16,value:r=>r.target_main},{header:'مخزن المستلم',width:16,value:r=>r.target_doctor},
        {header:'بيع المستلم 7 أيام',width:18,value:r=>r.target_q7},{header:'بيع المستلم 30 يوم',width:18,value:r=>r.target_q30},{header:'متوسط أسبوعي للمستلم',width:20,value:r=>weekly(r.target_q30)},
        {header:'احتياج المستلم أسبوع',width:20,value:r=>r.target_week_need},{header:'عجز الأسبوع',width:16,value:r=>r.shortage},{header:'أقرب صلاحية المستلم',width:20,value:r=>r.target_expiry},
        {header:'منتهي في المستلم',width:18,value:r=>r.target_expired},{header:'قريب من الانتهاء في المستلم',width:23,value:r=>r.target_near},{header:'بلا تاريخ في المستلم',width:19,value:r=>r.target_undated},
        {header:'رصيد المرسل بعد النقل',width:20,value:r=>r.source_qty-r.suggested_qty},{header:'رصيد المستلم بعد النقل',width:20,value:r=>r.target_qty+r.suggested_qty},
        {header:'طلبات المرسل',width:16,value:r=>r.source_requests},{header:'طلبات المستلم',width:16,value:r=>r.target_requests},
        {header:'سبب القرار',width:45,value:r=>r.reason??'تحويل مقترح من فائض صالح لتغطية أسبوع'},
        {header:'تشغيلات النقل (المكان والتاريخ والكمية)',width:65,value:r=>r.lots.map(l=>l.store+' | '+l.expiry+' | '+l.qty).join(' ؛ ')}
      ];
      const sheets: Array<{name:string;rows:unknown[];cols:Col<never>[]}> = full.directions.filter(d=>!source||source===d.source_branch).map(d=>({name:short(d.source_branch)+' إلى '+short(d.target_branch),rows:full.rows.filter(r=>r.source_branch===d.source_branch),cols:cols as Col<never>[]}));
      const lots=full.rows.flatMap(r=>r.lots.map(l=>({...l,code:r.code,name:r.name,source:r.source_branch,target:r.target_branch})));
      type ExportLot=typeof lots[number];
      const lc:Col<ExportLot>[]=[{header:'الكود',width:15,value:r=>r.code},{header:'الصنف',width:42,value:r=>r.name},{header:'من فرع',width:16,value:r=>r.source},{header:'المصدر الفعلي',width:24,value:r=>r.store},{header:'إلى فرع',width:16,value:r=>r.target},{header:'الصلاحية',width:16,value:r=>r.expiry},{header:'رصيد التشغيله',width:17,value:r=>r.available},{header:'الكمية المقترحة',width:18,value:r=>r.qty},{header:'الوحدة',width:15,value:r=>r.unit}];
      if(lots.length)sheets.push({name:'تشغيلات التحويل',rows:lots,cols:lc as Col<never>[]});
      download(await exportSheets(sheets,'مراجعة '+LABEL[view]+' · '+day+' · احتياطي المرسل 14 يوم، احتياج المستلم 7 أيام، صلاحية مقترحة 90 يوم فأكثر. لا تنفيذ تلقائي.'),'مراجعة-التحويلات-'+day+'.xlsx');
      toast.success('تم تصدير '+num(full.total)+' سطر حسب النطاق المحدد');
    }catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setExporting(false);}
  }
  return <div className="space-y-4">
    <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3">
      <h3 className="font-black">مركز التحويلات والفائض بين الفروع</h3>
      <p className="mt-1 text-xs opacity-75">رصيد {day} · احتياج المستلم أسبوع، احتياطي المرسل أسبوعان. التحويل المقترح من التشغيلات ذات تاريخ مؤكد لا يقل عن ٩٠ يومًا. الكميات للمراجعة الفعلية فقط، ولا يتم تسجيل أي نقل تلقائيًا.</p>
      <p className="mt-1 text-xs opacity-75">متوسط الأسبوع = بيع آخر ٣٠ يوم × ٧ ÷ ٣٠، والاحتياج المستهدف يراعي البيع خلال ٣٠ و٩٠ يومًا. الإكسبير مستبعد. القريب أو بلا تاريخ يظهر للتنبيه وليس ضمن فائض التحويل الصالح.</p>
    </div>
    {data&&<div className="grid gap-2 sm:grid-cols-2">{data.directions.map(d=><button key={d.source_branch} type="button" aria-pressed={source===d.source_branch} onClick={()=>{setSource(source===d.source_branch?'':d.source_branch);setView('recommended');}} className={'rounded-xl border p-3 text-right '+(source===d.source_branch?'border-[var(--dawaa-theme-primary)]':'border-[var(--dawaa-theme-border)]')}><div className="font-black">{route(d)}</div><div className="mt-2 grid grid-cols-2 gap-2"><Metric label="تحويلات مقترحة" value={d.recommended}/><Metric label="أصناف بها فائض" value={d.surplus}/></div></button>)}</div>}
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="قوائم التحويل">
      {(Object.keys(LABEL) as View[]).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)} className={'rounded-lg border px-3 py-2 text-xs font-bold '+(view===v?'bg-[var(--dawaa-theme-primary)] text-white border-[var(--dawaa-theme-primary)]':'border-[var(--dawaa-theme-border)]')}>{LABEL[v]} {data?'· '+num(data.stats[v]):''}</button>)}
      <label className="flex items-center gap-2 text-xs font-bold">الفرع المرسل<select className="input-field !w-auto" value={source} onChange={e=>setSource(e.target.value)}><option value="">الاتجاهين</option><option value="فرع شكري">شكري إلى الشامي</option><option value="فرع الشامي">الشامي إلى شكري</option></select></label>
      <button className="btn-secondary inline-flex items-center gap-1 text-xs" disabled={!data||!data.total||exporting} onClick={()=>void exportAll()}>{exporting?<Loader2 size={15} className="animate-spin"/>:<Download size={15}/>} إكسيل القائمة ({data?num(data.total):'—'})</button>
    </div>
    {!current?<div role="status" className="flex items-center justify-center gap-2 p-8"><Loader2 className="animate-spin" size={18}/> جاري حساب التحويلات والفائض</div>:current.error?<div className="rounded-xl border p-4 text-sm">{current.error}<button type="button" onClick={()=>setRetry(v=>v+1)} className="btn-secondary ms-2"><RefreshCw size={14}/> إعادة المحاولة</button></div>:data&&<>
      <div className="text-xs font-bold">{LABEL[view]} · {num(data.total)} سطر · {source?route({source_branch:source,target_branch:source==='فرع شكري'?'فرع الشامي':'فرع شكري'}):'الاتجاهين'} {q?'· نتائج البحث':''}</div>
      {!data.rows.length&&<div className="p-6 text-center text-sm opacity-75">لا توجد نتائج في هذا النطاق.</div>}
      {data.rows.map(r=><article key={r.source_branch+'|'+r.code} className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-black break-words" dir="auto">{r.name||r.code}</h4><div className="text-xs opacity-75">{r.code} · {r.unit||'وحدة غير مؤكدة'}</div><div className="mt-1 text-sm font-black">{route(r)}</div></div><div className="text-right"><div className="text-xs opacity-75">الكمية المقترح نقلها</div><div className={'text-2xl font-black '+(r.suggested_qty>0?'text-[var(--dawaa-status-success-text)]':'')}>{num(r.suggested_qty)}</div></div></div>
        <div className="grid gap-2 md:grid-cols-2"><Side row={r} source/><Side row={r} source={false}/></div>
        {r.lots.length>0?<div className="rounded-lg bg-[var(--dawaa-theme-soft)] p-3"><b className="text-xs">المصدر الفعلي والتشغيلات المقترحة (الأقرب صلاحية أولًا)</b>{r.lots.map((l,i)=><div key={l.store+'|'+l.expiry+'|'+i} className="mt-2 flex flex-wrap justify-between gap-2 border-t border-[var(--dawaa-theme-border)] pt-2 text-xs"><b>{l.store}</b><span>صلاحية {date(l.expiry)}</span><span>رصيد {num(l.available)} · نقل {num(l.qty)}</span></div>)}</div>:<div className="text-xs opacity-80">{r.reason||'لا توجد تشغيلات مقترحة للنقل'}</div>}
        {view==='surplus'&&<p className="text-xs font-bold">الفائض النظري: {num(r.excess)} · الفائض المؤكد بعد الاحتياطي والصلاحية: {num(r.safe_excess)}. الفائض لا يعني أن الفرع الآخر يحتاجه.</p>}
      </article>)}
      <div className="flex justify-between items-center"><button type="button" className="btn-secondary text-xs" disabled={page<=1} onClick={()=>setPageState({scope,page:page-1})}>السابق</button><span className="text-xs">صفحة {num(page)} من {num(Math.max(1,Math.ceil(data.total/PAGE)))}</span><button type="button" className="btn-secondary text-xs" disabled={page*PAGE>=data.total} onClick={()=>setPageState({scope,page:page+1})}>التالي</button></div>
    </>}
  </div>;
}
