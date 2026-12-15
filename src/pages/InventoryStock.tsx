import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Boxes, Download, FileUp, Loader2, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
import InventoryTransferWorkspace from '@/components/inventory/InventoryTransferWorkspace';
import InventoryRequestLinks from '@/components/inventory/InventoryRequestLinks';
import InventoryRequestFulfillment from '@/components/inventory/InventoryRequestFulfillment';
import InventorySupplierOrders from '@/components/inventory/InventorySupplierOrders';
import InventoryExpiryControl, { ExpiryAlert,useExpiryControl } from '@/components/inventory/InventoryExpiryControl';
import InventoryExpiryHistory from '@/components/inventory/InventoryExpiryHistory';
import { readStockFile, type StockFile } from '@/lib/inventory/stockFile';
import {
  BRANCH_OWNER,
  download,
  exportSheets,
  loadInventoryOverview,
  loadInventoryWorkspaceHeader,
  type InventoryWorkspaceHeader,
  loadFullInventoryOrders,
  loadPurchaseCategories,
  savePurchaseCategory,
  type FullInventoryOrders,
  searchInventoryItems,
  uploadStockFile,
  type Col,
  type CountReason,
  type InventoryOverview,
  type RequestAdvice,
  type InvCompany,
  type InvCount,
  loadActionList,
  type ActionList,
  type ActionListRow,
  type InvItem,
  type InvItemSearch,
  type InvMover,
  type InvOrder,
  type InvRequest,
} from '@/lib/inventory/stock';
import { buildPurchasePlan, purchaseGroup, PURCHASE_GROUPS, PURCHASE_DECISIONS, type PurchaseCategoryOverrides, type PurchaseGroup, type PurchaseDecision, type SmartPurchase } from '@/lib/inventory/purchasePlan';
import { exportActionList, matchesActionDecision, SPECS } from '@/lib/inventory/actionSpecs';
import {
  DECISION_META,
  URGENCY_LABEL,
  realSupplier,
  type Decision,
  type DecisionKey,
  type Tone,
  type Urgency,
} from '@/lib/inventory/stockDecisions';

// «رصيد المخازن»: ملف بي كونكت بيترفع كل يوم، ومنه إحنا فين (قيمة المخزون وبيكفي كام يوم)، والطلبية المقترحة في حدود
// الميزانية، وطلبات العملاء اللي صنفها اتوفر، واللي قرب يخلص تاريخه، والإكسبير، والرواكد، والأوفر ستوك، والجرد المقترح.

const cairoToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const n = (v: number | null | undefined, d = 0) =>
  v == null ? '—' : Number(v).toLocaleString('ar-EG', { maximumFractionDigits: d });
const money = (v: number | null | undefined) => (v == null ? '—' : `${n(Math.round(v))} ج`);
const dm = (iso: string | null | undefined) =>
  iso ? `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}/${iso.slice(2, 4)}` : '—';
const short = (b: string) => b.replace('فرع ', '');

const TABS = {
  home: 'قرارات اليوم',
  items: 'بحث عن صنف',
  orders: 'الطلبية المقترحة',
  transfers: 'التحويلات والفائض',
  requests: 'مؤشرات التوفر القديمة (للمراجعة فقط)',
  request_links: 'مراجعة ربط الطلبات',
  request_fulfillment: 'متابعة التوفير والبيع',
  supplier_orders: 'طلبيات الموردين',
  expiry: 'قرب الانتهاء (٦ شهور)',
  expiry_store: 'مخزن الإكسبير (التقرير القديم)',
  expiry_control: 'مركز متابعة الإكسبير',
  dead: 'الرواكد',
  over: 'الأوفر ستوك',
  count: 'الجرد المقترح',
  moves: 'الحركة: زاد وقل',
} as const;
type Tab = keyof typeof TABS;

const TAB_GROUPS: { label: string; tabs: Tab[] }[] = [
  { label: 'قرارات اليوم', tabs: ['home', 'items'] },
  { label: 'الشراء والتحويل', tabs: ['orders', 'supplier_orders', 'transfers'] },
  { label: 'طلبات العملاء', tabs: ['request_links', 'request_fulfillment'] },
  { label: 'الإكسبير والمخزون', tabs: ['expiry_control', 'expiry', 'dead', 'over'] },
  { label: 'الجرد والتقارير', tabs: ['count', 'moves', 'requests', 'expiry_store'] },
];
const LEGACY_TABS: Tab[] = ['expiry','dead','over','count','moves','requests','expiry_store'];
type OrderInputs=Pick<InventoryOverview,'upload'|'budget'|'cover_days'>;

const COUNT_REASON: Record<CountReason, string> = {
  fast: 'سريع الحركة',
  negative: 'رصيد بالسالب',
  value: 'قيمته عالية',
  multi_code: 'أكتر من كود',
  multi_pack: 'أكتر من علبة',
};

const ADVICE: Record<RequestAdvice, { label: string; tone: string }> = {
  release: { label: 'اطلعيه للعميل', tone: 'text-[var(--dawaa-status-success-text)]' },
  release_important: {
    label: 'الكمية قليلة بس العميل مهم: اطلعيه',
    tone: 'text-[var(--dawaa-status-success-text)]',
  },
  low: {
    label: 'الكمية قليلة والعميل طياري: استني الطلبية',
    tone: 'text-[var(--dawaa-status-warning-text)]',
  },
  other_branch: {
    label: 'موجود في الفرع التاني: حوّليه',
    tone: 'text-[var(--dawaa-status-info-text)]',
  },
};

export default function InventoryStock() {
  const [params,setParams]=useSearchParams();
  const focus=params.get('request')?.trim()||'';
  const [branch,setBranch]=useState(()=>focus&&Object.prototype.hasOwnProperty.call(BRANCH_OWNER,params.get('branch')||'')?params.get('branch')!:'');
  const [cover,setCover]=useState(21);
  const [budgetText,setBudgetText]=useState('');
  const [budget,setBudget]=useState<number|null>(null);
  const applyBudget=()=>{const value=budgetText.trim().replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/٬|,/g,'').replace('٫','.');if(!value){setBudget(null);return;}if(!/^\d+(\.\d{1,2})?$/.test(value)||!Number.isFinite(Number(value))||Number(value)<=0){toast.error('أدخل ميزانية موجبة أو امسحها لإلغاء السقف');return;}setBudget(Number(value));};
  const [refresh,setRefresh]=useState(0);
  const [tab,setTab]=useState<Tab>(()=>focus?(params.get('tab')==='request_fulfillment'?'request_fulfillment':'request_links'):'home');
  const [q,setQ]=useState('');
  const [summaryOpen,setSummaryOpen]=useState(false);
  const [headerResult,setHeaderResult]=useState<{key:string;data?:InventoryWorkspaceHeader|null;error?:string}>();
  const key=JSON.stringify([branch,refresh]);
  const current=headerResult?.key===key?headerResult:undefined;
  const data=current?.data;
  const reload=()=>setRefresh(v=>v+1);
  const clearFocus=()=>{if(!focus)return;const next=new URLSearchParams(params);next.delete('request');next.delete('branch');next.delete('tab');setParams(next,{replace:true});};
  const navigate=(t:Tab)=>{setTab(t);setQ('');if(focus){if(t==='request_links'||t==='request_fulfillment'){const next=new URLSearchParams(params);next.set('tab',t);setParams(next,{replace:true});}else clearFocus();}};
  const needsLegacy=summaryOpen||LEGACY_TABS.includes(tab);
  const [legacyResult,setLegacyResult]=useState<{key:string;data?:InventoryOverview|null;error?:string}>();
  const legacy=legacyResult?.key===key?legacyResult:undefined;
  const expiryState=useExpiryControl(tab==='expiry_control'&&data?data.upload.day:undefined,branch,refresh);
  const orderData=useMemo<OrderInputs|null>(()=>data?{upload:data.upload,budget,cover_days:cover}:null,[data,budget,cover]);
  useEffect(()=>{
    let active=true;
    void loadInventoryWorkspaceHeader(branch||null).then(data=>{if(active)setHeaderResult({key,data});}).catch(e=>{if(active)setHeaderResult({key,error:e instanceof Error?e.message:String(e)});});
    return()=>{active=false;};
  },[key,branch]);
  useEffect(()=>{
    if(!needsLegacy||!data||legacy)return;
    let active=true;
    void loadInventoryOverview({branch:branch||null,budget:null,coverDays:21}).then(v=>{
      if(active)setLegacyResult({key,data:v?.upload.day===data.upload.day?v:null,error:v?.upload.day!==data.upload.day?'تغير ملف الرصيد؛ حدّث الصفحة':undefined});
    }).catch(e=>{if(active)setLegacyResult({key,error:e instanceof Error?e.message:String(e)});});
    return()=>{active=false;};
  },[key,branch,needsLegacy,data,legacy]);
  const activeGroup=TAB_GROUPS.find(g=>g.tabs.includes(tab))??TAB_GROUPS[0];
  const scopedLabel=branch||'الفرعين';
  const legacyBody=()=>!legacy?<div className="flex gap-2 p-3 text-sm"><Loader2 className="animate-spin" size={16}/> جاري تحميل التقرير التفصيلي</div>:legacy.error||!legacy.data?<div className="p-3 text-sm">{legacy.error||'التقرير غير متاح'} <button className="btn-secondary" onClick={()=>setLegacyResult(undefined)}>إعادة المحاولة</button></div>:<TabBody key={tab} data={legacy.data} tab={tab} q={q} branch={branch}/>;
  return <div className="mx-auto max-w-[1680px] space-y-3 p-3 sm:p-5" dir="rtl">
    <Panel>
      <SectionTitle icon={<Boxes size={18}/>} title="إدارة المخزون والمشتريات" subtitle="مركز القرارات اليومية · الرصيد والمبيعات وطلبات العملاء والموردين"/>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2 font-bold">الفرع<select className="input-field !w-auto" aria-label="الفرع" value={branch} onChange={e=>{clearFocus();setBranch(e.target.value);setQ('');}}><option value="">الفرعين</option>{Object.entries(BRANCH_OWNER).map(([b,o])=><option key={b} value={b}>{b} · {o}</option>)}</select></label>
        <button className="btn-secondary inline-flex items-center gap-1" disabled={!current} onClick={reload}>{!current?<Loader2 size={15} className="animate-spin"/>:<RefreshCw size={15}/>} تحديث البيانات</button>
      </div>
      <details className="mt-3 border-t border-[var(--dawaa-theme-border)] pt-2"><summary className="cursor-pointer text-sm font-bold">رفع ملف الرصيد من B-Connect</summary><UploadBox onDone={reload}/></details>
    </Panel>
    <Panel>
      <nav aria-label="مسارات العمل" className="flex flex-wrap gap-2">{TAB_GROUPS.map(g=><button key={g.label} type="button" aria-pressed={activeGroup===g} className={'rounded-xl border px-3 py-2 text-sm font-bold '+(activeGroup===g?'border-[var(--dawaa-theme-primary)] bg-[var(--dawaa-theme-primary)] text-white':'border-[var(--dawaa-theme-border)]')} onClick={()=>navigate(g.tabs[0])}>{g.label}</button>)}</nav>
      <nav aria-label="أقسام المسار الحالي" className="mt-3 flex flex-wrap gap-2 border-t border-[var(--dawaa-theme-border)] pt-3">{activeGroup.tabs.map(t=><button key={t} type="button" aria-pressed={tab===t} className={'rounded-lg border px-3 py-2 text-xs font-bold '+(tab===t?'border-[var(--dawaa-theme-primary)] bg-[var(--dawaa-theme-soft)]':'border-[var(--dawaa-theme-border)]')} onClick={()=>navigate(t)}>{TABS[t]}</button>)}</nav>
    </Panel>
    {!current?<div className="flex justify-center gap-2 p-8 text-sm" role="status"><Loader2 className="animate-spin"/> جاري تحميل ملخص الرصيد</div>:current.error?<Panel><EmptyState label={current.error}/><button className="btn-secondary" onClick={reload}>إعادة المحاولة</button></Panel>:data==null?<Panel><EmptyState label="لا يوجد ملف رصيد معتمد. ارفع أول ملف من B-Connect."/></Panel>:<>
      <SnapshotStatus data={data} branch={branch}/>
      {tab==='home'?<DecisionHome data={data} onOpen={navigate}/>:<Panel>
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-black">{TABS[tab]}</h2><span className="text-xs opacity-70">{scopedLabel} · {dm(data.upload.day)}</span></div>
        {focus&&(tab==='request_links'||tab==='request_fulfillment')&&<div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-xs"><span>مراجعة الطلب المحدد من سجل الواتساب فقط؛ مؤشرات الفرع العامة ليست مؤشرات هذا الطلب.</span><button type="button" className="btn-secondary" onClick={()=>{clearFocus();setQ('');}}>عرض كل الطلبات</button></div>}
        {tab==='orders'&&<div className="mt-3 rounded-lg border p-3 text-xs space-y-2"><div className="flex flex-wrap gap-3 items-center"><label className="flex items-center gap-1 font-bold">ميزانية كل فرع<input className="input-field !w-32" inputMode="numeric" placeholder="بدون سقف" value={budgetText} onChange={e=>setBudgetText(e.target.value)}/> ج</label><button type="button" className="btn-secondary text-xs" onClick={applyBudget}>تطبيق الميزانية</button><span className="text-xs opacity-75">السقف الحالي: {budget==null?'بدون سقف':money(budget)}</span></div><details><summary className="cursor-pointer font-bold">إعداد متقدم: نافذة الاحتياج النظري</summary><label className="mt-2 flex items-center gap-2">الاحتياج النظري<select className="input-field !w-auto" value={cover} onChange={e=>setCover(Number(e.target.value))}>{[7,14,21,30,45].map(d=><option key={d} value={d}>{d} يوم</option>)}</select></label><p className="opacity-75">هذا ليس أمر شراء. الشراء الفعلي المقترح له مدة أقصر مستقلة في الجدول.</p></details></div>}
        {tab==='items'?<div className="mt-3"><ItemSearch/></div>:<>
          <div className="relative mt-3"><Search size={16} className="absolute top-1/2 right-3 -translate-y-1/2 opacity-50"/><input className="input-field !pr-9" aria-label="البحث في القائمة الحالية" value={q} onChange={e=>setQ(e.target.value)} placeholder="ابحث بالاسم أو الكود أو المورد أو العميل"/></div>
          <div className="mt-3">
            {tab==='orders'&&orderData?<OrdersTable key={JSON.stringify([key,budget,cover])} data={orderData} q={q} branch={branch}/>:tab==='transfers'?<InventoryTransferWorkspace day={data.upload.day} branch={branch} q={q}/>:tab==='expiry_control'?<><ExpiryAlert state={expiryState} onOpen={()=>setQ('')}/><InventoryExpiryControl state={expiryState} q={q}/><details className="mt-3 rounded-lg border p-3"><summary className="cursor-pointer font-bold text-sm">التاريخ الشهري وتفاصيل الأماكن</summary><InventoryExpiryHistory branch={branch}/></details></>:tab==='request_links'?<InventoryRequestLinks key={focus} day={data.upload.day} branch={branch} q={q} fingerprint={focus} onChanged={reload}/>:tab==='request_fulfillment'?<InventoryRequestFulfillment key={focus} branch={branch} q={q} fingerprint={focus} onChanged={reload}/>:tab==='supplier_orders'?<InventorySupplierOrders branch={branch} q={q} onChanged={reload}/>:legacyBody()}
          </div>
        </>}
      </Panel>}
      <details className="rounded-xl border border-[var(--dawaa-theme-border)] p-3" open={summaryOpen} onToggle={e=>setSummaryOpen(e.currentTarget.open)}><summary className="cursor-pointer font-bold text-sm">التقرير التفصيلي القديم: قيم المخزون والمبيعات والاتجاهات</summary>{summaryOpen&&<div className="mt-3">{legacy?.data?<Summary data={legacy.data}/>:legacy?.error?<p className="text-xs">{legacy.error} <button className="btn-secondary" onClick={()=>setLegacyResult(undefined)}>إعادة المحاولة</button></p>:<p className="text-xs">جاري تحميل التقرير التفصيلي…</p>}</div>}</details>
    </>}
  </div>;
}

