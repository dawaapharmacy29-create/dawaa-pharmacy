import { lazy, Suspense, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PackageSearch, RefreshCw } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
import MonthPurchases from '@/components/purchase-review/MonthPurchases';
import { billingLabel, monthLabel } from '@/components/purchase-review/shared';
import { loadPurchaseReview } from '@/lib/purchaseReview/api';
import { allPayments, monthRange, monthSummary, PURCHASE_BRANCHES, supplierBalances, uploadFreshness, type PurchaseReviewData } from '@/lib/purchaseReview/ledger';
import { progress, searchText } from '@/lib/purchaseReview/workspace';
import { accessoryStock, idleStock, purchaseItems, purchaseRequests } from '@/lib/purchaseReview/workspaceApi';
import { loadInventoryWorkspaceHeader } from '@/lib/inventory/stock';
import InventoryExpiryControl, { useExpiryControl } from '@/components/inventory/InventoryExpiryControl';

const Transfers = lazy(() => import('@/components/inventory/InventoryTransferWorkspace'));
const Orders = lazy(() => import('@/components/inventory/InventorySupplierOrders'));
const Fulfillment = lazy(() => import('@/components/inventory/InventoryRequestFulfillment'));

const tabs = {
  month: 'مشتريات الشهر', items: 'تفاصيل الفواتير', suppliers: 'الموردون وكشف الحساب',
  orders: 'الطلبيات والاستلام', requests: 'طلبات العملاء', follow: 'متابعة التوفير',
  expiry: 'الإكسبير', returns: 'مرتجعات الموردين', transfers: 'التحويلات',
  dead: 'الرواكد', accessories: 'الإكسسوارات والعناية',
};
type Tab = keyof typeof tabs;
const n = (v: number | null | undefined) => v == null ? '—' : v.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
const egp = (v: number | null) => v == null ? 'غير متاح' : n(v) + ' ج';
const options = { retry: false, gcTime: 0, staleTime: 60_000, refetchOnWindowFocus: false } as const;
type Cell = string | number | null | undefined;

