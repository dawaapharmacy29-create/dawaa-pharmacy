import { useEffect,useState } from 'react';
import { Download, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/supabaseClient';
import { BRANCH_OWNER,download,exportSheets,type Col } from '@/lib/inventory/stock';

type View='recommended'|'review'|'surplus';
type Lot={store:string;store_kind:'doctor'|'main';expiry:string;available:number;qty:number;unit:string|null};
type TransferRow={
  code:string;name:string|null;unit:string|null;source_branch:string;target_branch:string;
  source_qty:number;source_main:number;source_doctor:number;source_usable:number;source_safe:number;
  source_doctor_transfer:number;source_main_transfer:number;
  source_q7:number;source_q30:number;source_q90:number;source_reserve:number;source_expiry:string|null;
  source_near:number;source_undated:number;source_expired:number;source_requests:number;
  target_qty:number;target_main:number;target_doctor:number;target_usable:number;target_q7:number;target_q30:number;target_q90:number;
  target_week_need:number;target_expiry:string|null;target_near:number;target_undated:number;target_expired:number;target_requests:number;
  excess:number;safe_excess:number;shortage:number;suggested_qty:number;reason:string|null;lots:Lot[];
};
type Direction={source_branch:string;target_branch:string;recommended:number;units:number;surplus:number};
type Result={day:string;complete:true;source_policy:'warehouse_first_v1';total:number;stats:{recommended:number;review:number;surplus:number;units:number};directions:Direction[];rows:TransferRow[]};
const LABEL:Record<View,string>={recommended:'تحويلات مقترحة',review:'احتياج يحتاج مراجعة',surplus:'فائض الفروع'};
const PAGE=30;
const num=(v:number|null|undefined)=>v==null?'—':Number(v).toLocaleString('ar-EG',{maximumFractionDigits:2});
const short=(v:string)=>v.replace('فرع ','');
const pharmacy=(branch:string)=>'صيدلية '+short(branch);
const warehouse=(branch:string)=>'مخزن '+(BRANCH_OWNER[branch]||short(branch));
const location=(branch:string,kind:Lot['store_kind'])=>kind==='doctor'?warehouse(branch):pharmacy(branch);
const date=(s:string|null)=>s?s.split('-').reverse().join('/'):'غير مسجل';
const route=(r:{source_branch:string;target_branch:string})=>'من '+short(r.source_branch)+' إلى '+short(r.target_branch);
const weekly=(q:number)=>q*7/30;
async function load(day:string,view:View,source:string,q:string,offset:number,limit:number):Promise<Result>{
  const {data,error}=await supabase.rpc('dawaa_inventory_transfer_list_v1',{p_expected_day:day,p_view:view,p_source:source||null,p_query:q,p_offset:offset,p_limit:limit});
  if(error)throw new Error(error.message.includes('inventory_snapshot_changed')?'تم رفع رصيد أحدث؛ حدّث الصفحة':error.message);
  if(!data||data.complete!==true||data.day!==day||!Array.isArray(data.rows)||!Array.isArray(data.directions)||!data.stats)throw new Error('لا يوجد ملف تشغيلات حديث مطابق للرصيد. ارفع ملف B-Connect بالتواريخ ثم أعد التحميل.');
  if(data.source_policy!=='warehouse_first_v1')throw new Error('تحديث أولوية المخزن غير متاح بعد. أعد المحاولة بعد تحديث قاعدة البيانات.');
  return data as Result;
}

function Metric({label,value}:{label:string;value:string|number}){
  return <div className="min-w-0"><div className="text-[11px] opacity-75">{label}</div><div className="font-black tabular-nums text-sm">{typeof value==='number'?num(value):value}</div></div>;
}
function Side({row,source,transferQty}:{row:TransferRow;source:boolean;transferQty:number}){
  const r=row;
  const branch=source?r.source_branch:r.target_branch;
  const qty=source?r.source_qty:r.target_qty;
  const main=source?r.source_main:r.target_main;
  const doctor=source?r.source_doctor:r.target_doctor;
  const doctorMove=transferQty>0?r.source_doctor_transfer:0;
  const pharmacyMove=transferQty>0?r.source_main_transfer:0;
  const mainAfter=source?main-pharmacyMove:main+transferQty;
  const doctorAfter=source?doctor-doctorMove:doctor;
  const totalAfter=source?qty-transferQty:qty+transferQty;
  return <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <b>{source?'الفرع المرسل':'الفرع المستلم'} · {short(branch)}</b>
      <span className="text-xs opacity-75">الرصيد الحالي {num(qty)} · بعد التحويل {num(totalAfter)}</span>
    </div>
    <div className="rounded-lg bg-[var(--dawaa-theme-soft)] p-2">
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-2 text-xs">
        <span className="opacity-75">مكان التخزين</span><span className="opacity-75">حاليًا</span><span className="opacity-75">بعد التحويل</span>
        <b>{pharmacy(branch)}</b><span className="tabular-nums">{num(main)}</span><b className="tabular-nums">{num(mainAfter)}</b>
        <b>{warehouse(branch)}</b><span className="tabular-nums">{num(doctor)}</span><b className="tabular-nums">{num(doctorAfter)}</b>
        <b className="border-t pt-2">إجمالي الفرع</b><span className="border-t pt-2 tabular-nums">{num(qty)}</span><b className="border-t pt-2 tabular-nums">{num(totalAfter)}</b>
      </div>
    </div>
    <details className="rounded-lg border border-[var(--dawaa-theme-border)] px-3 py-2">
      <summary className="cursor-pointer text-xs font-bold">تفاصيل البيع والصلاحية والاحتياطي</summary>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Metric label="بيع آخر ٧ أيام" value={source?r.source_q7:r.target_q7}/>
        <Metric label="بيع آخر ٣٠ يوم" value={source?r.source_q30:r.target_q30}/>
        <Metric label={source?'احتياطي المرسل ١٤ يوم':'احتياج المستلم لأسبوع'} value={source?r.source_reserve:r.target_week_need}/>
        <Metric label={source?'فائض صالح بعد الاحتياطي':'العجز عن احتياج الأسبوع'} value={source?r.safe_excess:r.shortage}/>
        <Metric label={source?'رصيد بصلاحية ٩٠ يوم فأكثر':'رصيد صالح أو بلا تاريخ'} value={source?r.source_safe:r.target_usable}/>
        <Metric label="أقرب صلاحية غير منتهية" value={date(source?r.source_expiry:r.target_expiry)}/>
      </div>
      {((source?r.source_near:r.target_near)>0||(source?r.source_undated:r.target_undated)>0||(source?r.source_expired:r.target_expired)>0)&&
        <p className="mt-3 text-xs opacity-80">قريب من الانتهاء {num(source?r.source_near:r.target_near)} · بلا تاريخ {num(source?r.source_undated:r.target_undated)} · منتهي {num(source?r.source_expired:r.target_expired)}</p>}
      {(source?r.source_requests:r.target_requests)>0&&<p className="mt-2 text-xs font-bold">طلبات عملاء مفتوحة: {num(source?r.source_requests:r.target_requests)}</p>}
    </details>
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
      const rows=full.rows;
      const recommended=view==='recommended';
      const safeQty=rows.reduce((sum,r)=>sum+(Number(r.safe_excess)||0),0);
      const transferQty=recommended?rows.reduce((sum,r)=>sum+(Number(r.suggested_qty)||0),0):0;
      const directionKeys=[...new Set(rows.map(r=>r.source_branch+'|'+r.target_branch))];
      const singleDirection=directionKeys.length===1;
      const sourceBranchLabel=singleDirection&&rows[0]?short(rows[0].source_branch):'الفرع من الاتجاه';
      const targetBranchLabel=singleDirection&&rows[0]?short(rows[0].target_branch):'الفرع إلى الاتجاه';
      const sourcePharmacyLabel='صيدلية '+sourceBranchLabel;
      const targetPharmacyLabel='صيدلية '+targetBranchLabel;
      const sourceWarehouseLabel=singleDirection&&rows[0]?warehouse(rows[0].source_branch):'مخزن الفرع من الاتجاه';
      const targetWarehouseLabel=singleDirection&&rows[0]?warehouse(rows[0].target_branch):'مخزن الفرع إلى الاتجاه';
      const sourceMoves=new Map<string,number>();
      if(recommended)for(const r of rows){
        const warehouseQty=Number(r.source_doctor_transfer)||0;
        const pharmacyQty=Number(r.source_main_transfer)||0;
        if(warehouseQty>0)sourceMoves.set(warehouse(r.source_branch),(sourceMoves.get(warehouse(r.source_branch))||0)+warehouseQty);
        if(pharmacyQty>0)sourceMoves.set(pharmacy(r.source_branch),(sourceMoves.get(pharmacy(r.source_branch))||0)+pharmacyQty);
      }
      const sourceMix=[...sourceMoves].map(([place,qty])=>place+': '+num(qty)+' وحدة').join('؛ ')||'لا توجد كمية مقترحة';
      const destinationNames=[...new Set(rows.map(r=>pharmacy(r.target_branch)))].join(' و ')||'—';
      const guideDirection=source?route({source_branch:source,target_branch:source==='فرع شكري'?'فرع الشامي':'فرع شكري'}):'الاتجاهان؛ اتجاه كل صنف موضح في عمود الاتجاه';
      type GuideRow={label:string;value:string|number;note:string};
      const guideRows:GuideRow[]=[
        {label:'القائمة المصدرة',value:LABEL[view],note:recommended?'الكمية المقترحة تحتاج مراجعة فعلية قبل النقل.':view==='review'?'كل سطر هنا يحتاج مراجعة؛ لا توجد كمية جاهزة للتنفيذ.':'الفائض لا يعني أن الفرع الآخر يحتاج الصنف؛ هذه ليست قائمة تنفيذ.'},
        {label:'تاريخ ملف الرصيد',value:day,note:'الأرصدة محسوبة من أحدث ملف B-Connect بالتشغيلات والصلاحيات.'},
        {label:'اتجاه التحويل',value:guideDirection,note:q.trim()?'بحث: '+q.trim():'اتجاه كل صنف ظاهر بالاسم في ورقة الأرصدة والتحويل.'},
        {label:'عدد الأصناف',value:full.total,note:'كل سطر في ورقة الأرصدة يمثل صنفًا واحدًا في اتجاهه الموضح.'},
        {label:'كمية النقل المقترحة',value:recommended?transferQty:'—',note:recommended?'الإجمالي من التشغيلات المؤكدة التي صلاحيتها ٩٠ يومًا فأكثر.':'لا توجد كمية تنفيذ في قائمة المراجعة أو الفائض.'},
        {label:'الفائض الصالح بعد الاحتياطي',value:safeQty,note:'الرصيد الصالح بعد احتساب احتياطي ١٤ يومًا للفرع الموضح في الاتجاه.'},
        {label:'مصدر الكمية المقترحة',value:recommended?sourceMix:'—',note:'مصدر كل كمية مكتوب باسم المكان في ورقة تشغيلات التنفيذ؛ السحب يبدأ من المخزن ثم صيدلية الفرع عند الحاجة.'},
        {label:'مكان وصول التحويل',value:destinationNames,note:'تصل الكمية إلى صيدلية الفرع الموضح في الاتجاه؛ رصيد مخزنه يظل كما هو.'},
        {label:'طريقة الحساب',value:'احتياج أسبوع واحد مقابل احتياطي ١٤ يومًا',note:'احتياج الفروع مبني على بيع ٣٠ و٩٠ يومًا. التشغيلات المنتهية أو الأقل من ٩٠ يوم صلاحية لا تدخل ضمن كمية النقل المقترحة.'},
        {label:'طريقة الاستخدام',value:'ابدأ بورقة «الأرصدة والتحويل»',note:'راجع رصيد كل مكان قبل النقل وبعده، ثم سبب القرار ومكان السحب وصلاحية التشغيلة قبل التنفيذ.'}
      ];
      type BalanceRow={route:string;code:string;name:string;unit:string;sourceBranch:string;sourcePharmacy:number;sourceWarehouse:string;sourceWarehouseQty:number;sourceTotal:number;targetBranch:string;targetPharmacy:number;targetWarehouse:string;targetWarehouseQty:number;targetTotal:number;transferQty:number|null;fromWarehouse:number|null;fromPharmacy:number|null;sourcePharmacyAfter:number;sourceWarehouseAfter:number;sourceTotalAfter:number;targetPharmacyAfter:number;targetWarehouseAfter:number;targetTotalAfter:number};
      const balanceRows:BalanceRow[]=rows.map(r=>({
        route:route(r),code:r.code,name:r.name||r.code,unit:r.unit||'غير مؤكدة',
        sourceBranch:short(r.source_branch),sourcePharmacy:r.source_main,sourceWarehouse:warehouse(r.source_branch),sourceWarehouseQty:r.source_doctor,sourceTotal:r.source_qty,
        targetBranch:short(r.target_branch),targetPharmacy:r.target_main,targetWarehouse:warehouse(r.target_branch),targetWarehouseQty:r.target_doctor,targetTotal:r.target_qty,
        transferQty:recommended?r.suggested_qty:null,fromWarehouse:recommended?r.source_doctor_transfer:null,fromPharmacy:recommended?r.source_main_transfer:null,
        sourcePharmacyAfter:r.source_main-(recommended?r.source_main_transfer:0),sourceWarehouseAfter:r.source_doctor-(recommended?r.source_doctor_transfer:0),sourceTotalAfter:r.source_qty-(recommended?r.suggested_qty:0),
        targetPharmacyAfter:r.target_main+(recommended?r.suggested_qty:0),targetWarehouseAfter:r.target_doctor,targetTotalAfter:r.target_qty+(recommended?r.suggested_qty:0)
      }));
      type CalcRow={route:string;code:string;name:string;unit:string;sourceSale7:number;sourceSale30:number;sourceSale90:number;sourceUsable:number;sourceSafe:number;reserve14:number;excess:number;safeExcess:number;targetSale7:number;targetSale30:number;targetSale90:number;weekNeed:number;shortage:number;sourceRequests:number;targetRequests:number;sourceNear:number;sourceUndated:number;sourceExpired:number;targetNear:number;targetUndated:number;targetExpired:number;expiry:string;reason:string};
      const calcRows:CalcRow[]=rows.map(r=>({
        route:route(r),code:r.code,name:r.name||r.code,unit:r.unit||'غير مؤكدة',
        sourceSale7:r.source_q7,sourceSale30:r.source_q30,sourceSale90:r.source_q90,sourceUsable:r.source_usable,sourceSafe:r.source_safe,reserve14:r.source_reserve,excess:r.excess,safeExcess:r.safe_excess,
        targetSale7:r.target_q7,targetSale30:r.target_q30,targetSale90:r.target_q90,weekNeed:r.target_week_need,shortage:r.shortage,
        sourceRequests:r.source_requests,targetRequests:r.target_requests,sourceNear:r.source_near,sourceUndated:r.source_undated,sourceExpired:r.source_expired,targetNear:r.target_near,targetUndated:r.target_undated,targetExpired:r.target_expired,
        expiry:r.source_expiry||'غير مسجل',reason:r.reason|| (recommended?'اجتاز شروط الرصيد والبيع والصلاحية؛ راجع التشغيلات قبل النقل.':'لا يوجد سبب يمنع العرض، لكن هذه القائمة ليست قائمة تنفيذ.')
      }));
      const sheets:Array<{name:string;rows:unknown[];cols:Col<never>[]}>=[
        {name:'ابدأ هنا',rows:guideRows,cols:[
          {header:'المعلومة',width:24,value:r=>(r as GuideRow).label},
          {header:'النتيجة',width:38,value:r=>(r as GuideRow).value},
          {header:'التوضيح',width:86,value:r=>(r as GuideRow).note}
        ] as Col<never>[]},
        {name:'الأرصدة والتحويل',rows:balanceRows,cols:[
          {header:'الاتجاه',width:24,value:r=>(r as BalanceRow).route},
          {header:'كود الصنف',width:15,value:r=>(r as BalanceRow).code},{header:'اسم الصنف',width:40,value:r=>(r as BalanceRow).name},{header:'الوحدة',width:15,value:r=>(r as BalanceRow).unit},
          {header:'رصيد '+sourcePharmacyLabel+' قبل',width:20,value:r=>(r as BalanceRow).sourcePharmacy,sum:true},{header:'اسم مخزن '+sourceBranchLabel,width:22,value:r=>(r as BalanceRow).sourceWarehouse},{header:'رصيد '+sourceWarehouseLabel+' قبل',width:21,value:r=>(r as BalanceRow).sourceWarehouseQty,sum:true},{header:'إجمالي '+sourceBranchLabel+' قبل',width:19,value:r=>(r as BalanceRow).sourceTotal,sum:true},
          {header:'رصيد '+targetPharmacyLabel+' قبل',width:20,value:r=>(r as BalanceRow).targetPharmacy,sum:true},{header:'اسم مخزن '+targetBranchLabel,width:22,value:r=>(r as BalanceRow).targetWarehouse},{header:'رصيد '+targetWarehouseLabel+' قبل',width:21,value:r=>(r as BalanceRow).targetWarehouseQty,sum:true},{header:'إجمالي '+targetBranchLabel+' قبل',width:19,value:r=>(r as BalanceRow).targetTotal,sum:true},
          {header:'كمية النقل المقترحة',width:18,value:r=>(r as BalanceRow).transferQty,sum:true},{header:'كمية من '+sourceWarehouseLabel,width:20,value:r=>(r as BalanceRow).fromWarehouse,sum:true},{header:'كمية من '+sourcePharmacyLabel,width:20,value:r=>(r as BalanceRow).fromPharmacy,sum:true},
          {header:'رصيد '+sourcePharmacyLabel+' بعد',width:20,value:r=>(r as BalanceRow).sourcePharmacyAfter,sum:true},{header:'رصيد '+sourceWarehouseLabel+' بعد',width:21,value:r=>(r as BalanceRow).sourceWarehouseAfter,sum:true},{header:'إجمالي '+sourceBranchLabel+' بعد',width:19,value:r=>(r as BalanceRow).sourceTotalAfter,sum:true},
          {header:'رصيد '+targetPharmacyLabel+' بعد',width:20,value:r=>(r as BalanceRow).targetPharmacyAfter,sum:true},{header:'رصيد '+targetWarehouseLabel+' بعد',width:21,value:r=>(r as BalanceRow).targetWarehouseAfter,sum:true},{header:'إجمالي '+targetBranchLabel+' بعد',width:19,value:r=>(r as BalanceRow).targetTotalAfter,sum:true}
        ] as Col<never>[]},
        {name:'الحساب والسبب',rows:calcRows,cols:[
          {header:'الاتجاه',width:24,value:r=>(r as CalcRow).route},{header:'الكود',width:15,value:r=>(r as CalcRow).code},{header:'الصنف',width:40,value:r=>(r as CalcRow).name},{header:'الوحدة',width:15,value:r=>(r as CalcRow).unit},
          {header:'بيع '+sourceBranchLabel+' · ٧ أيام',width:18,value:r=>(r as CalcRow).sourceSale7,sum:true},{header:'بيع '+sourceBranchLabel+' · ٣٠ يوم',width:19,value:r=>(r as CalcRow).sourceSale30,sum:true},{header:'بيع '+sourceBranchLabel+' · ٩٠ يوم',width:19,value:r=>(r as CalcRow).sourceSale90,sum:true},
          {header:'رصيد '+sourceBranchLabel+' صالح أو بلا تاريخ',width:24,value:r=>(r as CalcRow).sourceUsable,sum:true},{header:'رصيد '+sourceBranchLabel+' بصلاحية ٩٠ يوم فأكثر',width:26,value:r=>(r as CalcRow).sourceSafe,sum:true},{header:'احتياطي '+sourceBranchLabel+' · ١٤ يوم',width:23,value:r=>(r as CalcRow).reserve14,sum:true},{header:'فائض '+sourceBranchLabel+' نظري',width:20,value:r=>(r as CalcRow).excess,sum:true},{header:'فائض '+sourceBranchLabel+' بعد الاحتياطي',width:25,value:r=>(r as CalcRow).safeExcess,sum:true},
          {header:'بيع '+targetBranchLabel+' · ٧ أيام',width:18,value:r=>(r as CalcRow).targetSale7,sum:true},{header:'بيع '+targetBranchLabel+' · ٣٠ يوم',width:19,value:r=>(r as CalcRow).targetSale30,sum:true},{header:'بيع '+targetBranchLabel+' · ٩٠ يوم',width:19,value:r=>(r as CalcRow).targetSale90,sum:true},{header:'احتياج '+targetBranchLabel+' · أسبوع',width:23,value:r=>(r as CalcRow).weekNeed,sum:true},{header:'عجز '+targetBranchLabel+' عن الاحتياج',width:23,value:r=>(r as CalcRow).shortage,sum:true},
          {header:'طلبات '+sourceBranchLabel,width:18,value:r=>(r as CalcRow).sourceRequests,sum:true},{header:'طلبات '+targetBranchLabel,width:18,value:r=>(r as CalcRow).targetRequests,sum:true},
          {header:'قريب الانتهاء · '+sourceBranchLabel,width:22,value:r=>(r as CalcRow).sourceNear,sum:true},{header:'بلا تاريخ · '+sourceBranchLabel,width:20,value:r=>(r as CalcRow).sourceUndated,sum:true},{header:'منتهي · '+sourceBranchLabel,width:20,value:r=>(r as CalcRow).sourceExpired,sum:true},
          {header:'قريب الانتهاء · '+targetBranchLabel,width:22,value:r=>(r as CalcRow).targetNear,sum:true},{header:'بلا تاريخ · '+targetBranchLabel,width:20,value:r=>(r as CalcRow).targetUndated,sum:true},{header:'منتهي · '+targetBranchLabel,width:20,value:r=>(r as CalcRow).targetExpired,sum:true},
          {header:'أقرب صلاحية في '+sourceBranchLabel,width:22,value:r=>(r as CalcRow).expiry},{header:'سبب القرار أو المراجعة',width:52,value:r=>(r as CalcRow).reason}
        ] as Col<never>[]}
      ];
      type ExportLot={route:string;code:string;name:string;unit:string|null;sourceWarehouse:string;store:string;expiry:string;available:number;qty:number;sourcePharmacy:number;sourceWarehouseQty:number;sourceTotal:number;sourcePharmacyAfter:number;sourceWarehouseAfter:number;sourceTotalAfter:number;targetPharmacy:number;targetWarehouse:string;targetWarehouseQty:number;targetTotal:number;targetPharmacyAfter:number;targetWarehouseAfter:number;targetTotalAfter:number};
      const lots:ExportLot[]=recommended?rows.filter(r=>r.suggested_qty>0).flatMap(r=>r.lots.map(l=>({
        route:route(r),code:r.code,name:r.name||r.code,unit:l.unit||r.unit,
        sourceWarehouse:location(r.source_branch,l.store_kind),store:l.store,expiry:l.expiry,available:l.available,qty:l.qty,
        sourcePharmacy:r.source_main,sourceWarehouseQty:r.source_doctor,sourceTotal:r.source_qty,
        sourcePharmacyAfter:r.source_main-r.source_main_transfer,sourceWarehouseAfter:r.source_doctor-r.source_doctor_transfer,sourceTotalAfter:r.source_qty-r.suggested_qty,
        targetPharmacy:r.target_main,targetWarehouse:warehouse(r.target_branch),targetWarehouseQty:r.target_doctor,targetTotal:r.target_qty,
        targetPharmacyAfter:r.target_main+r.suggested_qty,targetWarehouseAfter:r.target_doctor,targetTotalAfter:r.target_qty+r.suggested_qty
      }))):[];
      if(recommended&&lots.length)sheets.push({name:'تشغيلات التنفيذ',rows:lots,cols:[
        {header:'الاتجاه',width:24,value:r=>(r as ExportLot).route},{header:'الكود',width:15,value:r=>(r as ExportLot).code},{header:'الصنف',width:40,value:r=>(r as ExportLot).name},{header:'الوحدة',width:14,value:r=>(r as ExportLot).unit},
        {header:'مكان السحب من '+sourceBranchLabel,width:24,value:r=>(r as ExportLot).sourceWarehouse},{header:'اسم الموقع في B-Connect',width:26,value:r=>(r as ExportLot).store},{header:'صلاحية التشغيلة',width:18,value:r=>(r as ExportLot).expiry},{header:'رصيد التشغيلة قبل النقل',width:20,value:r=>(r as ExportLot).available},{header:'كمية النقل المقترحة من التشغيلة',width:26,value:r=>(r as ExportLot).qty},{header:'الكمية بعد المراجعة',width:18,value:()=>null},
        {header:'رصيد '+sourcePharmacyLabel+' قبل',width:22,value:r=>(r as ExportLot).sourcePharmacy},{header:'رصيد '+sourceWarehouseLabel+' قبل',width:23,value:r=>(r as ExportLot).sourceWarehouseQty},{header:'إجمالي '+sourceBranchLabel+' قبل',width:20,value:r=>(r as ExportLot).sourceTotal},
        {header:'رصيد '+sourcePharmacyLabel+' بعد',width:22,value:r=>(r as ExportLot).sourcePharmacyAfter},{header:'رصيد '+sourceWarehouseLabel+' بعد',width:23,value:r=>(r as ExportLot).sourceWarehouseAfter},{header:'إجمالي '+sourceBranchLabel+' بعد',width:20,value:r=>(r as ExportLot).sourceTotalAfter},
        {header:'رصيد '+targetPharmacyLabel+' قبل',width:22,value:r=>(r as ExportLot).targetPharmacy},{header:'اسم مخزن '+targetBranchLabel,width:22,value:r=>(r as ExportLot).targetWarehouse},{header:'رصيد '+targetWarehouseLabel+' قبل',width:23,value:r=>(r as ExportLot).targetWarehouseQty},{header:'إجمالي '+targetBranchLabel+' قبل',width:20,value:r=>(r as ExportLot).targetTotal},
        {header:'رصيد '+targetPharmacyLabel+' بعد',width:22,value:r=>(r as ExportLot).targetPharmacyAfter},{header:'رصيد '+targetWarehouseLabel+' بعد (كما هو)',width:26,value:r=>(r as ExportLot).targetWarehouseAfter},{header:'إجمالي '+targetBranchLabel+' بعد',width:20,value:r=>(r as ExportLot).targetTotalAfter}
      ] as Col<never>[]});
      const scopeLabel=source?route({source_branch:source,target_branch:source==='فرع شكري'?'فرع الشامي':'فرع شكري'}):'الاتجاهين';
      const title='تحويلات المخزون · '+LABEL[view]+' · رصيد '+day+' · '+scopeLabel+(q.trim()?' · بحث '+q.trim():'');
      download(await exportSheets(sheets,title),'مراجعة-التحويلات-'+day+'.xlsx');
      toast.success('تم تصدير '+num(full.total)+' صنفًا مع فصل الأرصدة والحساب والتشغيلات');
    }catch(e){toast.error(e instanceof Error?e.message:String(e));}finally{setExporting(false);}
  }
  return <div className="space-y-4">
    <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3">
      <h3 className="font-black">مركز التحويلات والفائض بين الفروع</h3>
      <p className="mt-1 text-xs opacity-75">ملف الرصيد: {day} · التحويلات المقترحة للمراجعة الفعلية؛ التطبيق لا يسجل نقلًا تلقائيًا.</p>
      <details className="mt-2 rounded-lg bg-[var(--dawaa-theme-soft)] px-3 py-2">
        <summary className="cursor-pointer text-xs font-bold">طريقة حساب الرصيد والتحويل</summary>
        <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
          <p><b>حساب الرصيد:</b> رصيد الفرع = رصيد الصيدلية + مخزن الفرع.</p>
          <p><b>السحب:</b> من مخزن المرسل أولًا، ثم من صيدليته عند الحاجة.</p>
          <p><b>الاستلام:</b> في صيدلية الفرع المستلم؛ مخزنه يظل كما هو.</p>
          <p><b>الأمان:</b> يُترك للمرسل احتياطي ١٤ يومًا، وتُستخدم تشغيلات صلاحيتها ٩٠ يومًا فأكثر.</p>
          <p className="sm:col-span-2"><b>الاحتياج:</b> يُقدّر لأسبوع من حركة البيع في آخر ٣٠ و٩٠ يومًا. الرصيد القريب من الانتهاء أو بلا تاريخ يظهر للمراجعة ولا يدخل في النقل المؤكد.</p>
        </div>
      </details>
    </div>
    {data&&<div className="grid gap-2 sm:grid-cols-2">{data.directions.map(d=><button key={d.source_branch} type="button" aria-pressed={source===d.source_branch} onClick={()=>{setSource(source===d.source_branch?'':d.source_branch);setView('recommended');}} className={'rounded-xl border p-3 text-right '+(source===d.source_branch?'border-[var(--dawaa-theme-primary)]':'border-[var(--dawaa-theme-border)]')}><div className="font-black">{route(d)}</div><div className="mt-2 grid grid-cols-2 gap-2"><Metric label="أصناف مقترحة" value={d.recommended}/><Metric label="وحدات مقترحة" value={d.units}/><Metric label="أصناف بها فائض" value={d.surplus}/><span className="self-end text-[11px] opacity-75">اضغط لعرض الاتجاه فقط</span></div></button>)}</div>}
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="قوائم التحويل">
      {(Object.keys(LABEL) as View[]).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)} className={'rounded-lg border px-3 py-2 text-xs font-bold '+(view===v?'bg-[var(--dawaa-theme-primary)] text-white border-[var(--dawaa-theme-primary)]':'border-[var(--dawaa-theme-border)]')}>{LABEL[v]} {data?'· '+num(data.stats[v]):''}</button>)}
      <label className="flex items-center gap-2 text-xs font-bold">الفرع المرسل<select className="input-field !w-auto" value={source} onChange={e=>setSource(e.target.value)}><option value="">الاتجاهين</option><option value="فرع شكري">شكري إلى الشامي</option><option value="فرع الشامي">الشامي إلى شكري</option></select></label>
      <button className="btn-secondary inline-flex items-center gap-1 text-xs" disabled={!data||!data.total||exporting} onClick={()=>void exportAll()}>{exporting?<Loader2 size={15} className="animate-spin"/>:<Download size={15}/>} تصدير Excel واضح ({data?num(data.total):'—'})</button>
    </div>
    {!current?<div role="status" className="flex items-center justify-center gap-2 p-8"><Loader2 className="animate-spin" size={18}/> جاري حساب التحويلات والفائض</div>:current.error?<div className="rounded-xl border p-4 text-sm">{current.error}<button type="button" onClick={()=>setRetry(v=>v+1)} className="btn-secondary ms-2"><RefreshCw size={14}/> إعادة المحاولة</button></div>:data&&<>
      <div className="text-xs font-bold">{LABEL[view]} · {num(data.total)} صنف · {source?route({source_branch:source,target_branch:source==='فرع شكري'?'فرع الشامي':'فرع شكري'}):'الاتجاهين'} {q?'· نتائج البحث':''}</div>
      {!data.rows.length&&<div className="p-6 text-center text-sm opacity-75">لا توجد نتائج في هذا النطاق.</div>}
      {data.rows.map(r=><article key={r.source_branch+'|'+r.code} className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-black break-words" dir="auto">{r.name||r.code}</h4><div className="text-xs opacity-75">{r.code} · {r.unit||'وحدة غير مؤكدة'}</div><div className="mt-1 text-xs opacity-75">{route(r)} (رصيد الصيدلية + المخزن)</div></div><div className="text-right"><div className="text-xs opacity-75">{view==='recommended'?'كمية مقترحة للمراجعة':view==='review'?'لا توجد كمية جاهزة للنقل':'فائض صالح بعد الاحتياطي'}</div><div className={'text-2xl font-black '+(view==='recommended'&&r.suggested_qty>0?'text-[var(--dawaa-status-success-text)]':'')}>{num(view==='recommended'?r.suggested_qty:view==='surplus'?r.safe_excess:0)}</div></div></div>
        {view==='recommended'&&r.suggested_qty>0&&<div className="rounded-lg border border-[var(--dawaa-theme-border)] p-3 space-y-1">
          <div className="text-xs opacity-75">مسار التنفيذ الفعلي · إلى {pharmacy(r.target_branch)}</div>
          {r.source_doctor_transfer>0&&<div className="flex justify-between gap-2 text-sm"><b>{warehouse(r.source_branch)}</b><b className="tabular-nums">{num(r.source_doctor_transfer)} {r.unit}</b></div>}
          {r.source_main_transfer>0&&<div className="flex justify-between gap-2 text-sm"><b>{pharmacy(r.source_branch)} (المتبقي)</b><b className="tabular-nums">{num(r.source_main_transfer)} {r.unit}</b></div>}
          <p className="text-xs opacity-75">{r.source_main_transfer>0?'رصيد المخزن المؤكد لا يكفي للكمية كلها؛ استكمال من الصيدلية بعد الحفاظ على الاحتياطي.':'التحويل بالكامل من المخزن؛ دون سحب من الصيدلية.'}</p>
        </div>}
        <div className="grid gap-2 md:grid-cols-2"><Side row={r} source transferQty={view==='recommended'?r.suggested_qty:0}/><Side row={r} source={false} transferQty={view==='recommended'?r.suggested_qty:0}/></div>
        {view==='recommended'&&r.lots.length>0?<div className="rounded-lg bg-[var(--dawaa-theme-soft)] p-3"><b className="text-xs">تشغيلات التنفيذ · المخزن أولًا ثم الأقرب صلاحية داخل كل موقع</b>{r.lots.map((l,i)=><div key={l.store+'|'+l.expiry+'|'+i} className="mt-2 flex flex-wrap justify-between gap-2 border-t border-[var(--dawaa-theme-border)] pt-2 text-xs"><b>{location(r.source_branch,l.store_kind)} · {l.store}</b><span>صلاحية {date(l.expiry)}</span><span>رصيد {num(l.available)} · نقل {num(l.qty)}</span></div>)}</div>:<div className="text-xs opacity-80">{r.reason||'لا توجد تشغيلات مقترحة للنقل'}</div>}
        {view==='surplus'&&<p className="text-xs font-bold">الفائض النظري: {num(r.excess)} · الفائض المؤكد بعد الاحتياطي والصلاحية: {num(r.safe_excess)}. الفائض لا يعني أن الفرع الآخر يحتاجه.</p>}
      </article>)}
      <div className="flex justify-between items-center"><button type="button" className="btn-secondary text-xs" disabled={page<=1} onClick={()=>setPageState({scope,page:page-1})}>السابق</button><span className="text-xs">صفحة {num(page)} من {num(Math.max(1,Math.ceil(data.total/PAGE)))}</span><button type="button" className="btn-secondary text-xs" disabled={page*PAGE>=data.total} onClick={()=>setPageState({scope,page:page+1})}>التالي</button></div>
    </>}
  </div>;
}