function DecisionHome({data,onOpen}:{data:InventoryWorkspaceHeader;onOpen:(t:Tab)=>void}){
  const fresh=data.upload.day===data.today;
  const expiryKnown=data.upload.kind==='batches'&&fresh&&data.branches.every(b=>b.expiry_actionable_lines!=null);
  const sum=(k:'open_requests'|'unparsed_requests'|'pending_supplier_lines'|'overdue_supplier_lines')=>data.branches.reduce((s,b)=>s+b[k],0);
  const expiryLines=data.branches.reduce((s,b)=>s+(b.expiry_actionable_lines??0),0);
  const expiryCost=data.branches.reduce((s,b)=>s+(b.expiry_actionable_cost??0),0);
  const cards:Array<{tab:Tab;label:string;value:string;detail:string}>=[
    {tab:'orders',label:'الشراء المقترح',value:'فتح قرارات الشراء',detail:'الكمية الواقعية والتكلفة والأولوية؛ لا تُحسب قبل فتح القسم'},
    {tab:'transfers',label:'التحويلات أولًا',value:'مراجعة الفائض والاحتياج',detail:'المصدر والوجهة والصلاحية قبل شراء جديد'},
    {tab:'expiry_control',label:'إكسبير خارج المخزن المخصص',value:expiryKnown?money(expiryCost):'يحتاج تحقق من الرصيد',detail:expiryKnown?n(expiryLines)+' سطر مطلوب التعامل معه':'لا نعتمد تنبيهًا رقميًا من ملف قديم أو غير تفصيلي'},
    {tab:'request_links',label:'طلبات العملاء المفتوحة',value:n(sum('open_requests'))+' سجل',detail:n(sum('unparsed_requests'))+' سجل بلا بنود مستخرجة؛ يحتاج مراجعة'},
    {tab:'supplier_orders',label:'طلبيات الموردين المعلقة',value:n(sum('pending_supplier_lines'))+' بند مسجل',detail:n(sum('overdue_supplier_lines'))+' بند تجاوز موعده المسجل · لا يشمل طلبيات لم تُسجل'},
    {tab:'request_fulfillment',label:'متابعة التوفير والبيع',value:'فتح متابعة العملاء',detail:'إبلاغ العميل ومطابقة البيع قبل إغلاق الطلب'},
  ];
  return <Panel><h2 className="text-lg font-black">إيه المطلوب النهارده؟</h2><p className="mt-1 text-xs opacity-75">اضغط على القرار لفتح التفاصيل. الأرقام حسب الفرع المختار؛ لا يوجد تنفيذ تلقائي للشراء أو النقل أو التسوية.</p>
    <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{cards.map(x=><button key={x.tab} type="button" onClick={()=>onOpen(x.tab)} className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-right hover:bg-[var(--dawaa-theme-soft)]"><div className="text-xs font-bold opacity-75">{x.label}</div><div className="mt-1 text-lg font-black">{x.value}</div><p className="mt-1 text-xs opacity-75">{x.detail}</p><span className="mt-2 block text-xs font-bold">عرض التفاصيل ←</span></button>)}</div>
    <h3 className="mt-4 font-black">قيمة المخزون حسب المكان</h3><p className="text-xs opacity-75">تكلفة الرصيد المسجلة في نفس الملف، دون جمع الإكسبير مع الرصيد التشغيلي. القيم لا تعني أن كل الرصيد صالح للبيع.</p>
    <div className="mt-2 grid gap-2 lg:grid-cols-2">{data.branches.map(b=><div className="rounded-xl border p-3" key={b.branch}><b>{b.branch}</b><div className="mt-2 grid grid-cols-3 gap-2 text-xs">{[['الصيدلية',b.main_value],['مخزن الدكتور',b.doctor_value],['مخزن الإكسبير',b.expiry_value]].map(([label,v])=><div key={String(label)}>{label}<b className="block text-base">{money(v as number|null)}</b></div>)}</div><details className="mt-2 text-xs"><summary className="cursor-pointer font-bold">تفاصيل الأماكن</summary>{data.stores.filter(s=>s.branch===b.branch).map(s=><div key={s.store} className="border-t py-1">{s.store} · {money(s.value)} · {n(s.items)} كود بالمكان</div>)}</details></div>)}</div>
  </Panel>;
}

// ---------- الرفع ----------

function UploadBox({ onDone }: { onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<{ file: StockFile; name: string } | null>(null);
  const [day, setDay] = useState(cairoToday());
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<string>('');

  async function pick(f: File) {
    setReading(true);
    try {
      const file = await readStockFile(f);
      if (!file.rows.length) throw new Error('الملف مفيهوش أصناف عليها رصيد');
      setParsed({ file, name: f.name });
      if (file.printedDay) setDay(file.printedDay);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e), { duration: 12000 });
    } finally {
      setReading(false);
      if (input.current) input.current.value = '';
    }
  }

  async function save() {
    if (!parsed) return;
    setProgress('بنبدأ…');
    try {
      const r = await uploadStockFile(parsed.file, parsed.name, day, (done, total) =>
        setProgress(`${n(done)} من ${n(total)} سطر`)
      );
      toast.success(`اتحفظ رصيد يوم ${dm(r.day)} (${n(r.rows)} سطر)`);
      setParsed(null);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e), { duration: 12000 });
    } finally {
      setProgress('');
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-dashed border-[var(--dawaa-theme-border)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pick(f);
          }}
        />
        <button
          className="btn-primary inline-flex items-center gap-1"
          disabled={reading || !!progress}
          onClick={() => input.current?.click()}
        >
          {reading ? <Loader2 size={16} className="animate-spin" /> : <FileUp size={16} />} ارفعي
          ملف الرصيد
        </button>
        {parsed ? (
          <>
            <span className="text-sm font-bold">
              {parsed.file.kind === 'batches'
                ? 'رصيد بالتشغيلات والصلاحية والتكلفة'
                : 'رصيد بالمخازن (من غير تكلفة ولا صلاحية)'}{' '}
              · {n(parsed.file.rows.length)} سطر
            </span>
            <label className="inline-flex items-center gap-1 text-sm font-bold">
              رصيد يوم
              <input
                type="date"
                className="input-field !w-auto"
                value={day}
                onChange={(e) => setDay(e.target.value)}
              />
            </label>
            <button className="btn-primary" disabled={!!progress} onClick={() => void save()}>
              {progress ? (
                <span className="inline-flex items-center gap-1">
                  <Loader2 size={14} className="animate-spin" /> {progress}
                </span>
              ) : (
                'احفظي'
              )}
            </button>
            <button className="btn-secondary" disabled={!!progress} onClick={() => setParsed(null)}>
              إلغاء
            </button>
          </>
        ) : (
          <span className="text-xs opacity-70">
            الأحسن «رصيد الأصناف في المخازن» لأنه فيه الصلاحية والتكلفة. «رصيد الأصناف» بيتحسب بآخر
            تكلفة معروفة.
          </span>
        )}
      </div>
      {parsed ? (
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          {parsed.file.stores.map((s) => (
            <span
              key={s.store}
              className="rounded-full bg-[var(--dawaa-theme-soft)] px-2 py-0.5 font-bold"
            >
              {s.store}: {n(s.items)} صنف
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------- الملخص ----------

function SnapshotStatus({ data, branch }: { data: Pick<InventoryOverview,'upload'|'stores'>; branch: string }) {
  const { upload } = data;
  const stale = upload.day < cairoToday();
  const expiryDay = upload.kind === 'batches' ? upload.day : upload.batches_day;
  const missing = (branch ? [branch] : Object.keys(BRANCH_OWNER)).filter(
    (name) => !data.stores.some((store) => store.branch === name && store.kind === 'main')
  );
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-soft)] px-4 py-3 text-sm">
      <b>ملف الرصيد: {dm(upload.day)}</b>
      {stale && (
        <b className="text-[var(--dawaa-status-warning-text)]">الرصيد المعروض من يوم سابق</b>
      )}
      <span>{expiryDay ? `ملف الصلاحية: ${dm(expiryDay)}` : 'مفيش ملف صلاحية'}</span>
      {upload.by && <span>رفعه {upload.by}</span>}
      {missing.length > 0 && (
        <b className="text-[var(--dawaa-status-warning-text)]">
          ملف الرصيد مفيهوش بيانات المخزن الرئيسي لـ {missing.map(short).join(' و')}
        </b>
      )}
      {upload.file && <span className="min-w-0 break-all text-xs opacity-75">{upload.file}</span>}
    </div>
  );
}

function Summary({ data }: { data: InventoryOverview }) {
  const stockOf = (b: string, kind: string) =>
    data.stores.filter((s) => s.branch === b && s.kind === kind).reduce((t, s) => t + s.value, 0);
  const nearOf = (b: string) =>
    data.stores
      .filter((s) => s.branch === b && s.kind !== 'expiry')
      .reduce((t, s) => t + s.near_expiry, 0);
  const orderOf = (b: string) => data.order_totals.find((o) => o.branch === b);
  const days = [...new Set(data.trend.map((t) => t.day))];

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        {data.branches.map((b) => {
          const dailyCogs = b.cogs_30 / 30;
          const coverDays = dailyCogs > 0 ? Math.round(b.value / dailyCogs) : null;
          const change = b.sold_value_prev30
            ? Math.round(((b.sold_value_30 - b.sold_value_prev30) / b.sold_value_prev30) * 100)
            : null;
          const order = orderOf(b.branch);
          return (
            <Panel key={b.branch}>
              <div className="flex items-baseline justify-between">
                <div className="text-lg font-black">{b.branch}</div>
                <div className="text-xs font-bold opacity-70">مع {BRANCH_OWNER[b.branch]}</div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat
                  label="قيمة المخزون (تكلفة)"
                  value={money(b.value)}
                  sub={`بسعر البيع ${money(b.sale_value)}`}
                />
                <Stat
                  label="بيكفي"
                  value={coverDays == null ? '—' : `${n(coverDays)} يوم`}
                  sub="على تكلفة بيع آخر ٣٠ يوم"
                  warn={coverDays != null && coverDays > 90}
                />
                <Stat
                  label="بيع آخر أسبوعين"
                  value={money(b.sold_value_30)}
                  sub={change == null ? '' : `${change > 0 ? '+' : ''}${n(change)}% عن اللي قبلهم`}
                  good={change != null && change > 0}
                  warn={change != null && change < -10}
                />
                <Stat
                  label="أصناف عليها رصيد"
                  value={n(b.items)}
                  sub={`${n(b.out_of_stock)} نفد · ${n(b.negative)} بالسالب`}
                />
                <Stat
                  label="رواكد (٩٠ يوم)"
                  value={money(b.dead_value)}
                  sub={`${n(b.dead_items)} صنف`}
                  warn
                />
                <Stat
                  label="أوفر ستوك (فوق شهرين)"
                  value={money(b.over_value)}
                  warn={b.over_value > 0}
                />
                <Stat
                  label="بيخلص في ٦ شهور"
                  value={money(nearOf(b.branch))}
                  warn={nearOf(b.branch) > 0}
                />
                <Stat label="مخزن الإكسبير" value={money(stockOf(b.branch, 'expiry'))} />
              </div>
              {order ? (
                <p className="mt-2 text-xs">
                  <span className="font-black">الاحتياج النظري القديم: </span>
                  {n(order.lines)} صنف بـ {money(order.cost)}
                  {data.budget
                    ? ` · في حدود الميزانية ${n(order.in_budget_lines)} صنف بـ ${money(order.in_budget_cost)}`
                    : ''}
                  {order.transfer_lines
                    ? ` · ${n(order.transfer_lines)} صنف ممكن ييجي تحويل من الفرع التاني`
                    : ''}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                {data.stores
                  .filter((s) => s.branch === b.branch)
                  .map((s) => (
                    <span
                      key={s.store}
                      className="rounded-full border border-[var(--dawaa-theme-border)] px-2 py-0.5"
                    >
                      {s.store}: <b>{money(s.value)}</b> · {n(s.items)} صنف
                    </span>
                  ))}
              </div>
            </Panel>
          );
        })}
      </div>
      {days.length > 1 ? (
        <Panel>
          <SectionTitle
            title="قيمة المخزون يوم بيوم"
            subtitle="من الملفات اللي اترفعت (من غير الإكسبير)"
          />
          <div className="mt-3 flex h-36 items-end gap-1 overflow-x-auto">
            {(() => {
              const per = days.map((d) => ({
                d,
                v: data.trend.filter((t) => t.day === d).reduce((s, t) => s + t.value, 0),
              }));
              const max = Math.max(1, ...per.map((p) => p.v));
              return per.map((p) => (
                <div
                  key={p.d}
                  className="flex min-w-[2rem] flex-1 flex-col items-center"
                  title={`${dm(p.d)}: ${money(p.v)}`}
                >
                  <div
                    className="w-full rounded-t bg-[var(--dawaa-theme-primary)]"
                    style={{ height: `${(p.v / max) * 7.5}rem` }}
                  />
                  <span className="mt-1 text-[10px] opacity-60">{dm(p.d).slice(0, -3)}</span>
                </div>
              ));
            })()}
          </div>
        </Panel>
      ) : null}
      {data.stores.some((s) => s.branch === 'المكتب') ? (
        <p className="px-1 text-xs opacity-70">
          مخزن المكتب:{' '}
          {money(data.stores.filter((s) => s.branch === 'المكتب').reduce((t, s) => t + s.value, 0))}{' '}
          (مش محسوب على فرع).
        </p>
      ) : null}
    </>
  );
}

function Stat({
  label,
  value,
  sub,
  warn,
  good,
}: {
  label: string;
  value: string;
  sub?: string;
  warn?: boolean;
  good?: boolean;
}) {
  return (
    <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-2">
      <div className="text-[11px] font-bold opacity-70">{label}</div>
      <div
        className={`text-lg font-black ${
          warn
            ? 'text-[var(--dawaa-status-danger-text)]'
            : good
              ? 'text-[var(--dawaa-status-success-text)]'
              : ''
        }`}
      >
        {value}
      </div>
      {sub ? <div className="text-[11px] opacity-60">{sub}</div> : null}
    </div>
  );
}

// ---------- الجداول ----------

type Column<T> = {
  header: string;
  cell: (r: T) => ReactNode;
  excel?: (r: T) => string | number | null;
  width?: number;
};

function DataTable<T>({
  rows,
  cols,
  q,
  text,
  exportName,
  note,
  rowTone,
  onExport,
  total,
  toolbar,
}: {
  rows: T[];
  cols: Column<T>[];
  q: string;
  text: (r: T) => string;
  exportName: string;
  note?: ReactNode;
  rowTone?: (r: T) => string;
  /** إكسيل مخصوص (القايمة كلها من السيرفر بالقرارات) بدل تصدير اللي ظاهر. */
  onExport?: () => Promise<void>;
  /** عدد القايمة كلها لو الصفحة عارضة جزء منها. */
  total?: number | null;
  toolbar?: ReactNode;
}) {
  const [limit, setLimit] = useState(100);
  const [exporting, setExporting] = useState(false);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rows.filter((r) => text(r).toLowerCase().includes(t)) : rows;
  }, [rows, q, text]);

  async function exportExcel() {
    setExporting(true);
    try {
      if (onExport) {
        await onExport();
        return;
      }
      const sheetCols: Col<never>[] = cols
        .filter((c) => c.excel)
        .map((c) => ({ header: c.header, width: c.width ?? 14, value: c.excel as never }));
      download(
        await exportSheets([{ name: exportName, rows: shown, cols: sheetCols }], exportName),
        `${exportName}-${cairoToday()}.xlsx`
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        {note ? <span className="flex-1 opacity-70">{note}</span> : <span className="flex-1" />}
        <span className="font-bold">
          {n(shown.length)} سطر
          {total != null && total > rows.length && !q.trim() ? (
            <span className="font-normal opacity-70"> من {n(total)} · الإكسيل فيه الكل</span>
          ) : null}
        </span>
        <button
          className="btn-secondary inline-flex items-center gap-1 !px-2 !py-1 text-xs"
          disabled={(!shown.length && !onExport) || exporting}
          onClick={() => void exportExcel()}
        >
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{' '}
          إكسيل
        </button>
      </div>
      {toolbar}
      {shown.length === 0 ? (
        <EmptyState label={q ? 'مفيش حاجة بالبحث ده' : 'مفيش حاجة هنا'} />
      ) : (
        <div className="max-h-[68vh] overflow-auto rounded-xl border border-[var(--dawaa-theme-border)]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-[var(--dawaa-theme-soft)] text-xs">
              <tr className="text-right">
                {cols.map((c) => (
                  <th key={c.header} scope="col" className="px-3 py-2.5 whitespace-nowrap">
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((r, i) => (
                <tr
                  key={i}
                  className={`border-t border-[var(--dawaa-theme-border)] align-middle hover:bg-[var(--dawaa-theme-soft)] ${rowTone?.(r) ?? ''}`}
                >
                  {cols.map((c) => (
                    <td key={c.header} className="px-3 py-2.5 tabular-nums">
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown.length > limit ? (
        <button className="btn-secondary mt-2 text-xs" onClick={() => setLimit(limit + 200)}>
          اعرضي كمان ({n(shown.length - limit)} فاضلين)
        </button>
      ) : null}
    </>
  );
}

// ---------- الرواكد والأوفر ستوك وقرب الانتهاء ومخزن الإكسبير: قرار لكل صنف ----------

const TONE_TEXT: Record<Tone, string> = {
  danger: 'text-[var(--dawaa-status-danger-text)]',
  warning: 'text-[var(--dawaa-status-warning-text)]',
  info: 'text-[var(--dawaa-status-info-text)]',
  success: 'text-[var(--dawaa-status-success-text)]',
  muted: 'opacity-70',
};
const URGENCY_CLS: Record<Urgency, string> = {
  1: 'bg-[var(--dawaa-status-danger-bg,#fee2e2)] text-[var(--dawaa-status-danger-text)]',
  2: 'bg-[var(--dawaa-status-warning-bg,#fef3c7)] text-[var(--dawaa-status-warning-text,#b45309)]',
  3: 'bg-[var(--dawaa-theme-soft)] opacity-80',
};

/** «آخر بيع»: التاريخ، أو «مااتباعش من …» لو مفيش بيع في البيانات. */
function sold(last: string | null | undefined, since: string | null | undefined) {
  if (last) return dm(last);
  return since ? `مااتباعش من ${dm(since)}` : '—';
}

function DecisionCell({ d }: { d: Decision }) {
  return (
    <span className="block min-w-[220px]">
      <span
        className={`ml-1 rounded px-1.5 py-0.5 text-[10px] font-black ${URGENCY_CLS[d.urgency]}`}
      >
        {URGENCY_LABEL[d.urgency]}
      </span>
      <b className={TONE_TEXT[DECISION_META[d.key].tone]}>{d.label}</b>
      <span className="block text-[11px] opacity-70">{d.why}</span>
    </span>
  );
}

type Decided<T> = { r: T; d: Decision };
type LoadedList = {
  rows: unknown[];
  totals: { count: number; value: number } | null;
  sales_since: string | null;
};
/** القوايم اللي اتحمّلت (لكل فرع وملف)، عشان التنقل بين التابات مايعيدش التحميل. null = التحديث مش متطبق. */
const listCache = new Map<string, LoadedList | null>();

function ActionTable<L extends ActionList>({
  list,
  rows,
  data,
  branch,
  q,
  note,
  cols,
  rowTone,
}: {
  list: L;
  rows: ActionListRow[L][];
  data: InventoryOverview;
  branch: string;
  q: string;
  note: ReactNode;
  cols: (
    since: string | null
  ) => Array<{ header: string; cell: (r: ActionListRow[L]) => ReactNode }>;
  rowTone?: (r: ActionListRow[L]) => string;
}) {
  type Row = ActionListRow[L];
  const spec = SPECS[list] as unknown as {
    title: string;
    decide: (r: Row, since?: string | null) => Decision;
    text: (r: Row) => string;
    money: (r: Row) => number;
    moneyLabel: string;
  };
  // التفاصيل (آخر بيع، الصلاحية، المورد…) بتتحمّل لما التاب يتفتح بس، عشان تحميل الصفحة يفضل سريع.
  const key = `${list}|${branch}|${data.upload.at ?? data.upload.day}`;
  // الحالة مربوطة بالمفتاح: لما التاب يتغيّر نفس المكوّن بيتعاد استخدامه، ومن غير كده كان أول رسم
  // بيطبّق قواعد التاب الجديد على صفوف التاب القديم (الأوفر ستوك على الرواكد) والصفحة توقع.
  const [state, setState] = useState<{ key: string; v: LoadedList | null | undefined }>(() => ({
    key,
    v: listCache.get(key),
  }));
  const loaded = state.key === key ? state.v : listCache.get(key);
  const [detailError, setDetailError] = useState(false);
  useEffect(() => {
    if (listCache.has(key)) {
      setState({ key, v: listCache.get(key) });
      return;
    }
    let off = false;
    setState({ key, v: undefined });
    setDetailError(false);
    loadActionList(list, branch || null, 400)
      .then((res) => {
        const v = res as LoadedList | null;
        if (v && !off) listCache.set(key, v);
        if (!off) setState({ key, v });
      })
      .catch(() => {
        if (!off) {
          setDetailError(true);
          setState({ key, v: null });
        }
      });
    return () => {
      off = true;
    };
  }, [key, list, branch]);
  const baseRows = (loaded?.rows as Row[] | undefined) ?? rows;
  const since = loaded?.sales_since ?? null;
  const decided = useMemo<Decided<Row>[]>(
    () => baseRows.map((r) => ({ r, d: spec.decide(r, since) })),
    [baseRows, spec, since]
  );
  const [picked, setPicked] = useState<{ list: string; key: DecisionKey | 'urgent' | null }>({
    list,
    key: null,
  });
  // فلتر القرار بيرجع «الكل» لما التاب يتغيّر.
  const pick = picked.list === list ? picked.key : null;
  const setPick = (k: DecisionKey | 'urgent' | null) => setPicked({ list, key: k });
  const groups = useMemo(() => {
    const m = new Map<DecisionKey, { n: number; v: number }>();
    for (const x of decided) {
      const g = m.get(x.d.key) ?? { n: 0, v: 0 };
      g.n += 1;
      g.v += spec.money(x.r);
      m.set(x.d.key, g);
    }
    return [...m.entries()].sort((a, b) => b[1].v - a[1].v);
  }, [decided, spec]);
  const urgent = decided.filter((x) => x.d.urgency === 1).length;
  const shownRows = useMemo(
    () => (pick ? decided.filter((x) => matchesActionDecision(x.d, pick)) : decided),
    [decided, pick]
  );
  const chip = (key: DecisionKey | 'urgent' | null, label: ReactNode) => (
    <button
      key={String(key)}
      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
        pick === key
          ? 'border-[var(--dawaa-theme-primary)] bg-[var(--dawaa-theme-primary)] text-white'
          : 'border-[var(--dawaa-theme-border)]'
      }`}
      onClick={() => setPick(pick === key ? null : key)}
    >
      {label}
    </button>
  );
  const toolbar = decided.length ? (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {chip(null, `الكل ${n(decided.length)}`)}
      {urgent ? chip('urgent', `النهارده ${n(urgent)}`) : null}
      {groups.map(([k, g]) =>
        chip(
          k,
          <>
            {DECISION_META[k].title} {n(g.n)} · {money(g.v)}
          </>
        )
      )}
    </div>
  ) : null;

  const xcols: Column<Decided<Row>>[] = [
    ...cols(since).map((c) => ({ header: c.header, cell: (x: Decided<Row>) => c.cell(x.r) })),
    { header: 'القرار', cell: (x) => <DecisionCell d={x.d} /> },
  ];

  return (
    <DataTable<Decided<Row>>
      rows={shownRows}
      q={q}
      text={(x) => `${spec.text(x.r)} ${x.d.label}`}
      exportName={spec.title}
      note={
        loaded === undefined ? (
          <>
            {note} <Loader2 size={12} className="inline animate-spin" /> بيحمّل آخر بيع والصلاحية…
          </>
        ) : loaded === null ? (
          <>
            {note}{' '}
            <b className={TONE_TEXT.warning}>
              {detailError ? 'تعذّر تحميل التفاصيل الكاملة.' : 'التفاصيل الكاملة غير متاحة حاليًا.'}{' '}
              الظاهر من ملخص الرصيد.
            </b>
          </>
        ) : (
          note
        )
      }
      toolbar={toolbar}
      total={pick ? null : (loaded?.totals?.count ?? null)}
      rowTone={rowTone ? (x) => rowTone(x.r) : undefined}
      cols={xcols}
      onExport={async () => {
        const res = await exportActionList({
          list,
          branch: branch || null,
          day: data.upload.day,
          q,
          fallbackRows: baseRows,
          decisionFilter: pick,
          salesSince: since,
        });
        toast.success(
          res.full
            ? `اتصدر ${n(res.rows)} صنف في الإكسيل`
            : `اتصدر ${n(res.rows)} صنف (اللي في الصفحة بس، القايمة الكاملة لسه مستنية تحديث قاعدة البيانات)`
        );
      }}
    />
  );
}

const item = (code: string, name: string, sub?: string | null) => (
  <span>
    <span className="font-bold" dir="auto">
      {name}
    </span>{' '}
    <span className="text-xs opacity-60">({code})</span>
    {sub ? <span className="block text-[11px] opacity-60">{sub}</span> : null}
  </span>
);
const branchCol = <T extends { branch: string }>(): Column<T> => ({
  header: 'الفرع',
  cell: (r) => short(r.branch),
  excel: (r) => r.branch,
  width: 10,
});

const ORDER_FILTERS = {
  all: { label: 'الكل', match: () => true },
  out: { label: 'نفد الرصيد', match: (r: InvOrder) => r.out },
  requests: { label: 'عليه طلب عميل', match: (r: InvOrder) => r.requests > 0 },
  transfer: { label: 'متاح للتحويل', match: (r: InvOrder) => r.transfer_qty > 0 },
  buy: { label: 'يحتاج شراء', match: (r: InvOrder) => r.buy_qty > 0 },
  over: { label: 'خارج الميزانية', match: (r: InvOrder) => r.buy_qty > 0 && r.cost > 0 && !r.in_budget },
  unpriced: { label: 'تكلفة غير متاحة', match: (r: InvOrder) => r.buy_qty > 0 && r.cost <= 0 },
  estimated: { label: 'تكلفة تقديرية تحتاج تأكيد', match: (r: InvOrder) => r.buy_qty > 0 && r.cost_source === 'estimated_from_price' },
};

type OrderFilter = keyof typeof ORDER_FILTERS;
type OrderSort = 'priority' | 'cost' | 'rate' | 'name';
const ORDER_PAGE_SIZE = 30;
const orderRowKey = (r: InvOrder) => JSON.stringify([r.branch, r.code]);

function OrderDecision({ row, budget }: { row: InvOrder; budget: number | null }) {
  const labels: { label: string; tone: Tone }[] = [];
  if (row.requests > 0) labels.push({ label: 'عليه طلب عميل', tone: 'info' });
  if (row.out) labels.push({ label: row.qty < 0 ? 'رصيد سالب' : 'نفد الرصيد', tone: 'danger' });
  if (row.transfer_qty > 0) labels.push({ label: 'متاح للتحويل', tone: 'info' });
  if (row.buy_qty > 0) labels.push({ label: 'شراء مقترح', tone: 'success' });
  if (row.buy_qty > 0 && row.cost_source==='estimated_from_price') labels.push({label:'تكلفة تقديرية',tone:'warning'});
  if (row.buy_qty > 0 && row.cost <= 0) labels.push({ label: 'راجع التكلفة', tone: 'warning' });
  else if (budget != null && row.buy_qty > 0 && !row.in_budget)
    labels.push({ label: 'خارج الميزانية', tone: 'danger' });
  return (
    <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1">
      {labels.map(({ label, tone }) => (
        <span key={label} className={`text-[11px] font-bold ${TONE_TEXT[tone]}`}>{label}</span>
      ))}
    </div>
  );
}

function OrderMetric({ label, value, tone }: { label: string; value: ReactNode; tone?: Tone }) {
  return (
    <div className="min-w-0 rounded-lg bg-[var(--dawaa-theme-surface)] px-2 py-2 text-center lg:bg-transparent">
      <span className="block text-[11px] font-bold opacity-70 lg:hidden">{label}</span>
      <b className={`block break-words text-sm tabular-nums ${tone ? TONE_TEXT[tone] : ''}`}>{value}</b>
    </div>
  );
}

function orderBudgetLabel(row: InvOrder, budget: number | null) {
  if (row.buy_qty <= 0 || budget == null) return '—';
  if (row.cost <= 0) return 'التكلفة غير متاحة';
  return row.in_budget ? 'داخل الميزانية' : 'خارج الميزانية';
}

function OrdersTable({ data, q, branch }: { data: OrderInputs; q: string; branch: string }) {
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [planDays,setPlanDays]=useState(7);
  const [planScope,setPlanScope]=useState<PurchaseDecision|'all'>('buy');
  const [group,setGroup]=useState<PurchaseGroup|'all'>('all');
  const [localBranch, setLocalBranch] = useState('');
  const [sort, setSort] = useState<OrderSort>('priority');
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [full,setFull]=useState<FullInventoryOrders|null>(null);
  const [overrides,setOverrides]=useState<PurchaseCategoryOverrides>({});
  const [categoryBusy,setCategoryBusy]=useState(false);
  const [categoryEdit,setCategoryEdit]=useState<{code:string;name:string;value:PurchaseGroup|''}|null>(null);
  const [fullBusy,setFullBusy]=useState(true);
  const [fullError,setFullError]=useState<string|null>(null);
  const [retryFull,setRetryFull]=useState(0);
  useEffect(()=>{
    let current=true;
    setFull(null);setFullBusy(true);setFullError(null);
    void Promise.all([loadFullInventoryOrders({branch:branch||null,budget:data.budget,coverDays:data.cover_days,day:data.upload.day}),loadPurchaseCategories()]).then(([value,saved])=>{if(current){setOverrides(saved);setFull(value);}}).catch(e=>{if(current)setFullError(e instanceof Error?e.message:String(e));}).finally(()=>{if(current)setFullBusy(false);});
    return ()=>{current=false;};
  },[data,branch,retryFull]);
  const rows:InvOrder[] = full?.orders ?? [];
  const orderTotals=full?.order_totals??[];
  const previewLimitReached = !full;
  const fullLabel='الطلبية الكاملة';
  const plans=useMemo(()=>full?buildPurchasePlan(full.orders,planDays,data.budget,overrides):new Map<InvOrder,SmartPurchase>(),[full,planDays,data.budget,overrides]);
  const branchRows = useMemo(() => localBranch ? rows.filter(r => r.branch === localBranch) : rows, [rows, localBranch]);
  const planRows=useMemo(()=>branchRows.filter(r=>!full||((planScope==='all'||plans.get(r)?.decision===planScope)&&(group==='all'||plans.get(r)?.group===group))),[branchRows,full,plans,planScope,group]);
  const decisionCounts=useMemo(()=>{const counts={buy:0,review:0,defer:0,transfer:0};for(const r of branchRows){const p=plans.get(r);if(p)counts[p.decision]++;}return counts;},[branchRows,plans]);
  const counts = useMemo(() => {
    const result = {} as Record<OrderFilter, number>;
    for (const key of Object.keys(ORDER_FILTERS) as OrderFilter[]) {
      result[key] = key === 'over' && data.budget == null ? 0 : planRows.filter(ORDER_FILTERS[key].match).length;
    }
    return result;
  }, [planRows, data.budget]);
  const searched = useMemo(() => {
    const term = q.trim().toLowerCase();
    const result = planRows.filter(r => !(filter === 'over' && data.budget == null) && ORDER_FILTERS[filter].match(r) &&
      (!term || `${r.code} ${r.name} ${r.company ?? ''} ${r.branch}`.toLowerCase().includes(term)));
    if (sort === 'cost') result.sort((a, b) => (plans.get(b)?.cost??0) - (plans.get(a)?.cost??0));
    if (sort === 'rate') result.sort((a, b) => b.rate30 - a.rate30);
    if (sort === 'name') result.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    return result;
  }, [planRows, filter, q, sort, data.budget, plans]);
  const pages = Math.max(1, Math.ceil(searched.length / ORDER_PAGE_SIZE));
  const activePage = Math.min(page, pages);
  const first = (activePage - 1) * ORDER_PAGE_SIZE;
  const visible = searched.slice(first, first + ORDER_PAGE_SIZE);
  const knownCost = searched.reduce((sum, r) => sum + (r.buy_qty > 0 && r.cost > 0 ? (r.buy_cost_exact??r.buy_cost) : 0), 0);
  const estimatedCount=searched.filter(r=>r.buy_qty>0&&r.cost_source==='estimated_from_price').length;
  const missingCost = searched.filter(r => r.buy_qty > 0 && r.cost <= 0).length;

  useEffect(() => { setPage(1); setExpanded(null); }, [q, filter, localBranch, sort, data.upload.day, planScope, group, planDays]);

  async function commitCategory() {
    if(!categoryEdit||categoryBusy)return;
    const edit=categoryEdit;
    setCategoryBusy(true);
    try {
      const saved=await savePurchaseCategory(edit.code,edit.value||null);
      setOverrides(prev=>{const next={...prev};if(saved.category===null)delete next[saved.product_code];else Object.defineProperty(next,saved.product_code,{value:saved.category,enumerable:true,writable:true,configurable:true});return next;});
      setCategoryEdit(null);
      toast.success('تم حفظ التصنيف وإعادة حساب المقترح للفرعين');
    } catch(e){toast.error(e instanceof Error?e.message:String(e));} finally{setCategoryBusy(false);}
  }

  async function exportOrders(allForReview=false) {
    if (!full) return;
    const exportRows=allForReview?branchRows:searched;
    if(!exportRows.length)return;
    setExporting(true);
    try {
      const cols: Col<InvOrder>[] = [
        { header: 'كود الصنف', width: 15, value: r => r.code },
        { header: 'اسم الصنف', width: 44, value: r => r.name },
        { header: 'الشركة', width: 25, value: r => r.company },
        { header: 'الفرع', width: 16, value: r => r.branch },
        { header: 'تصنيف الصنف', width: 24, value: r => plans.get(r)?.group??null },
        { header: 'مصدر التصنيف', width: 20, value: r => Object.prototype.hasOwnProperty.call(overrides,r.code)?'تعديل إداري محفوظ':'اقتراح من الاسم' },
        { header: 'قرار المراجعة المقترح', width: 25, value: r => PURCHASE_DECISIONS[plans.get(r)?.decision??'review'] },
        { header: 'الكمية المقترحة الآن', width: 21, value: r => plans.get(r)?.qty??0 },
        { header: 'تكلفة الشراء الآن', width: 19, value: r => plans.get(r)?.cost??0 },
        { header: 'الكمية المعتمدة بعد المراجعة', width: 25, value: () => null },
        { header: 'سبب القرار', width: 48, value: r => plans.get(r)?.reason??null },
        { header: 'الرصيد الحالي', width: 15, value: r => r.qty },
        { header: 'الاحتياج', width: 13, value: r => r.need },
        { header: 'تحويل نظري سابق', width: 21, value: r => r.transfer_qty },
        { header: 'تحويل مقترح بعد فحص الصلاحية', width: 27, value: r => r.verified_transfer_qty??null },
        { header: 'مصدر وتواريخ التشغيلات المقترحة', width: 65, value: r => r.verified_transfer_lots?.map(l=>`${l.store} | ${l.expiry} | ${l.qty}`).join(' ؛ ')??null },
        { header: 'رصيد بعد استبعاد المنتهي (بلا تاريخ ضمن الرصيد)', width: 25, value: r => r.usable_qty??null },
        { header: 'منتهي الصلاحية', width: 18, value: r => r.expired_qty??null },
        { header: 'رصيد بلا تاريخ', width: 18, value: r => r.undated_qty??null },
        { header: 'آخر فاتورة شراء مستوردة', width: 23, value: r => r.last_purchase_invoice_day??null },
        { header: 'آخر مورد مسجل', width: 25, value: r => r.last_purchase_supplier??null },
        { header: 'آخر مخزن فاتورة', width: 25, value: r => r.last_purchase_store??null },
        { header: 'عدد فواتير آخر 7 أيام', width: 22, value: r => r.purchase_invoice_count7??null },
        { header: 'كمية فواتير 7 أيام (وحدة الفاتورة)', width: 27, value: r => r.purchase_invoice_qty7??null },
        { header: 'طلبات مرتبطة بكود أو اسم مطابق', width: 26, value: r => r.linked_requests??null },
        { header: 'كمية طلبات العملاء المؤكدة للمراجعة', width: 27, value: r => r.confirmed_request_qty??null },
        { header: 'طلبات بلا كمية مؤكدة', width: 22, value: r => r.requests_missing_qty??null },
        { header: 'طلبيات مورد معلقة', width: 22, value: r => r.pending_supplier_lines??null },
        { header: 'المورد والمرجع والكمية المعلقة بوحدتها', width: 55, value: r => r.pending_supplier_orders?.map(p=>p.supplier+' | '+p.reference+' | '+p.remaining_qty+' '+p.unit).join(' ؛ ')??null },
        { header: 'شراء نظري (ليس أمراً)', width: 21, value: r => r.buy_qty },
        { header: 'تكلفة الوحدة', width: 16, value: r => r.cost > 0 ? r.cost : null },
        { header: 'تكلفة الشراء التقديرية', width: 21, value: r => r.buy_qty > 0 && r.cost > 0 ? (r.buy_cost_exact??r.buy_cost) : null },
        { header: 'مصدر التكلفة', width: 25, value: r => r.cost_source==='estimated_from_price'?'تقدير من سعر البيع':r.cost_source==='stock_cost'?'تكلفة مسجلة':'غير متاحة' },
        { header: 'رصيد الفرع الآخر', width: 16, value: r => r.other_qty??null },
        { header: 'رصيد مخزن الدكتور', width: 18, value: r => r.doctor_qty??null },
        { header: 'رصيد الصيدلية', width: 18, value: r => r.main_qty??null },
        { header: 'رصيد الإكسبير (مستبعد)', width: 20, value: r => r.expiry_qty??null },
        { header: 'رصيد صيدلية الفرع الآخر', width: 22, value: r => r.other_main_qty??null },
        { header: 'مخزن الدكتور الآخر', width: 20, value: r => r.other_doctor_qty??null },
        { header: 'فائض قابل للتحويل', width: 20, value: r => r.other_spare??null },
        { header: 'كفاية الرصيد بالأيام', width: 21, value: r => r.days_cover??null },
        { header: 'كمية بيع 30 يوم', width: 19, value: r => r.q30??null },
        { header: 'كمية بيع 90 يوم', width: 19, value: r => r.q90??null },
        { header: 'آخر بيع', width: 16, value: r => r.last_sale??null },
        { header: 'آخر شراء مسجل', width: 18, value: r => r.last_buy??null },
        { header: 'ميزانية الاحتياج النظري', width: 24, value: r => orderBudgetLabel(r, data.budget) },
        { header: 'معدل البيع / شهر', width: 19, value: r => r.rate30 },
        { header: 'فواتير آخر 90 يوم', width: 19, value: r => r.n90 },
        { header: 'طلبات العملاء', width: 17, value: r => r.requests },
      ];
      const branches = Array.from(new Set(exportRows.map(r => r.branch)));
      const title = `مراجعة الطلبية — ${data.upload.day} — مقترح شراء ${planDays} أيام — احتياج نظري ${data.cover_days} يوم — ${allForReview?'كل قرارات نطاق الفرع': 'نتائج العرض'} — التصنيف التلقائي مبدئي والتعديل الإداري محفوظ حسب الكود. مقترح الشراء مشروط بتنفيذ التحويلات الصالحة المقترحة. فاتورة الشراء دليل مسجل وليست تأكيد استلام. لا أمر شراء تلقائي.`;
      const rank:Record<PurchaseDecision,number>={buy:0,review:1,transfer:2,defer:3};
      const sheets=branches.flatMap(b=>PURCHASE_GROUPS.map(g=>({name:`${short(b)} - ${g}`,rows:exportRows.filter(r=>r.branch===b&&plans.get(r)?.group===g).sort((a,z)=>rank[plans.get(a)!.decision]-rank[plans.get(z)!.decision]),cols:cols as Col<never>[]})));
      download(await exportSheets(sheets,title), `مراجعة-الطلبية-${data.upload.day}.xlsx`);
      toast.success(`اتصدر ${n(exportRows.length)} سطر موزعين حسب الفرع ونوع الصنف`);
    } catch (e) { toast.error(e instanceof Error ? e.message : String(e)); }
    finally { setExporting(false); }
  }

  if(!full)return <div className="rounded-xl border p-4 text-sm">{fullBusy?<span className="flex items-center gap-2"><Loader2 size={16} className="animate-spin"/> جاري حساب الطلبية الكاملة بالأدلة…</span>:<><p>{fullError||'الطلبية الكاملة غير متاحة'}</p><button className="btn-secondary mt-2" onClick={()=>setRetryFull(v=>v+1)}>إعادة المحاولة</button></>}</div>;
  return (
    <div className="space-y-4">

      <div className="grid gap-3 xl:grid-cols-2">
        {orderTotals.map(order => (
          <section key={order.branch} className="rounded-2xl border border-[var(--dawaa-theme-border)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-black">{order.branch}</h3>
              <span className="text-[11px] font-bold opacity-70">الشراء المقترح الآن · {planDays} أيام</span>
            </div>
            <div className="mt-3 text-2xl font-black tabular-nums text-[var(--dawaa-status-success-text)]">{money(rows.filter(r=>r.branch===order.branch).reduce((s,r)=>s+(plans.get(r)?.cost??0),0))}</div>
            <p className="mt-1 text-xs opacity-75">{n(rows.filter(r=>r.branch===order.branch&&plans.get(r)?.decision==='buy').length)} صنف مقترح للشراء بعد المراجعة · ليس أمر شراء</p>
            <div className="mt-2 grid grid-cols-2 gap-2"><Stat label="تحويل مقترح" value={n(rows.filter(r=>r.branch===order.branch&&plans.get(r)?.decision==='transfer').length)} sub="قرار التحويل بعد المراجعة"/><Stat label="يحتاج مراجعة" value={n(rows.filter(r=>r.branch===order.branch&&plans.get(r)?.decision==='review').length)} sub="لا يُشترى تلقائياً"/></div>
            <details className="mt-2 rounded-lg border p-2"><summary className="cursor-pointer text-xs font-bold">الاحتياج النظري للمقارنة فقط</summary><p className="mt-2 text-xs">{money(order.cost)} · {n(order.lines)} صنف شراء · {n(order.transfer_lines)} تحويل نظري · {n(data.cover_days)} يوم. هذا ليس المقترح الحالي.</p></details>
            {orderTotals.length > 1 && <button type="button"
              className="btn-secondary mt-3 w-full text-xs"
              aria-pressed={localBranch === order.branch}
              onClick={() => setLocalBranch(localBranch === order.branch ? '' : order.branch)}>
              {localBranch === order.branch ? 'عرض الفرعين' : `عرض أصناف ${short(order.branch)}`}
            </button>}
          </section>
        ))}
      </div>
      <section className="rounded-2xl border border-[var(--dawaa-theme-border)] p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-black">قرارات الطلبية</h3>
            <p className="text-xs opacity-75">{localBranch || (orderTotals.length === 1 ? orderTotals[0].branch : 'كل الفروع المعروضة')} · الأعداد من {fullLabel}</p>
          </div>
          <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary inline-flex items-center gap-1.5 text-xs" disabled={!full||!branchRows.length||exporting||categoryBusy} onClick={()=>void exportOrders(true)}><Download size={15}/> إكسيل المراجعة حسب النوع ({n(branchRows.length)})</button>
          <button type="button" className="btn-secondary inline-flex items-center gap-1.5 text-xs"
            disabled={!searched.length || exporting || !full || categoryBusy} onClick={() => void exportOrders()}>
            {exporting ? <Loader2 size={15} className="animate-spin"/> : <Download size={15}/>}
            تصدير نتائج العرض ({n(searched.length)})
          </button></div>
        </div>
        {previewLimitReached && <div className="rounded-xl bg-[var(--dawaa-status-warning-bg)] px-3 py-2 text-xs font-bold text-[var(--dawaa-status-warning-text)]">
          {fullBusy?'جاري تحميل الطلبية الكاملة مع تفاصيل الأرصدة والتكلفة…':fullError||'الطلبية الكاملة غير متاحة'} · المعاينة الأولية فقط، والتصدير متوقف حتى اكتمال التحميل.
          {!fullBusy&&<button type="button" className="btn-secondary ms-2 text-xs" onClick={()=>setRetryFull(v=>v+1)}>إعادة المحاولة</button>}
        </div>}
        {full&&<section className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 space-y-2">
          <h4 className="font-black text-sm">ربط الطلبية بالمخزون والتحويلات وطلبات العملاء والمشتريات</h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Stat label="تحويلات صالحة مقترحة بالفرعين" value={n(full.link_summary.transfer_recommended_count)} />
            <Stat label="بنود طلب عميل مرتبطة" value={n(full.link_summary.matched_items)} sub="ربط إداري أو كود معروف أو اسم كامل فريد" />
            <Stat label="بنود تحتاج ربط الصنف" value={n(full.link_summary.unmatched_items)} sub="لا تدخل تلقائياً في كمية الشراء" />
            <Stat label="آخر فاتورة شراء مستوردة" value={dm(full.link_summary.purchase_lines_latest)} />
          </div>
          <p className="text-xs opacity-75">الشراء مشروط بتنفيذ التحويل الصالح المقترح أولاً؛ لم يتم تسجيل نقل فعلي. سجل الطلبيات المسجلة للموردين: {n(full.link_summary.supplier_order_records)} · أكواد لها طلبية معلقة: {n(full.link_summary.tracked_pending_codes)}. نوقف اقتراح تكرار شراء الصنف للمراجعة، دون اعتبار الكمية المعلقة رصيدًا أو استلامًا.</p>
          {full.link_summary.matched_request_stock.length>0&&<details className="rounded-lg border p-2"><summary className="cursor-pointer text-xs font-bold">طلبات العملاء المرتبطة بالرصيد (منها {n(full.link_summary.matched_outside_order)} كود وفرع خارج قائمة الاحتياج النظري)</summary>{full.link_summary.matched_request_stock.map(r=><div key={r.branch+'|'+r.code} className="border-t py-2 text-xs">{r.branch} · كود {r.code} · {n(r.requests)} طلب · رصيد بعد استبعاد المنتهي {n(r.usable_qty,2)} · تحويل صالح مقترح {n(r.transfer_qty,2)} · الكمية المؤكدة للمراجعة {n(r.confirmed_qty,2)} · {n(r.unknown_qty)} بند بلا كمية مؤكدة. مراجعة خدمة العملاء مطلوبة.</div>)}</details>}
        </section>}
        {full&&<div className="space-y-3 rounded-xl border border-[var(--dawaa-theme-border)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-black">الشراء الواقعي للمراجعة</h4><label className="flex items-center gap-2 text-xs font-bold">تغطية الشراء الآن<select className="input-field !w-auto" value={planDays} onChange={e=>setPlanDays(Number(e.target.value))}>{[7,14,21].filter(d=>d<=Math.max(7,data.cover_days)).map(d=><option key={d} value={d}>{d} أيام</option>)}</select></label></div>
          <p className="text-xs opacity-75">اقتراح محافظ حسب البيع والرصيد بعد استبعاد المنتهي والتحويل الصالح المقترح والتكلفة. الكمية مشروطة بتنفيذ التحويل ومراجعة الفواتير الحديثة؛ لا تعتبر التحويل منفذاً. السقف المالي لكل فرع لا يُستهدف استهلاكه بالكامل. تصنيف الاسم مبدئي، والتعديل اليدوي محفوظ للفرعين؛ المراجعة ضرورية خصوصًا للطلبات الخاصة والأصناف الحرجة.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="نوع القرار">{(['buy','review','transfer','defer','all'] as const).map(k=><button key={k} type="button" aria-pressed={planScope===k} className={`rounded-lg border px-3 py-2 text-xs font-bold ${planScope===k?'border-[var(--dawaa-theme-primary)] bg-[var(--dawaa-theme-primary)] text-white':'border-[var(--dawaa-theme-border)]'}`} onClick={()=>{setPlanScope(k);setFilter('all');}}>{k==='all'?'كل الاحتياج':PURCHASE_DECISIONS[k]} · {n(k==='all'?branchRows.length:decisionCounts[k])}</button>)}</div>
          <button type="button" className="btn-secondary text-xs" onClick={()=>{setPlanScope('all');setFilter('all');setGroup('غير مؤكد - مراجعة');}}>مراجعة التصنيفات غير المؤكدة · {n(branchRows.filter(r=>plans.get(r)?.group==='غير مؤكد - مراجعة').length)} سطر</button>
          <label className="flex flex-wrap items-center gap-2 text-xs font-bold">نوع الصنف<select className="input-field !w-auto" value={group} onChange={e=>setGroup(e.target.value as PurchaseGroup|'all')}><option value="all">كل الأنواع</option>{PURCHASE_GROUPS.map(g=><option key={g} value={g}>{g}</option>)}</select></label>
        </div>}
        <details className="rounded-xl border border-[var(--dawaa-theme-border)] p-3"><summary className="cursor-pointer text-xs font-bold">فلاتر الاحتياج النظري</summary><div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="فلترة قرارات الطلبية">
          {(Object.keys(ORDER_FILTERS) as OrderFilter[]).map(key => (
            <button key={key} type="button" aria-pressed={filter === key} disabled={key === 'over' && data.budget == null} onClick={() => setFilter(key)}
              className={`rounded-xl border px-3 py-2 text-xs font-bold ${filter === key
                ? 'border-[var(--dawaa-theme-primary)] bg-[var(--dawaa-theme-primary)] text-white'
                : 'border-[var(--dawaa-theme-border)] hover:bg-[var(--dawaa-theme-soft)]'}`}>
              {ORDER_FILTERS[key].label} <span className="ms-1 tabular-nums">{key === 'over' && data.budget == null ? '—' : n(counts[key])}</span>
            </button>
          ))}
        </div></details>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Stat label="نتائج الفلتر والبحث" value={n(searched.length)} />
          <Stat label={full?'تكلفة الشراء المقترح الآن':'تكلفة المعاينة النظرية'} value={money(full?searched.reduce((s,r)=>s+(plans.get(r)?.cost??0),0):knownCost)} />
          <Stat label="تكلفة غير متاحة" value={n(missingCost)} sub={full ? `${n(estimatedCount)} صنف بتكلفة مقدرة من سعر البيع` : 'التكلفة غير المتاحة لا تدخل في الإجمالي'} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold">عرض {searched.length ? n(first + 1) : '٠'}–{n(first + visible.length)} من {n(searched.length)}</span>
          <label className="flex items-center gap-2">ترتيب
            <select className="input-field !w-auto" value={sort} onChange={e => setSort(e.target.value as OrderSort)}>
              <option value="priority">أولوية السيرفر</option>
              <option value="cost">أعلى تكلفة شراء</option>
              <option value="rate">أعلى معدل بيع</option>
              <option value="name">اسم الصنف</option>
            </select>
          </label>
        </div>
        <div className="overflow-hidden rounded-xl border border-[var(--dawaa-theme-border)]">
          <div className="hidden items-center gap-2 bg-[var(--dawaa-theme-soft)] px-3 py-2.5 text-center text-xs font-black lg:grid lg:grid-cols-[minmax(0,2.5fr)_0.8fr_0.8fr_0.8fr_1.1fr]">
            <span className="text-right">الصنف والفرع</span><span>الرصيد</span><span>تحويل صالح مقترح</span><span>شراء الآن</span><span>تكلفة الآن</span>
          </div>
          {!visible.length && <div className="p-4"><EmptyState label={q ? 'لا توجد نتائج للبحث في القائمة الحالية' : 'لا توجد أصناف في هذا الفلتر'} /></div>}
          {visible.map(row => {
            const key = orderRowKey(row);
            const plan=plans.get(row);
            return (
              <div key={key} className="border-t border-[var(--dawaa-theme-border)] first:border-t-0">
                <button type="button" aria-expanded={expanded === key} onClick={() => setExpanded(expanded === key ? null : key)}
                  className="grid w-full grid-cols-4 items-center gap-2 px-3 py-3 text-right hover:bg-[var(--dawaa-theme-soft)] lg:grid-cols-[minmax(0,2.5fr)_0.8fr_0.8fr_0.8fr_1.1fr]">
                  <div className="col-span-4 min-w-0 lg:col-span-1">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 text-xs opacity-60">{expanded === key ? '▾' : '◂'}</span>
                      <div className="min-w-0">
                        <div className="break-words text-sm font-black" dir="auto">{row.name}</div>
                        <div className="mt-0.5 text-xs opacity-75">{short(row.branch)} · <bdi>{row.code}</bdi>{row.company ? ` · ${row.company}` : ''}</div>
                        {plan?<div className="mt-1 text-xs font-bold"><span className={plan.decision==='buy'?TONE_TEXT.success:plan.decision==='review'?TONE_TEXT.warning:'opacity-75'}>{PURCHASE_DECISIONS[plan.decision]}</span> · {plan.group}<span className="ms-1 opacity-75">· {Object.prototype.hasOwnProperty.call(overrides,row.code)?'تصنيف محفوظ':'اقتراح تلقائي'}</span><div className="mt-0.5 font-normal opacity-75">{plan.reason}</div></div>:<OrderDecision row={row} budget={data.budget}/>}
                      </div>
                    </div>
                  </div>
                  <OrderMetric label="الرصيد" value={n(row.qty,2)} tone={row.out ? 'danger' : undefined}/>
                  <OrderMetric label="تحويل صالح مقترح" value={row.linked_evidence?<><span className="block">{n(row.verified_transfer_qty,2)}</span>{(row.verified_transfer_qty??0)>0&&<span className="block text-[10px] font-normal">من {row.branch==='فرع شكري'?'الشامي':'شكري'} إلى {short(row.branch)}</span>}</> : '—'} tone={(row.verified_transfer_qty??0)>0?'info':undefined}/>
                  <OrderMetric label="شراء الآن" value={plan?n(plan.qty,2):'—'} tone={plan&&plan.qty>0?'success':undefined}/>
                  <OrderMetric label="تكلفة الآن" value={plan&&plan.qty>0?money(plan.cost):'—'} />
                </button>
                {expanded === key && <div className="grid grid-cols-2 gap-2 border-t border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-soft)] p-3 sm:grid-cols-3 xl:grid-cols-6">
                  {full&&<div className="col-span-full rounded-xl border border-[var(--dawaa-theme-border)] p-3 flex flex-wrap items-center justify-between gap-2"><div><div className="text-xs font-black">تصنيف الصنف: {plan?.group}</div><div className="text-xs opacity-75">{Object.prototype.hasOwnProperty.call(overrides,row.code)?'تعديل إداري محفوظ':'تصنيف تلقائي من الاسم'}</div></div><button type="button" className="btn-secondary text-xs" disabled={categoryBusy} onClick={()=>setCategoryEdit({code:row.code,name:row.name,value:Object.prototype.hasOwnProperty.call(overrides,row.code)?overrides[row.code]:(plan?.group??'')})}>تعديل التصنيف</button></div>}
                  {categoryEdit&&categoryEdit.code===row.code&&<div role="group" aria-label="تعديل تصنيف الصنف" className="col-span-full rounded-2xl border border-[var(--dawaa-theme-border)] p-4 space-y-3"><div className="font-black">تعديل تصنيف {categoryEdit.name} · {categoryEdit.code}</div><div className="text-xs opacity-75">اقتراح النظام: {purchaseGroup(categoryEdit.name)}. التعديل على الكود في الفرعين، ويؤثر على اقتراح الشراء والإكسيل، وليس أمر شراء.</div><select aria-label="التصنيف" className="input-field" disabled={categoryBusy} value={categoryEdit.value} onChange={e=>setCategoryEdit(prev=>prev?{...prev,value:e.target.value as PurchaseGroup|''}:null)}><option value="">الرجوع للتصنيف التلقائي</option>{PURCHASE_GROUPS.map(g=><option key={g} value={g}>{g}</option>)}</select><div className="flex gap-2"><button type="button" className="btn-primary" disabled={categoryBusy} onClick={()=>void commitCategory()}>{categoryBusy?'جاري الحفظ…':'حفظ التصنيف'}</button><button type="button" className="btn-secondary" disabled={categoryBusy} onClick={()=>setCategoryEdit(null)}>إلغاء</button></div></div>}
                  <Stat label="رصيد بعد استبعاد المنتهي" value={n(row.usable_qty,2)} sub={`بلا تاريخ ضمن الرصيد: ${n(row.undated_qty,2)}`} />
                  <Stat label="منتهي الصلاحية" value={n(row.expired_qty,2)} />
                  <Stat label="تحويل صالح مقترح" value={n(row.verified_transfer_qty,2)} sub="غير منفذ" />
                  <Stat label="آخر فاتورة شراء مسجلة" value={dm(row.last_purchase_invoice_day)} sub={row.last_purchase_supplier??undefined}/>
                  <Stat label="مكان آخر فاتورة شراء" value={row.last_purchase_store??'—'} />
                  <Stat label="فواتير شراء آخر 7 أيام" value={n(row.purchase_invoice_count7)} sub={row.purchase_invoice_qty7==null?undefined:`كمية مسجلة بوحدة الفاتورة ${n(row.purchase_invoice_qty7,2)}`}/>
                  <Stat label="طلبات عملاء مرتبطة" value={n(row.linked_requests)} sub={`بلا كمية مؤكدة: ${n(row.requests_missing_qty)}`}/>
                  <Stat label="كمية مؤكدة من طلبات العملاء" value={n(row.confirmed_request_qty,2)} sub="للمراجعة؛ لا تُضاف آليًا للاحتياج"/>
                  {row.pending_supplier_orders?.length?<div className="col-span-full rounded-lg border p-3 text-xs"><b>طلبيات مورد معلقة — لا تكرر الشراء قبل المراجعة</b>{row.pending_supplier_orders.map((p,i)=><div key={i} className="mt-1">{p.supplier} · {p.reference} · متبقٍ {n(p.remaining_qty,2)} {p.unit} · إرسال {dm(p.sent_day)} · وصول متوقع {dm(p.expected_day)}</div>)}</div>:null}
                  {row.verified_transfer_lots?.length? <div className="col-span-full rounded-lg border p-3 text-xs"><b>مصدر التحويل المقترح وتواريخ الصلاحية</b>{row.verified_transfer_lots.map((l,i)=><div key={i} className="mt-1">{l.store} · {dm(l.expiry)} · نقل {n(l.qty,2)} من {n(l.available,2)}</div>)}</div>:null}
                  <Stat label="رصيد الصيدلية" value={n(row.main_qty,2)} />
                  <Stat label="رصيد مخزن الدكتور" value={n(row.doctor_qty,2)} />
                  <Stat label="رصيد الفرع الآخر" value={n(row.other_qty,2)} sub={row.other_main_qty!=null&&row.other_doctor_qty!=null?`صيدلية ${n(row.other_main_qty,2)} · مخزن ${n(row.other_doctor_qty,2)}`:undefined}/>
                  <Stat label="فائض الفرع الآخر" value={n(row.other_spare,2)} sub="بعد احتفاظ الفرع الآخر بتغطية ١٫٥ × المدة المستهدفة"/>
                  <Stat label="كفاية الرصيد" value={row.days_cover!=null?`${n(row.days_cover,1)} يوم`:'—'} />
                  <Stat label="بيع آخر 30 يوم" value={n(row.q30,2)} />
                  <Stat label="بيع آخر 90 يوم" value={n(row.q90,2)} />
                  <Stat label="آخر بيع" value={dm(row.last_sale)} />
                  <Stat label="آخر شراء مسجل" value={dm(row.last_buy)} />
                  <Stat label="مصدر التكلفة" value={row.cost_source==='estimated_from_price'?'تقديرية من البيع':row.cost_source==='stock_cost'?'تكلفة مسجلة':row.cost_source==='unavailable'?'غير متاحة':'—'} warn={row.cost_source==='unavailable'}/>
                  <Stat label="الاحتياج الكلي النظري" value={n(row.need,2)} /><Stat label="شراء نظري" value={n(row.buy_qty,2)} />
                  <Stat label="معدل البيع / شهر" value={n(row.rate30,1)} />
                  <Stat label="فواتير ٩٠ يوم" value={n(row.n90)} />
                  <Stat label="طلبات العملاء" value={n(row.requests)} />
                  <Stat label="تكلفة الوحدة" value={row.cost > 0 ? `${n(row.cost,2)} ج` : 'غير متاحة'} />
                  <Stat label="موقف الميزانية" value={orderBudgetLabel(row,data.budget)} />
                </div>}
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="btn-secondary text-xs" disabled={activePage <= 1} onClick={() => { setPage(activePage-1); setExpanded(null); }}>السابق</button>
          <span className="text-xs font-bold">صفحة {n(activePage)} من {n(pages)}</span>
          <button type="button" className="btn-secondary text-xs" disabled={activePage >= pages} onClick={() => { setPage(activePage+1); setExpanded(null); }}>التالي</button>
        </div>
      </section>
    </div>
  );
}

function TabBody({
  data,
  tab,
  q,
  branch,
}: {
  data: InventoryOverview;
  tab: Tab;
  q: string;
  branch: string;
}) {
  if (tab === 'orders') return <OrdersTable data={data} q={q} branch={branch} />;
  if (tab === 'transfers') return <InventoryTransferWorkspace day={data.upload.day} branch={branch} q={q} />;
  if (tab === 'requests') {
    return (
      <DataTable<InvRequest>
        rows={data.requests_in_stock}
        q={q}
        exportName="طلبات العملاء اللي اتوفرت"
        text={(r) =>
          `${r.code} ${r.item} ${r.customer_name ?? ''} ${r.customer_code ?? ''} ${r.customer_phone ?? ''}`
        }
        note="تقرير قديم يعتمد على مؤشرات التوفر السابقة؛ لا تعتمد عليه للإبلاغ أو إغلاق الطلب. استخدم مراجعة ربط الطلبات ثم متابعة التوفير والبيع للتحقق من الكود والكمية والعميل."
        cols={[
          branchCol(),
          { header: 'اليوم', cell: (r) => dm(r.day), excel: (r) => r.day, width: 10 },
          {
            header: 'العميل',
            cell: (r) => (
              <span>
                <b>{r.customer_name || '—'}</b> {r.customer_code ? `(${r.customer_code})` : ''}
                {r.important ? (
                  <span className="mr-1 rounded bg-[var(--dawaa-status-success-bg)] px-1 text-[10px] font-black">
                    مهم
                  </span>
                ) : null}
                <span className="block text-[11px] opacity-60">
                  {r.customer_phone ?? ''} · {money(r.spend90)} في ٩٠ يوم
                </span>
              </span>
            ),
            excel: (r) =>
              `${r.customer_name ?? ''} ${r.customer_code ?? ''} ${r.customer_phone ?? ''}`,
            width: 24,
          },
          {
            header: 'الصنف',
            cell: (r) => item(r.code, r.item),
            excel: (r) => `${r.item} (${r.code})`,
            width: 30,
          },
          { header: 'عايز', cell: (r) => n(r.want), excel: (r) => r.want, width: 7 },
          {
            header: 'الرصيد',
            cell: (r) => <b>{n(r.stock, 1)}</b>,
            excel: (r) => r.stock,
            width: 8,
          },
          {
            header: 'الفرع التاني',
            cell: (r) => n(r.other_stock, 1),
            excel: (r) => r.other_stock,
            width: 9,
          },
          {
            header: 'نعمل إيه',
            cell: (r) => <b className={ADVICE[r.advice].tone}>{ADVICE[r.advice].label}</b>,
            excel: (r) => ADVICE[r.advice].label,
            width: 30,
          },
        ]}
      />
    );
  }
  if (tab === 'expiry') {
    return (
      <ActionTable
        list="near_expiry"
        rows={data.near_expiry}
        data={data}
        branch={branch}
        q={q}
        note="التشغيلات اللي صلاحيتها في ٦ شهور في المخزن الرئيسي ومخزن الدكتور. «مش هيتباع» = الكمية اللي فوق معدل البيع لحد قبل الانتهاء بشهر."
        rowTone={(r) => (r.days < 0 ? 'bg-[var(--dawaa-status-danger-bg)]' : '')}
        cols={(since) => [
          branchCol(),
          {
            header: 'الصنف',
            cell: (r) =>
              item(
                r.code,
                r.name,
                [r.store, r.location ? `مكانه: ${r.location}` : null].filter(Boolean).join(' · ')
              ),
          },
          {
            header: 'الصلاحية',
            cell: (r) => (
              <b className={r.days < 60 ? 'text-[var(--dawaa-status-danger-text)]' : ''}>
                {dm(r.expiry)}
                <span className="block text-[11px] font-normal">
                  {r.days < 0 ? 'خلصت' : `باقي ${n(r.days)} يوم`}
                </span>
              </b>
            ),
          },
          { header: 'الكمية', cell: (r) => n(r.qty, 1) },
          {
            header: 'البيع',
            cell: (r) => (
              <span>
                {n(r.rate30, 1)} في الشهر
                <span className="block text-[11px] opacity-60">
                  آخر بيع {sold(r.last_sale, since)}
                  {r.other_rate30 ? ` · التاني ${n(r.other_rate30, 1)}` : ''}
                </span>
              </span>
            ),
          },
          {
            header: 'مش هيتباع',
            cell: (r) =>
              r.risk_qty > 0 ? (
                <b className="text-[var(--dawaa-status-danger-text)]">
                  {n(r.risk_qty, 1)} · {money(r.risk_value)}
                </b>
              ) : (
                <span className="text-[var(--dawaa-status-success-text)]">هيتباع</span>
              ),
          },
          { header: 'المورد', cell: (r) => realSupplier(r.supplier) ?? '—' },
        ]}
      />
    );
  }
  if (tab === 'expiry_store') {
    return (
      <ActionTable
        list="expiry_store"
        rows={data.expiry_store}
        data={data}
        branch={branch}
        q={q}
        note="اللي في مخزن الإكسبير بقيمته ومورده. لو فيه تشغيلة صلاحيتها لسه بعيدة بتطلع «اتأكدي» عشان ممكن تكون اتحطت غلط."
        cols={() => [
          branchCol(),
          { header: 'الصنف', cell: (r) => item(r.code, r.name, r.company) },
          { header: 'الكمية', cell: (r) => n(r.qty, 1) },
          {
            header: 'الصلاحية',
            cell: (r) =>
              r.max_expiry && r.max_expiry !== r.expiry
                ? `${dm(r.expiry)} ← ${dm(r.max_expiry)}`
                : dm(r.expiry),
          },
          { header: 'القيمة', cell: (r) => <b>{money(r.value)}</b> },
          { header: 'المورد', cell: (r) => realSupplier(r.supplier) ?? '—' },
          {
            header: 'على الرف',
            cell: (r) =>
              r.shelf_qty ? `${n(r.shelf_qty, 1)} · بيتباع ${n(r.rate30 ?? 0, 1)} في الشهر` : '—',
          },
        ]}
      />
    );
  }
  if (tab === 'dead') {
    return (
      <ActionTable
        list="dead"
        rows={data.dead}
        data={data}
        branch={branch}
        q={q}
        note="عليه رصيد ومااتباعش ولا مرة في ٩٠ يوم (ومادخلش جديد آخر ٣٠ يوم). لكل صنف قرار: تحويل، مرتجع، صرف، أو سيبيه."
        cols={(since) => [
          branchCol(),
          {
            header: 'الصنف',
            cell: (r) =>
              item(
                r.code,
                r.name,
                [r.company, r.location ? `مكانه: ${r.location}` : null].filter(Boolean).join(' · ')
              ),
          },
          {
            header: 'الرصيد',
            cell: (r) => (
              <span>
                {n(r.qty, 1)}
                {r.doctor_qty ? (
                  <span className="block text-[11px] opacity-60">
                    منه {n(r.doctor_qty, 1)} عند الدكتور
                  </span>
                ) : null}
              </span>
            ),
          },
          { header: 'القيمة', cell: (r) => <b>{money(r.value)}</b> },
          {
            header: 'آخر بيع',
            cell: (r) => (
              <span>
                {sold(r.last_sale, since)}
                <span className="block text-[11px] opacity-60">آخر شرا {dm(r.last_buy)}</span>
              </span>
            ),
          },
          {
            header: 'أقرب صلاحية',
            cell: (r) =>
              r.nearest_expiry ? (
                <span
                  className={
                    (r.expiry_days ?? 999) < 180
                      ? 'font-bold text-[var(--dawaa-status-danger-text)]'
                      : ''
                  }
                >
                  {dm(r.nearest_expiry)}
                  <span className="block text-[11px] font-normal opacity-70">
                    {(r.expiry_days ?? 0) < 0 ? 'خلصت' : `باقي ${n(r.expiry_days)} يوم`}
                  </span>
                </span>
              ) : (
                '—'
              ),
          },
          {
            header: 'الفرع التاني',
            cell: (r) =>
              r.other_rate30 || r.other_qty ? (
                <span className={r.other_rate30 ? 'text-[var(--dawaa-status-info-text)]' : ''}>
                  بيبيع {n(r.other_rate30, 1)} · رصيد {n(r.other_qty, 1)}
                </span>
              ) : (
                '—'
              ),
          },
        ]}
      />
    );
  }
  if (tab === 'over') {
    return (
      <ActionTable
        list="over"
        rows={data.overstock}
        data={data}
        branch={branch}
        q={q}
        note="الرصيد بيكفي أكتر من ٤ شهور. «الزيادة» = اللي فوق شهرين بيع. القرار بيقولك تحوّلي ولا ترجّعي ولا توقفي الطلب لحد إمتى."
        cols={(since) => [
          branchCol(),
          { header: 'الصنف', cell: (r) => item(r.code, r.name, r.company) },
          { header: 'الرصيد', cell: (r) => n(r.qty, 1) },
          {
            header: 'البيع',
            cell: (r) => (
              <span>
                {n(r.rate30, 1)} في الشهر · يكفي {n(r.cover_days)} يوم
                <span className="block text-[11px] opacity-60">
                  آخر بيع {sold(r.last_sale, since)} · آخر شرا {dm(r.last_buy)}
                </span>
              </span>
            ),
          },
          {
            header: 'الزيادة',
            cell: (r) => (
              <b>
                {n(r.excess_qty, 1)} · {money(r.excess_value)}
              </b>
            ),
          },
          {
            header: 'أقرب صلاحية',
            cell: (r) =>
              r.nearest_expiry ? (
                <span>
                  {dm(r.nearest_expiry)}
                  {(r.risk_qty ?? 0) > 0 ? (
                    <b className="block text-[11px] text-[var(--dawaa-status-danger-text)]">
                      {n(r.risk_qty, 1)} مش هيخلصوا قبلها
                    </b>
                  ) : null}
                </span>
              ) : (
                '—'
              ),
          },
          {
            header: 'الفرع التاني',
            cell: (r) => `رصيد ${n(r.other_qty, 1)} · بيبيع ${n(r.other_rate30, 1)}`,
          },
        ]}
      />
    );
  }
  if (tab === 'count') {
    return (
      <DataTable<InvCount>
        rows={data.count}
        q={q}
        exportName="الجرد المقترح"
        text={(r) => `${r.code} ${r.name} ${COUNT_REASON[r.reason]} ${r.note}`}
        note="أصناف تتجرد الأول: السريعة الحركة، الرصيد بالسالب، القيمة العالية، والأصناف اللي ليها أكتر من كود أو أكتر من علبة (زي ٣٠ و٤٠ قرص) لأنها بتتلخبط."
        cols={[
          branchCol(),
          {
            header: 'ليه',
            cell: (r) => <b>{COUNT_REASON[r.reason]}</b>,
            excel: (r) => COUNT_REASON[r.reason],
            width: 14,
          },
          { header: 'الصنف', cell: (r) => item(r.code, r.name), excel: (r) => r.name, width: 34 },
          { header: 'الكود', cell: (r) => r.code, excel: (r) => r.code, width: 9 },
          { header: 'رصيد السيستم', cell: (r) => n(r.qty, 2), excel: (r) => r.qty, width: 10 },
          { header: 'الجرد الفعلي', cell: () => '', excel: () => '', width: 10 },
          {
            header: 'ملاحظة',
            cell: (r) => <span className="text-xs">{r.note}</span>,
            excel: (r) => r.note,
            width: 40,
          },
        ]}
      />
    );
  }
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {(['movers_up', 'movers_down'] as const).map((k) => (
        <div key={k}>
          <div className="mb-1 text-sm font-black">
            {k === 'movers_up' ? 'بيعه زاد (آخر أسبوعين عن اللي قبلهم)' : 'بيعه قل'}
          </div>
          <DataTable<InvMover>
            rows={data[k]}
            q={q}
            exportName={k === 'movers_up' ? 'بيعه زاد' : 'بيعه قل'}
            text={(r) => `${r.code} ${r.name}`}
            cols={[
              branchCol(),
              {
                header: 'الصنف',
                cell: (r) => item(r.code, r.name),
                excel: (r) => r.name,
                width: 30,
              },
              { header: 'آخر أسبوعين', cell: (r) => money(r.v30), excel: (r) => r.v30, width: 11 },
              {
                header: 'اللي قبلهم',
                cell: (r) => money(r.vprev30),
                excel: (r) => r.vprev30,
                width: 11,
              },
              {
                header: 'الفرق',
                cell: (r) => (
                  <b
                    className={
                      r.diff > 0
                        ? 'text-[var(--dawaa-status-success-text)]'
                        : 'text-[var(--dawaa-status-danger-text)]'
                    }
                  >
                    {money(r.diff)}
                  </b>
                ),
                excel: (r) => r.diff,
                width: 10,
              },
            ]}
          />
        </div>
      ))}
      <div className="xl:col-span-2">
        <div className="mb-1 text-sm font-black">الشركات: فلوسنا محطوطة فين</div>
        <DataTable<InvCompany>
          rows={data.companies}
          q={q}
          exportName="الشركات"
          text={(r) => r.company}
          cols={[
            {
              header: 'الشركة',
              cell: (r) => <b>{r.company}</b>,
              excel: (r) => r.company,
              width: 24,
            },
            {
              header: 'قيمة المخزون',
              cell: (r) => money(r.value),
              excel: (r) => r.value,
              width: 12,
            },
            {
              header: 'منها رواكد',
              cell: (r) => money(r.dead_value),
              excel: (r) => r.dead_value,
              width: 12,
            },
            {
              header: 'بيع آخر أسبوعين',
              cell: (r) => money(r.v30),
              excel: (r) => r.v30,
              width: 12,
            },
            {
              header: 'اللي قبلهم',
              cell: (r) => money(r.vprev30),
              excel: (r) => r.vprev30,
              width: 12,
            },
          ]}
        />
      </div>
    </div>
  );
}

// ---------- بحث صنف ----------

function ItemSearch() {
  const [text, setText] = useState('');
  const [res, setRes] = useState<InvItemSearch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(all: boolean) {
    setBusy(true);
    setError('');
    try {
      setRes(await searchInventoryItems(all ? [] : text.split(/\n|،|,/)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const fmtQty = (v: number) => n(v, 2);
  return (
    <div className="space-y-3">
      <textarea
        className="input-field min-h-24 text-sm"
        dir="auto"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={
          'صنف في كل سطر: الكود أو اسم الصنف بالإنجليزي زي ما هو على السيستم\nمثلاً:\npanadol extra\n57376'
        }
      />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          className="btn-primary inline-flex items-center gap-1"
          disabled={busy || !text.trim()}
          onClick={() => void run(false)}
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} هاتي الرصيد
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => void run(true)}>
          كل الأصناف
        </button>
        <span className="opacity-70">
          أسماء الأصناف على السيستم بالإنجليزي، فابحثي بالإنجليزي أو بالكود. كل كلمات البحث لازم
          تبقى في الاسم.
        </span>
      </div>
      {error ? <EmptyState label={error} /> : null}
      {res && res.unmatched.length ? (
        <p className="rounded-xl bg-[var(--dawaa-status-warning-bg,#fef3c7)] p-2 text-xs font-bold">
          مالقيناش: {res.unmatched.join('، ')}. جربي جزء من الاسم أو الكود.
        </p>
      ) : null}
      {res ? (
        <DataTable<InvItem>
          rows={res.rows}
          q=""
          exportName="رصيد الأصناف"
          text={(r) => `${r.code} ${r.name ?? ''}`}
          note={`رصيد ملف ${dm(res.day)} · الفرع = المخزن الرئيسي + مخزن الدكتور · البيع آخر ٣٠ يوم من غير التحويلات`}
          rowTone={(r) =>
            r.shokry + r.shami <= 0 ? 'bg-[var(--dawaa-status-danger-bg,#fee2e2)]' : ''
          }
          cols={[
            {
              header: 'الصنف',
              cell: (r) => item(r.code, r.name ?? '—', r.company),
              excel: (r) => r.name,
              width: 34,
            },
            { header: 'الكود', cell: (r) => r.code, excel: (r) => r.code, width: 10 },
            { header: 'شكري', cell: (r) => fmtQty(r.shokry), excel: (r) => r.shokry, width: 9 },
            { header: 'الشامي', cell: (r) => fmtQty(r.shami), excel: (r) => r.shami, width: 9 },
            {
              header: 'الإكسبير',
              cell: (r) => (r.expiry_store ? fmtQty(r.expiry_store) : '—'),
              excel: (r) => r.expiry_store,
              width: 9,
            },
            {
              header: 'أقرب صلاحية',
              cell: (r) => dm(r.nearest_expiry),
              excel: (r) => r.nearest_expiry,
              width: 12,
            },
            {
              header: 'اتباع ٣٠ يوم (شكري/الشامي)',
              cell: (r) => `${fmtQty(r.sold30_shokry)} / ${fmtQty(r.sold30_shami)}`,
              excel: (r) => `${r.sold30_shokry} / ${r.sold30_shami}`,
              width: 16,
            },
            { header: 'السعر', cell: (r) => money(r.price), excel: (r) => r.price, width: 9 },
          ]}
        />
      ) : null}
    </div>
  );
}