function Table({ headers, rows, total, page, change }: {
  headers: string[]; rows: Cell[][]; total: number; page: number; change: (i: number) => void;
}) {
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-2 text-xs">
      <b>{total ? n(page*50+1)+' – '+n(page*50+rows.length)+' من '+n(total) : 'لا توجد نتائج مطابقة'}</b>
      <div className="flex gap-2">
        <button className="btn-secondary" disabled={!page} onClick={() => change(page-1)}>السابق</button>
        <button className="btn-secondary" disabled={(page+1)*50>=total} onClick={() => change(page+1)}>التالي</button>
      </div>
    </div>
    <div className="overflow-auto rounded-xl border dawaa-theme-border">
      <table className="w-full text-right text-xs">
        <thead className="dawaa-theme-surface"><tr>{headers.map(h => <th className="whitespace-nowrap p-3" key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((row,i) => <tr key={i} className="border-t dawaa-theme-border">{row.map((c,j) =>
          <td key={j} className="min-w-20 p-3">{typeof c==='number' ? n(c) : c ?? '—'}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </div>;
}

function Goal({ data }: { data: PurchaseReviewData }) {
  const period = monthRange(data.today);
  const { total, branches } = monthSummary(data,{ from: period.from, to: data.today });
  const target = progress(total.net);
  const files = uploadFreshness(data.uploads, data.today);
  return <Panel className="space-y-3 p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-lg font-black">هدف {monthLabel(data.today)} للفرعين والمخزنين</h2>
        <p className="dawaa-caption text-xs">من {period.from} إلى {period.to} · البيانات حتى {data.today}</p></div>
      <b className="text-2xl text-[var(--dawaa-theme-primary)]">{n(target.percent)}٪</b>
    </div>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {([['المشتريات المحتسبة',egp(total.net)],['المستهدف',egp(target.target)],
        [target.above ? 'فوق الهدف' : 'المتبقي',egp(target.above || target.remaining)],['عدد الفواتير',n(total.invoices)]] as const)
        .map(([label,value]) => <div key={label} className="rounded-xl border p-3 dawaa-theme-border"><span className="dawaa-caption text-xs">{label}</span><b className="block text-lg">{value}</b></div>)}
    </div>
    <progress className="h-2 w-full accent-[var(--dawaa-theme-primary)]" aria-label="تحقيق هدف المشتريات" max={100} value={Math.max(0,Math.min(100,target.percent))}/>
    <div className="flex flex-wrap gap-4 text-sm">{branches.map(b => <b key={b.branch}>{b.branch} · {egp(b.net)}</b>)}</div>
    <p className="text-xs">صافي النقدي والآجل بعد استبعاد التحويلات الداخلية والفواتير والموردين المستبعدين. إجمالي المستبعد {egp(total.excluded)}. يظل هدف الشهر الحالي ظاهرًا عند تغيير فترة التقرير.</p>
    <div className="flex flex-wrap gap-2 text-xs">{files.map(s => <span key={s.store} className={'rounded-lg p-2 dawaa-theme-surface '+(s.daysBehind===null || s.daysBehind>1 ? 'text-[var(--dawaa-status-warning-text)]' : '')}>{s.store} · {s.upload ? 'آخر فاتورة '+s.upload.last_day : 'لا يوجد ملف'}</span>)}</div>
    {files.some(s => !s.upload || s.daysBehind !== null && s.daysBehind > 1) && <p className="text-xs font-bold">بعض الملفات متأخرة أو غير متاحة. النتيجة مؤقتة حتى اكتمال الرفع.</p>}
  </Panel>;
}

function Statements({ data, branch, q, selected }: {data: PurchaseReviewData; branch: string; q: string; selected: string}) {
  const accounts = useMemo(() => supplierBalances(data), [data]);
  const payments = useMemo(() => allPayments(data), [data]);
  const suppliers = useMemo(() => {
    const names = new Map(data.suppliers.filter(t => !t.excluded).map(t => [t.code,t.name]));
    for (const b of accounts) names.set(b.code,b.name);
    return [...names].sort((a,b) => a[1].localeCompare(b[1],'ar'));
  }, [accounts,data]);
  const choices = suppliers.filter(([code,name]) => searchText(code+' '+name).includes(searchText(q)));
  const [code,setCode] = useState(selected);
  const current = choices.find(([id]) => id===code) ?? choices[0];
  const terms = data.suppliers.find(t => t.code===current?.[0]);
  const matches = accounts.filter(a => a.code===current?.[0] && (!branch || a.branch===branch));
  const transactions = payments.filter(p => p.supplier_code===current?.[0] && (!branch || p.branch===branch)).sort((a,b) => b.paid_on.localeCompare(a.paid_on));
  return <div className="space-y-3 text-sm">
    <label>المورد <select className="input-field" value={current?.[0] ?? ''} onChange={e=>setCode(e.target.value)}>
      {choices.map(([k,name])=><option key={k} value={k}>{name} · {k}</option>)}
    </select></label>
    {!current ? <p>لا يوجد مورد مطابق.</p> : <>
      <h3 className="text-lg font-black">{current[1]} · {current[0]}</h3>
      <p>بداية المتابعة {data.track_from || data.from} · تاريخ الكشف {data.today}. الحساب للآجل، والنقدي مدفوع وقت الشراء.</p>
      {terms && <p>الدورة {billingLabel(terms.month_start_day)} · مهلة السداد {n(terms.pay_after_days)} إلى {n(terms.pay_until_days ?? terms.pay_after_days)} يوم بعد الإقفال. {terms.note}</p>}
      {!matches.length && <p>لا توجد دورة آجل محتسبة لهذا الاختيار.</p>}
      {matches.map(a => <div key={a.branch} className="space-y-2 rounded-xl border p-3 dawaa-theme-border">
        <h4 className="font-black">{a.branch} · {a.balance<0?'لنا':'علينا'} {egp(Math.abs(a.balance))}</h4>
        <p>الآجل {egp(a.credit)} · صافي المدفوع {egp(a.paid)} · المتأخر {egp(a.overdue)} · خلال أسبوع {egp(a.dueSoon)}</p>
        {a.bills.map(b=><p key={b.from} className="border-t pt-2 text-xs dawaa-theme-border">
          {b.from} إلى {b.to} · {n(b.invoices)} فاتورة · {egp(b.amount)} · مسدد تقديريًا {egp(b.paid)} · متبقٍ {egp(b.remaining)} · الاستحقاق {b.due} إلى {b.last} {b.partial && '· دورة غير مكتملة'}
        </p>)}
      </div>)}
      <p className="dawaa-caption text-xs">توزيع المدفوع على الدورات تقديري بالأقدم أولًا. سجل الدفعات أدناه يعرض الحركات المسجلة، بما فيها الأرصدة السابقة.</p>
      <details><summary className="cursor-pointer font-bold">حركات المورد ({n(transactions.length)})</summary>
        {transactions.map(p=><p key={(p.source || '')+p.id} className="border-t py-2 dawaa-theme-border">{p.paid_on} · {p.branch} · {p.amount<0?'رصيد سابق':p.source==='treasury'?'الخزنة':'دفعة مسجلة'} · {egp(p.amount)} · {p.note}</p>)}
      </details>
    </>}
  </div>;
}

type Scope = { branch: string; q: string; tab: Tab; day: string; account: string; rev: number };

function ItemLines({ branch,q,tab,day,account,rev }: Scope) {
  const [month,setMonth] = useState(day.slice(0,7));
  const [position,setPosition] = useState({q,page:0});
  const page=position.q===q ? position.page : 0;
  const setPage=(value:number)=>setPosition({q,page:value});
  const returns = tab==='returns';
  const result = useQuery({ ...options, queryKey: ['proc-lines',account,rev,month,branch,tab,q,page],
    queryFn: () => purchaseItems(month,branch,returns,q,page) });
  const data = result.data;
  return <div className="space-y-3 text-sm">
    <label>شهر الفاتورة <input className="input-field !w-auto" type="month" max={day.slice(0,7)} value={month} onChange={e=>{
      if (e.target.value && e.target.value<=day.slice(0,7)) {setMonth(e.target.value);setPage(0);}
    }}/></label>
    <p>بنود الفواتير المحتسبة المتاحة فقط. قد لا يحتوي ملف الملخص على بنود الأصناف.</p>
    {result.error ? <p role="alert">{result.error.message}</p> : !data ? <p>جارٍ التحميل…</p> : <>
      <b>{n(data.invoices)} فاتورة · {n(data.count)} بند {returns && data.estimate!=null && '· القيمة التقديرية بسعر الشراء '+egp(data.estimate)}</b>
      {returns && <p>الكميات المرتجعة في الفواتير لا تثبت استرداد المبلغ أو سبب الإرجاع. لا تخصم القيمة مرة ثانية من الصافي.</p>}
      <Table headers={['التاريخ والمكان','المورد','مسلسل الفاتورة','رقم المورد','الصنف','الكود','الكمية','بونص','المرتجع','سعر الشراء','قيمة البند','الصلاحية','صافي الفاتورة']}
        rows={data.rows.map(r => [r.day+' · '+r.store,r.supplier_name+' · '+r.supplier_code,r.serial,r.supplier_invoice_no,r.name,r.code,r.qty,r.bonus,r.return_qty,r.buy_price,r.buy_total,r.expiry,egp(r.net)+' · '+(r.payment==='cash'?'نقدي':'آجل')])}
        page={page} total={data.count} change={setPage}/>
    </>}
  </div>;
}

async function listRows(tab: Tab, day: string, branch: string): Promise<{ headers: string[]; note: string; rows: Cell[][] }> {
  if (tab==='accessories') {
    const list = await accessoryStock(day,branch);
    return { headers: ['الكود','الصنف','الفرع','الرصيد شامل المخزن','منه بالمخزن','أقرب صلاحية'],
      note: 'الأرصدة الموجبة بتصنيف الطلبية، مع أولوية التصنيف المحفوظ ثم اقتراح الاسم. لا تشمل مخازن الإكسبير.',
      rows: list.map(r => [r.code,r.name,r.branch,r.qty,r.warehouse,r.expiry]) };
  }
  if (tab==='requests') {
    const list = await purchaseRequests(day,branch);
    return { headers: ['التاريخ','الفرع','الصنف المطلوب','الكود','الكمية','المورد','الرصيد الصالح حسب المكان'],
      note: 'تابع البنود المربوطة من «متابعة التوفير». عدد الطلبات التي تحتاج استخراج الأصناف '+n(list.unparsed.length),
      rows: [...list.rows.map(r => [r.request_day,r.branch,r.product_name || r.source_item?.name,r.code,r.qty ?? r.source_item?.qty,r.supplier,
        r.stock?.map(s=>s.store+' · '+n(s.dated_usable)).join('، ') || 'لا يوجد رصيد موثّق']),
        ...list.unparsed.map(r=>[r.request_day,r.branch,'يحتاج مراجعة المصدر',null,null,null,null])] };
  }
  const list = await idleStock(branch);
  return { headers: ['الكود','الصنف','الفرع','الرصيد','القيمة','آخر بيع','آخر شراء','الفرع الآخر','أقرب صلاحية','المورد'],
    note: 'الرواكد حسب تقرير المخزون لفترة ٩٠ يومًا.',
    rows: list.map(r => [r.code,r.name,r.branch,r.qty,r.value,r.last_sale,r.last_buy,r.other_qty,r.nearest_expiry,r.supplier]) };
}

function InventoryList({branch,tab,q,day,account,rev}: Scope) {
  const [position,setPosition] = useState({ q, page: 0 });
  const page = position.q===q ? position.page : 0;
  const { data,error } = useQuery({ ...options,queryKey: ['proc-list',account,rev,tab,day,branch],
    queryFn: () => listRows(tab,day,branch) });
  const rows = useMemo(() => data?.rows.filter(r => !q || searchText(r.join(' ')).includes(searchText(q))),[data,q]);
  if (error) return <p role="alert">{error.message}</p>;
  if (!rows || !data) return <p>جارٍ تجهيز القائمة…</p>;
  return <div className="space-y-3 text-sm">
    <p>{data.note}</p><Table headers={data.headers} rows={rows.slice(page*50,page*50+50)} total={rows.length} page={page} change={v=>setPosition({ q, page:v })}/>
  </div>;
}

function InventoryPane({scope,canRecord}:{scope: Scope; canRecord:boolean}) {
  const { branch,tab,q,rev,account }=scope;
  const {data,error,isPending} = useQuery({ ...options, queryKey:['proc-header',account,rev,branch],
    queryFn:()=>loadInventoryWorkspaceHeader(branch || null) });
  const state = useExpiryControl(tab==='expiry'?data?.upload.day:undefined,branch,rev);
  if (error) return <p role="alert">{error.message}</p>;
  if (isPending) return <p>جارٍ التحقق من الرصيد…</p>;
  if (!data) return <p>لا يوجد ملف رصيد جاهز.</p>;
  const day=data.upload.day;
  return <div className="space-y-3">
    <p className="dawaa-caption text-xs">ملف الرصيد {day} · {branch || 'الفرعان والمخزنان'}</p>
    {tab==='expiry' ? <InventoryExpiryControl state={state} q={q} access={canRecord?'delegated':'read'}/> :
     tab==='transfers' ? <Transfers day={day} branch={branch} q={q}/> :
     <InventoryList {...scope} day={day}/>}
  </div>;
}

export default function ProcurementWorkspace() {
  const {user,checkPermission}=useAuth();
  const account=String(user?.id);
  const canRecord=checkPermission('view_procurement_workspace') && checkPermission('manage_procurement_operations');
  const [tab,setTab]=useState<Tab>('month');
  const [rev,setRev]=useState(0);
  const [from,setFrom]=useState<string|null>(null);
  const [branch,setBranch]=useState('');
  const [input,setInput]=useState('');
  const [q,setQ]=useState('');
  const [selected,setSelected]=useState('');
  const [changed,setChanged]=useState(false);
  const report=useQuery({ ...options, queryKey:['proc-report',account,from,rev],queryFn:()=>loadPurchaseReview(from),
    refetchInterval: 5*60_000, refetchOnWindowFocus:true,
    placeholderData:(old,query)=>query?.queryKey[1]===account?old:undefined });
  const data=report.data;
  const changeTab=(next:Tab,code='')=>{
    setTab(next); setInput(''); setQ(''); setBranch(''); setSelected(code); setChanged(false);
  };
  const scope={ tab,branch,account,q,rev,day:data?.today ?? '' };
  const lines=tab==='items'||tab==='returns';
  const search=()=>setQ(searchText(input));
  const updated=()=>setChanged(true);
  const reload=()=>{setRev(v=>v+1);setChanged(false);};
  return <div dir="rtl" className="mx-auto max-w-[1500px] space-y-4 p-3 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <SectionTitle icon={<PackageSearch size={20}/>} title="متابعة المشتريات والموردين" subtitle="الشامي وشكري · المشتريات والمخزون وحركة التوريد"/>
      <button className="btn-secondary inline-flex items-center gap-2" onClick={reload} disabled={report.isFetching}>
        <RefreshCw size={15} className={report.isFetching?'animate-spin':''}/>تحديث البيانات
      </button>
    </div>
    {report.error ? <Panel className="p-4"><p role="alert">{report.error.message}</p><button className="btn-secondary" onClick={()=>void report.refetch()}>إعادة المحاولة</button></Panel> :
      data ? <Goal data={data}/> : <p>جارٍ تحميل فواتير الشهر…</p>}
    <nav className="flex flex-wrap gap-2" aria-label="أقسام المشتريات">
      {(Object.keys(tabs) as Tab[]).filter(t=>canRecord || (t!=='orders' && t!=='follow')).map(t=>
        <button className={'dawaa-tab text-sm '+(tab===t?'is-active':'')} aria-pressed={tab===t} key={t} onClick={()=>changeTab(t)}>{tabs[t]}</button>)}
    </nav>
    {tab==='month' ? data && !report.error && <MonthPurchases data={data} today={data.today} onNeedFrom={setFrom} onOpenSupplier={code=>changeTab('suppliers',code)}/> :
      <Panel className="min-w-0 space-y-4 p-4">
        <h2 className="dawaa-title text-lg">{tabs[tab]}</h2>
        <form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();search();}}>
          <select aria-label="اختيار الفرع" className="input-field !w-auto" value={branch} onChange={e=>setBranch(e.target.value)}>
            <option value="">الفرعان</option>{PURCHASE_BRANCHES.map(b=><option key={b}>{b}</option>)}
          </select>
          <input type="search" maxLength={100} className="input-field min-w-44 flex-1" aria-label="بحث" placeholder={lines?'الصنف أو الكود أو المورد أو رقم الفاتورة':'بحث في القسم'} value={input} onChange={e=>{
            setInput(e.target.value); if(!lines || !e.target.value) setQ(searchText(e.target.value));
          }}/>
          {lines && <button type="submit" className="btn-secondary">بحث</button>}
        </form>
        {changed && <p role="status" className="text-xs font-bold">تم تحديث السجل. اضغط تحديث البيانات لتجديد بقية المؤشرات.</p>}
        <Suspense fallback={<p>جارٍ تحميل القسم…</p>}>
          <div key={[account,rev,tab,branch].join(':')}>
            {tab==='suppliers' ? data && !report.error && <Statements data={data} branch={branch} q={q} selected={selected}/> :
             lines ? data && !report.error && <ItemLines {...scope}/> :
             tab==='orders' ? canRecord && <Orders delegated branch={branch} q={q} onChanged={updated}/> :
             tab==='follow' ? canRecord && <Fulfillment delegated branch={branch} q={q} onChanged={updated}/> :
             <InventoryPane scope={scope} canRecord={canRecord}/>}
          </div>
        </Suspense>
      </Panel>}
  </div>;
}
