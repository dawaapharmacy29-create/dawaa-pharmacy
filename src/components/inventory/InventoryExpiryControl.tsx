import { useEffect,useMemo,useState } from 'react';
import { AlertTriangle,Download,Loader2,RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { loadProcurementExpiryControl, type ProcurementExpiryData, type ProcurementExpiryRow as Row, type ProcurementExpiryReturn as ReturnRow, type ProcurementExpiryCandidate as Candidate } from '@/lib/purchaseReview/workspaceApi';
import { download,exportSheets,type Col } from '@/lib/inventory/stock';
import InventoryExpiryRecovery from './InventoryExpiryRecovery';

type Data=ProcurementExpiryData;
type View='move'|'due'|'store'|'unknown'|'returns';
const num=(v:number|null|undefined)=>v==null?'—':Number(v).toLocaleString('ar-EG',{maximumFractionDigits:2});
const money=(v:number|null|undefined)=>v==null?'غير متاحة':num(v)+' ج';
const short=(b:string)=>b.replace('فرع ','');
const STATUS={overdue:'منتهي قبل اليوم',month:'ينتهي هذا الشهر',future:'صلاحية لاحقة',unknown:'بلا تاريخ'};
const RETURN_STATUS:Record<string,string>={pending:'معلق',under_review:'قيد المراجعة',approved:'معتمد للإرجاع',returned:'مسجل كمرتجع',rejected:'مرفوض'};
const PAGE=30;
export function useExpiryControl(day:string|undefined,branch:string,refresh:number){
  const [state,setState]=useState<{key:string;data?:Data;error?:string}>();
  const [retry,setRetry]=useState(0);
  const key=JSON.stringify([day,branch,refresh,retry]);
  useEffect(()=>{
    if(!day)return;
    let active=true;
    void (async()=>{
      try{
        const data=await loadProcurementExpiryControl(day,branch);
        if(active)setState({key,data});
      }catch(e){if(active)setState({key,error:e instanceof Error?e.message:String(e)});}
    })();
    return()=>{active=false;};
  },[day,branch,key]);
  return {data:state?.key===key?state.data:undefined,error:state?.key===key?state.error:undefined,retry:()=>setRetry(v=>v+1)};
}
export type ExpiryState=ReturnType<typeof useExpiryControl>;

export function ExpiryAlert({state,onOpen}:{state:ExpiryState;onOpen:()=>void}){
  const {data,error}=state;
  if(error)return <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs"><b>تعذر التحقق من تنبيه الإكسبير:</b> {error}<button type="button" className="btn-secondary ms-2 text-xs" onClick={state.retry}>إعادة المحاولة</button></div>;
  if(!data)return <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs opacity-75" role="status">جاري فحص الإكسبير الشهري…</div>;
  const overdue=data.summary.reduce((s,r)=>s+r.overdue_lines,0),month=data.summary.reduce((s,r)=>s+r.month_lines,0);
  return <div className={'rounded-xl border p-3 '+(overdue||month?'border-[var(--dawaa-status-warning-text)] bg-[var(--dawaa-status-warning-bg)]':'border-[var(--dawaa-theme-border)]')}>
    <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-start gap-2"><AlertTriangle size={19} className="shrink-0"/><div><b>تنبيه الإكسبير الشهري · {data.month.slice(0,7)}</b><div className="text-xs mt-1">{overdue||month?'مطلوب مراجعة ونقل الأصناف حسب مكانها الفعلي':'لا توجد سطور منتهية أو تنتهي هذا الشهر خارج مخزن الإكسبير في الرصيد المعروض'} · {data.day}{data.stale?' · الرصيد قديم؛ حدّث الملف':''}</div></div></div><button type="button" className="btn-secondary text-xs" onClick={onOpen}>فتح مركز الإكسبير</button></div>
    <div className="grid gap-2 mt-3 sm:grid-cols-2">{data.summary.map(s=><div key={s.branch} className="rounded-lg border border-[var(--dawaa-theme-border)] p-2 text-xs"><b>{s.branch}</b><div className="mt-1">منتهي خارج الإكسبير: {num(s.overdue_lines)} سطر · {money(s.overdue_cost)}</div><div>ينتهي هذا الشهر: {num(s.month_lines)} سطر · {money(s.month_cost)}</div></div>)}</div>
  </div>;
}
function matches(r:Row,q:string){return [r.code,r.name,r.store,r.branch,r.supplier,r.unit].join(' ').toLowerCase().includes(q);}
function sameQuery(r:ReturnRow|Candidate,q:string){return Object.values(r).filter(v=>typeof v==='string'||typeof v==='number').join(' ').toLowerCase().includes(q);}
const rowCols:Col<Row>[]=[
  {header:'الفرع',width:16,value:r=>r.branch},{header:'المكان الحالي',width:24,value:r=>r.store},{header:'المخزن المطلوب',width:24,value:r=>r.destination},
  {header:'كود الصنف',width:16,value:r=>r.code},{header:'اسم الصنف',width:45,value:r=>r.name},{header:'الوحدة',width:14,value:r=>r.unit},
  {header:'شهر / تاريخ الصلاحية المسجل',width:23,value:r=>r.expiry},{header:'نهاية الصلاحية المحتسبة',width:22,value:r=>r.expiry_end},{header:'حالة الصلاحية',width:22,value:r=>STATUS[r.expiry_status]},
  {header:'الكمية المسجلة بالمكان',width:22,value:r=>r.qty},{header:'تكلفة الكمية المسعرة',width:23,value:r=>r.known_cost},{header:'كمية بلا تكلفة',width:20,value:r=>r.unpriced_qty},
  {header:'المورد المسجل',width:26,value:r=>r.supplier},{header:'رصيد نفس الكود والتاريخ والوحدة بالإكسبير',width:27,value:r=>r.expiry_store_qty},
  {header:'كمية تم التحقق منها',width:22,value:()=>null},{header:'رقم إذن النقل / الملاحظة',width:28,value:()=>null},
];
const returnCols:Col<ReturnRow>[]=[
  {header:'الفرع',width:16,value:r=>r.branch},{header:'رقم المرتجع',width:20,value:r=>r.return_number},{header:'المورد',width:25,value:r=>r.supplier_name},{header:'الفاتورة',width:20,value:r=>r.invoice_number},
  {header:'السبب المسجل',width:30,value:r=>r.return_reason},{header:'الحالة',width:20,value:r=>RETURN_STATUS[r.status]??r.status},{header:'القيمة المسجلة (ليست استرداداً)',width:27,value:r=>r.total_returned_value},
  {header:'تاريخ التسجيل',width:24,value:r=>r.created_at},{header:'تاريخ الإرجاع المسجل',width:24,value:r=>r.returned_at},{header:'تفاصيل البنود',width:55,value:r=>JSON.stringify(r.items??[])},
];
const candidateCols:Col<Candidate>[]=[
  {header:'الفرع',width:16,value:r=>r.branch},{header:'المكان',width:24,value:r=>r.store},{header:'المورد',width:25,value:r=>r.supplier_name},{header:'مسلسل الفاتورة',width:19,value:r=>r.serial},{header:'فاتورة المورد',width:20,value:r=>r.supplier_invoice_no},
  {header:'التاريخ',width:16,value:r=>r.invoice_day},{header:'الكود',width:16,value:r=>r.code},{header:'الصنف',width:42,value:r=>r.name},{header:'الصلاحية المسجلة',width:20,value:r=>r.expiry},{header:'كمية مرتجعة بالفاتورة',width:23,value:r=>r.return_qty},
  {header:'سعر الشراء المسجل',width:22,value:r=>r.buy_price},{header:'قيمة تقديرية للكمية المرتجعة',width:26,value:r=>r.line_value},{header:'سبب المرتجع بعد المراجعة',width:25,value:()=>null},
];
export default function InventoryExpiryControl({state,q,access='owner'}:{state:ExpiryState;q:string;access?:'owner'|'delegated'|'read'}){
  const [view,setView]=useState<View>('move');
  const [location,setLocation]=useState('');
  const [period,setPeriod]=useState<'all'|'overdue'|'month'>('all');
  const [pageState,setPageState]=useState({key:'',page:1});
  const [exporting,setExporting]=useState(false);
  const data=state.data;
  const term=q.trim().toLowerCase();
  const base=useMemo(()=>data?.rows.filter(r=>matches(r,term))??[],[data,term]);
  const moved=base.filter(r=>r.store_kind!=='expiry'&&(r.expiry_status==='overdue'||r.expiry_status==='month'));
  const stored=base.filter(r=>r.store_kind==='expiry');
  const unknown=base.filter(r=>r.store_kind!=='expiry'&&r.expiry_status==='unknown');
  const horizonEnd=data?.horizon_end;
  const dueRows=base.filter(r=>r.expiry_status!=='unknown'&&!!r.expiry_end&&!!horizonEnd&&r.expiry_end<=horizonEnd);
  const dueSupplierTotals=Array.from(dueRows.reduce((map,r)=>{const k=JSON.stringify([r.branch,r.supplier||'مورد غير مسجل']);const item=map.get(k)??{branch:r.branch,supplier:r.supplier||'مورد غير مسجل',count:0,cost:0,unpriced:0};item.count++;item.cost+=r.known_cost;item.unpriced+=r.unpriced_qty;map.set(k,item);return map;},new Map<string,{branch:string;supplier:string;count:number;cost:number;unpriced:number}>()).values()).sort((a,b)=>a.branch.localeCompare(b.branch,'ar')||a.supplier.localeCompare(b.supplier,'ar'));
  const locationRows=view==='move'?moved:view==='due'?dueRows:view==='store'?stored:unknown;
  const rows=locationRows.filter(r=>(!location||r.store===location)&&(view!=='move'||period==='all'||r.expiry_status===period));
  const returns=data?.returns.filter(r=>sameQuery(r,term))??[];
  const candidates=data?.unclassified_invoice_returns.filter(r=>sameQuery(r,term))??[];
  const key=JSON.stringify([data?.day,view,term,location,period]);
  const page=pageState.key===key?pageState.page:1;
  const visible=rows.slice((page-1)*PAGE,page*PAGE);
  async function exportFile(all:boolean){
    if(!data||exporting)return;
    setExporting(true);
    try{
      const sheets:Array<{name:string;rows:unknown[];cols:Col<never>[]}>= [];
      for(const b of data.summary){
        if(all||view==='move')sheets.push({name:short(b.branch)+' - مطلوب النقل',rows:(all?moved:rows).filter(r=>r.branch===b.branch),cols:rowCols as Col<never>[]});
        if(all||view==='store')sheets.push({name:short(b.branch)+' - مخزن الإكسبير',rows:(all?stored:rows).filter(r=>r.branch===b.branch),cols:rowCols as Col<never>[]});
        if(all||view==='unknown')sheets.push({name:short(b.branch)+' - بلا تاريخ',rows:(all?unknown:rows).filter(r=>r.branch===b.branch),cols:rowCols as Col<never>[]});
      }
      if(all||view==='due')sheets.push({name:'إكسبير للموردين',rows:all?dueRows:rows,cols:rowCols as Col<never>[]});
      if(all||view==='returns'){sheets.push({name:'مرتجعات إكسبير مسجلة',rows:returns,cols:returnCols as Col<never>[]},{name:'سطور مرتجع خام',rows:candidates,cols:candidateCols as Col<never>[]});}
      download(await exportSheets(sheets,'مراجعة الإكسبير · '+data.day+' · '+(all?'كل القوائم':'القائمة المحددة')+' · حسب نطاق الفرع والبحث. أول يوم في تاريخ الشهر يُفسر كنهاية الشهر طبقاً لتمثيل الملف. راجع العبوة فعلياً. النقل والاسترداد غير مؤكدين من الرصيد وحده.'),'متابعة-الإكسبير-'+data.day+'.xlsx');
      toast.success('تم تصدير ملف متابعة الإكسبير');
    }catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setExporting(false);}
  }
  if(state.error)return <div className="p-3 text-sm">{state.error}<button className="btn-secondary ms-2" onClick={state.retry}><RefreshCw size={14}/> إعادة المحاولة</button></div>;
  if(!data)return <div role="status" className="p-6 flex items-center gap-2"><Loader2 className="animate-spin"/> جاري فحص الإكسبير</div>;
  return <div className="space-y-4">
    <p className="text-xs opacity-80">الرصيد بتاريخ {data.day} · شهر {data.month.slice(0,7)}. تاريخ أول الشهر يمثل شهر الصلاحية في الملف ويُحتسب حتى نهايته؛ راجع العبوة فعليًا. المنتهي أو الذي تنتهي صلاحيته حتى {data.horizon_end} يظهر في «للإرجاع للمورد» من الفروع ومخزن الإكسبير. النقل للمخزن مراجعة فقط، ولا يثبت قبول المورد أو رد القيمة.</p>
    <div className="grid gap-2 sm:grid-cols-2">{data.summary.map(s=><div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-2" key={s.branch}><b>{s.branch}</b><div className="grid grid-cols-2 gap-2 text-xs"><div>مطلوب التعامل معه<b className="block text-lg">{money(s.overdue_cost+s.month_cost)}</b>{num(s.overdue_lines+s.month_lines)} سطر</div><div>كل الموجود بمخزن الإكسبير<b className="block text-lg">{money(s.store_cost)}</b>{num(s.store_lines)} سطر</div><div>منتهي بالمخزن {money(s.store_overdue_cost)}</div><div>شهر حالي بالمخزن {money(s.store_month_cost)}</div><div>بلا تاريخ خارج المخزن {num(s.unknown_lines)}</div><div>سطور بلا تكلفة {num(s.unpriced_lines)}</div><div>للمراجعة والإرجاع حتى {data.horizon_end}<b className="block text-lg">{money(data.rows.filter(r=>r.branch===s.branch&&r.expiry_status!=='unknown'&&!!r.expiry_end&&r.expiry_end<=data.horizon_end).reduce((sum,r)=>sum+r.known_cost,0))}</b>{num(data.rows.filter(r=>r.branch===s.branch&&r.expiry_status!=='unknown'&&!!r.expiry_end&&r.expiry_end<=data.horizon_end).length)} سطر</div><div>ينتهي خلال الأربع شهور القادمة<b className="block">{num(s.upcoming_lines+s.store_upcoming_lines)} سطر · {money(s.upcoming_cost+s.store_upcoming_cost)}</b></div></div></div>)}</div>
    <div className="flex flex-wrap gap-2 items-center">{([['move','مطلوب النقل',moved.length],['due','للإرجاع للمورد',dueRows.length],['store','داخل مخزن الإكسبير',stored.length],['unknown','صلاحية غير مسجلة',unknown.length],['returns','متابعة المرتجعات',returns.length+candidates.length]] as const).map(([v,label,count])=><button key={v} type="button" aria-pressed={view===v} className={'rounded-lg border px-3 py-2 text-xs font-bold '+(view===v?'bg-[var(--dawaa-theme-primary)] text-white':'border-[var(--dawaa-theme-border)]')} onClick={()=>{setView(v);setLocation('');setPeriod('all');}}>{label} · {num(count)}</button>)}
      <button type="button" className="btn-secondary inline-flex items-center gap-1 text-xs" disabled={exporting} onClick={()=>void exportFile(false)}><Download size={15}/> إكسيل القائمة</button><button type="button" className="btn-secondary text-xs" disabled={exporting} onClick={()=>void exportFile(true)}>إكسيل كل القوائم</button>
    </div>
    {view==='due'&&<div className="space-y-3"><div className="rounded-xl border p-3 text-xs">القائمة تشمل كل ما انتهت صلاحيته بالفعل، وكل ما تنتهي صلاحيته حتى {data.horizon_end} من الفروع ومخزن الإكسبير. التكلفة من ملف الرصيد للمراجعة وتجهيز المرتجع، ولا تعني أن المورد استلم الصنف أو رد قيمته.</div>
      {dueSupplierTotals.length>0&&<details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-bold">تجميع الأصناف حسب المورد والفرع · {num(dueSupplierTotals.length)}</summary><div className="mt-2 space-y-2">{dueSupplierTotals.map(s=><div key={s.branch+'|'+s.supplier} className="border-t pt-2 text-xs"><b>{s.branch} · {s.supplier}</b><div>{num(s.count)} سطر · تكلفة مسجلة {money(s.cost)}{s.unpriced>0?' · كمية بلا تكلفة '+num(s.unpriced):''}</div></div>)}</div></details>}</div>}
    {view==='returns'?<div className="space-y-3">
      {access!=='read'&&<InventoryExpiryRecovery delegated={access==='delegated'} branch={data.summary.length===1?data.summary[0].branch:''} initialMonth={data.month} q={q}/>}
      <div className="rounded-xl border p-3 text-xs"><b>المرتجعات المسجلة بسبب الإكسبير</b> · {num(returns.length)} مستند. قيمة المرتجع لا تعني استردادًا ماليًا. هذه قائمة المصدر؛ المستندات الرسمية التي تم إرجاعها تظهر أيضًا للمراجعة في سجل الاسترداد الموحد أعلاه، ولا تدخل القيمة مرتين تلقائيًا.</div>
      {returns.length===0&&<p className="text-xs">لا توجد مستندات إكسبير مسجلة في نطاق المتابعة الحالي.</p>}
      {returns.map(r=><details key={r.id} className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-bold">{r.branch} · {r.return_number} · {r.supplier_name||'مورد غير مسجل'} · {RETURN_STATUS[r.status]??r.status} · {money(r.total_returned_value)}</summary><div className="mt-2 text-xs">فاتورة {r.invoice_number||'—'} · {r.return_reason||'—'} · تاريخ الإرجاع {r.returned_at||'—'}</div><pre className="mt-2 whitespace-pre-wrap break-all text-xs">{JSON.stringify(r.items??[],null,2)}</pre></details>)}
      <div className="rounded-xl border p-3 text-xs"><b>سطور المرتجع الخام بفواتير الشهر (قبل/بعد التصنيف)</b> · {num(candidates.length)} سطر. لا تُضاف لقيمة الإكسبير أو الاسترداد تلقائيًا.</div>
      <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr>{['الصنف','الفرع والمكان','المورد','الفاتورة','التاريخ','الكمية','القيمة التقديرية'].map(h=><th key={h} className="p-2 text-right">{h}</th>)}</tr></thead><tbody>{candidates.map(r=><tr key={r.store+'|'+r.serial+'|'+r.line_no} className="border-t border-[var(--dawaa-theme-border)]"><td className="p-2">{r.name} · {r.code}</td><td className="p-2">{r.branch} · {r.store}</td><td className="p-2">{r.supplier_name||'—'}</td><td className="p-2">{r.serial} · {r.supplier_invoice_no||'—'}</td><td className="p-2">{r.invoice_day}</td><td className="p-2">{num(r.return_qty)}</td><td className="p-2">{money(r.line_value)}</td></tr>)}</tbody></table></div>
    </div>:<>
      <div className="flex flex-wrap items-center gap-2 text-xs"><label>المكان الحالي <select className="input-field !w-auto" value={location} onChange={e=>setLocation(e.target.value)}><option value="">كل الأماكن</option>{Array.from(new Set(locationRows.map(r=>r.store))).sort().map(s=><option key={s}>{s}</option>)}</select></label>{view==='move'&&<label>الصلاحية <select className="input-field !w-auto" value={period} onChange={e=>setPeriod(e.target.value as typeof period)}><option value="all">المنتهي والشهر الحالي</option><option value="overdue">المنتهي بالفعل</option><option value="month">ينتهي هذا الشهر</option></select></label>}<b>{num(rows.length)} سطر · {money(rows.reduce((s,r)=>s+r.known_cost,0))} تكلفة مسجلة</b></div>
      {!rows.length&&<div className="p-5 text-xs text-center">لا توجد نتائج في النطاق المحدد.</div>}
      <div className="space-y-2">{visible.map((r,i)=><article key={r.branch+'|'+r.store+'|'+r.code+'|'+r.expiry+'|'+r.unit+'|'+r.supplier+'|'+i} className="rounded-xl border border-[var(--dawaa-theme-border)] p-3"><div className="flex flex-wrap justify-between gap-2"><div><b dir="auto">{r.name||r.code}</b><div className="text-xs opacity-75">{r.code} · {r.unit||'وحدة غير مسجلة'} · {STATUS[r.expiry_status]}</div></div><div className="font-black">{num(r.qty)} · {money(r.known_cost)}</div></div><div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs"><div>المكان الحالي<b className="block">{r.store}</b></div><div>{view==='move'?'النقل المطلوب إلى':view==='due'?'حالة الإكسبير':'المخزن المخصص'}<b className="block">{view==='due'?(r.store_kind==='expiry'?'موجود بالفعل في مخزن الإكسبير':'خارج مخزن الإكسبير · راجع النقل قبل التسليم'):r.destination}</b></div><div>الصلاحية المسجلة<b className="block">{r.expiry?(r.expiry.endsWith('-01')?r.expiry.slice(0,7):r.expiry):'غير مسجلة'}</b></div><div>المورد<b className="block">{r.supplier||'غير مسجل'}</b></div></div>{view==='move'&&<p className="mt-2 text-xs opacity-80">رصيد نفس الكود والتاريخ والوحدة داخل الإكسبير: {num(r.expiry_store_qty)} (لا يثبت أن الكمية الحالية نُقلت). راجع الكمية والعبوة ثم نفذ إذن النقل في B-Connect.</p>}{r.unpriced_qty>0&&<p className="text-xs">كمية بلا تكلفة: {num(r.unpriced_qty)}</p>}</article>)}</div>
      <div className="flex justify-between items-center"><button className="btn-secondary text-xs" disabled={page<=1} onClick={()=>setPageState({key,page:page-1})}>السابق</button><span className="text-xs">صفحة {num(page)} من {num(Math.max(1,Math.ceil(rows.length/PAGE)))}</span><button className="btn-secondary text-xs" disabled={page*PAGE>=rows.length} onClick={()=>setPageState({key,page:page+1})}>التالي</button></div>
    </>}
  </div>;
}
