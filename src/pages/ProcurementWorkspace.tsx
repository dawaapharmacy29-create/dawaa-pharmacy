import { lazy, Suspense, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Boxes, ChevronDown, ClipboardList, RefreshCw, ShoppingBag, Truck, Users } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import ProcurementMonth from '@/components/purchase-review/ProcurementMonth';
import { ProcurementCountReview, ProcurementStockoutReview } from '@/components/purchase-review/ProcurementOperationalReview';
import { billingLabel } from '@/components/purchase-review/shared';
import { loadPurchaseReview } from '@/lib/purchaseReview/api';
import { allPayments, PURCHASE_BRANCHES, supplierBalances, type PurchaseReviewData } from '@/lib/purchaseReview/ledger';
import { displayNumber as n, egp, searchText } from '@/lib/purchaseReview/workspace';
import { accessoryStock, idleStock, purchaseItems, purchaseRequests } from '@/lib/purchaseReview/workspaceApi';
import { loadInventoryWorkspaceHeader } from '@/lib/inventory/stock';
import InventoryExpiryControl, { useExpiryControl } from '@/components/inventory/InventoryExpiryControl';

const Transfers = lazy(() => import('@/components/inventory/InventoryTransferWorkspace'));
const Orders = lazy(() => import('@/components/inventory/InventorySupplierOrders'));
const Fulfillment = lazy(() => import('@/components/inventory/InventoryRequestFulfillment'));
const DailyReturns = lazy(() => import('@/components/inventory/InventorySupplierReturns'));

const tabs = {
  month: 'ملخص الشهر', items: 'بنود الفواتير', suppliers: 'كشف الحساب',
  orders: 'الطلبيات والاستلام', requests: 'قائمة الطلبات', follow: 'متابعة التوفير',
  expiry: 'الإكسبير', returns: 'مرتجعات الموردين', dailyReturns: 'مرتجعات التوريد اليومية', transfers: 'التحويلات',
  dead: 'الرواكد', accessories: 'الإكسسوارات والعناية',
  shortage: 'عجز الرصيد', counts: 'الجرد',
};
type Tab = keyof typeof tabs;
const groups: { title: string; icon: typeof Boxes; tabs: Tab[] }[] = [
  { title: 'المشتريات', icon: ShoppingBag, tabs: ['month','items'] },
  { title: 'الموردون', icon: Truck, tabs: ['suppliers','orders','returns','dailyReturns'] },
  { title: 'طلبات العملاء', icon: Users, tabs: ['requests','follow'] },
  { title: 'المخزون', icon: Boxes, tabs: ['expiry','transfers','dead','accessories'] },
  { title: 'مراجعات المخزون', icon: ClipboardList, tabs: ['shortage','counts'] },
];
const options = { retry: false, gcTime: 0, staleTime: 60_000, refetchOnWindowFocus: false } as const;
type Cell = string | number | null | undefined;

const cell = (v: Cell) => typeof v === 'number' ? n(v) : v ?? '—';
const grid = 'grid items-center gap-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_1rem]';

function Table({ headers, rows, total, page, change }: {
  headers: string[]; rows: Cell[][]; total: number; page: number; change: (i: number) => void;
}) {
  if (!rows.length) return <div className="space-y-2">
    <p>لا توجد نتائج مطابقة</p>
    {page > 0 && <button className="btn-secondary" onClick={() => change(0)}>الصفحة الأولى</button>}
  </div>;
  return <div className="space-y-2">
    {total > 50 && <div className="flex items-center justify-between gap-2 text-xs">
      <b>{n(page*50+1)} – {n(page*50+rows.length)} من {n(total)}</b>
      <div className="flex gap-2">
        <button className="btn-secondary" disabled={!page} onClick={() => change(page-1)}>السابق</button>
        <button className="btn-secondary" disabled={(page+1)*50>=total} onClick={() => change(page+1)}>التالي</button>
      </div>
    </div>}
    <div className={grid + ' dawaa-caption hidden text-xs md:grid'}>
      {headers.slice(0,4).map(h => <span key={h}>{h}</span>)}
    </div>
    {rows.map((row,i) => <details key={JSON.stringify([page,i,row])} className="group border-t dawaa-theme-border">
      <summary className={grid + ' cursor-pointer list-none grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_1rem] py-2'}>
        {row.slice(0,4).map((c,j) => <span key={j} className={'min-w-0 break-words ' + [
          'font-bold', 'col-start-1 row-start-2 text-xs md:col-auto md:row-auto',
          'col-start-2 row-start-1 text-xs md:col-auto md:row-auto', 'text-xs md:text-sm'
        ][j]}>
          {j >= 2 && <span className="dawaa-caption md:hidden">{headers[j]} </span>}{cell(c)}
        </span>)}
        <ChevronDown size={16} className="col-start-3 row-start-1 group-open:rotate-180 md:col-auto md:row-auto"/>
      </summary>
      <dl className="dawaa-theme-surface grid grid-cols-2 gap-3 rounded-xl p-3 text-xs sm:grid-cols-3 lg:grid-cols-4">
        {row.slice(4).map((c,j) => <div className="min-w-0 break-words" key={j}>
          <dt className="dawaa-caption">{headers[j+4]}</dt><dd className="mt-1 font-bold">{cell(c)}</dd>
        </div>)}
      </dl>
    </details>)}
  </div>;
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
  const current = choices.find(([id]) => id===code) ?? (q || !code ? choices[0] : undefined);
  const terms = data.suppliers.find(t => t.code===current?.[0]);
  const matches = accounts.filter(a => a.code===current?.[0] && (!branch || a.branch===branch));
  const transactions = payments.filter(p => p.supplier_code===current?.[0] && (!branch || p.branch===branch)).sort((a,b) => b.paid_on.localeCompare(a.paid_on));
  return <div className="space-y-3 text-sm">
    <label>المورد <select className="input-field" value={current?.[0] ?? ''} onChange={e=>setCode(e.target.value)}>
      {!current && <option value="">اختر موردًا</option>}
      {choices.map(([k,name])=><option key={k} value={k}>{name} · {k}</option>)}
    </select></label>
    {!current ? <p>لا يوجد مورد مطابق.</p> : <>
      <p>بداية المتابعة {data.track_from || data.from} · تاريخ الكشف {data.today}. الحساب للآجل، والنقدي مدفوع وقت الشراء.</p>
      {terms && <details><summary className="cursor-pointer font-bold">شروط السداد</summary><p>الدورة {billingLabel(terms.month_start_day)} · مهلة السداد {n(terms.pay_after_days)} إلى {n(terms.pay_until_days ?? terms.pay_after_days)} يوم بعد الإقفال. {terms.note}</p></details>}
      {!matches.length && <p>لا توجد دورة آجل محتسبة لهذا الاختيار.</p>}
      {matches.map(a => <details key={current[0]+a.branch} className="dawaa-theme-surface space-y-2 rounded-xl p-3">
        <summary className="cursor-pointer font-black">{a.branch} · {a.balance<0?'لنا':'علينا'} {egp(Math.abs(a.balance))}
          {a.overdue > 0 && <span className="text-[var(--dawaa-status-warning-text)]"> · متأخر {egp(a.overdue)}</span>}
        </summary>
        <p>الآجل {egp(a.credit)} · صافي المدفوع {egp(a.paid)} · المتأخر {egp(a.overdue)} · خلال أسبوع {egp(a.dueSoon)}</p>
        {a.bills.map(b=><p key={b.from} className="border-t pt-2 text-xs dawaa-theme-border">
          {b.from} إلى {b.to} · {n(b.invoices)} فاتورة · {egp(b.amount)} · مسدد تقديريًا {egp(b.paid)} · متبقٍ {egp(b.remaining)} · الاستحقاق {b.due} إلى {b.last} {b.partial && '· دورة غير مكتملة'}
        </p>)}
      </details>)}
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
      <Table headers={['الصنف','المورد',returns?'المرتجع':'الكمية',returns?'سعر الشراء':'قيمة البند','الكود','التاريخ والمكان','مسلسل الفاتورة','رقم المورد','كود المورد','بونص',returns?'الكمية':'المرتجع',returns?'قيمة البند':'سعر الشراء','الصلاحية','صافي الفاتورة']}
        rows={data.rows.map(r => [r.name,r.supplier_name,returns?r.return_qty:r.qty,egp(returns?r.buy_price:r.buy_total),
          r.code,r.day+' · '+r.store,r.serial,r.supplier_invoice_no,r.supplier_code,r.bonus,returns?r.qty:r.return_qty,
          egp(returns?r.buy_total:r.buy_price),r.expiry,egp(r.net)+' · '+(r.payment==='cash'?'نقدي':'آجل')])}
        page={page} total={data.count} change={setPage}/>
    </>}
  </div>;
}

async function listRows(tab: Tab, day: string, branch: string): Promise<{ headers: string[]; note: string; rows: Cell[][] }> {
  if (tab==='accessories') {
    const list = await accessoryStock(day,branch);
    return { headers: ['الصنف','الفرع','الرصيد شامل المخزن','منه بالمخزن','الكود','أقرب صلاحية'],
      note: 'الأرصدة الموجبة بتصنيف الطلبية، مع أولوية التصنيف المحفوظ ثم اقتراح الاسم. لا تشمل مخازن الإكسبير.',
      rows: list.map(r => [r.name,r.branch,r.qty,r.warehouse,r.code,r.expiry]) };
  }
  if (tab==='requests') {
    const list = await purchaseRequests(day,branch);
    return { headers: ['الصنف أو نوع الرسالة','الفرع','الكمية','التاريخ','الكود','المورد','الرصيد الصالح حسب المكان'],
      note: [
        'مصدر القائمة: رسائل طلبات العملاء في مجموعات الفروع.',
        'الكمية (—): لم تُذكر في الرسالة؛ الشرطة لا تعني أن الكمية صفر.',
        'المتابعة أو الاستفسار يظهر للتوضيح فقط، ولا يُحسب صنفًا أو قيمة شراء.',
        'مراجعة المصدر: '+n(list.unparsed.length)+' رسالة لم يتحدد منها صنف مؤكد. راجع الرسالة الأصلية قبل ربطها بصنف.',
      ].join('\n'),
      rows: [...list.rows.map(r => [r.product_name || r.source_item?.name,r.branch,r.qty ?? r.source_item?.qty,r.request_day,r.code,r.supplier,
        r.stock?.map(s => s.store+' · '+n(s.dated_usable)).join('، ') || 'لا يوجد رصيد موثّق']),
        ...list.unparsed.map(r => [r.reason === 'chat_note' ? 'متابعة/استفسار — ليست صنفًا' : 'لم يتحدد صنف من الرسالة',r.branch,null,r.request_day,null,null,null])] };
  }
  const list = await idleStock(branch);
  return { headers: ['الصنف','الفرع','الرصيد','القيمة','الكود','آخر بيع','آخر شراء','الفرع الآخر','أقرب صلاحية','المورد'],
    note: 'الرواكد حسب تقرير المخزون لفترة ٩٠ يومًا.',
    rows: list.map(r => [r.name,r.branch,r.qty,r.value,r.code,r.last_sale,r.last_buy,r.other_qty,r.nearest_expiry,r.supplier]) };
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
    <p dir="rtl" className="whitespace-pre-line text-right leading-7">{data.note}</p><Table headers={data.headers} rows={rows.slice(page*50,page*50+50)} total={rows.length} page={page} change={v=>setPosition({ q, page:v })}/>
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
  const group=groups.find(g => g.tabs.includes(tab)) ?? groups[0];
  const visible=group.tabs.filter(t => canRecord || (t!=='orders' && t!=='follow'));
  const changeTab=(next:Tab,code='',scopeBranch='')=>{
    if (tab===next && !code) return;
    setTab(next); setInput(''); setQ(''); setBranch(scopeBranch); setSelected(code); setChanged(false);
  };
  const scope={ tab,branch,account,q,rev,day:data?.today ?? '' };
  const lines=tab==='items'||tab==='returns';
  const search=()=>setQ(searchText(input));
  const updated=()=>setChanged(true);
  const reload=()=>{setRev(v=>v+1);setChanged(false);};
  return <div dir="rtl" className="mx-auto min-w-0 max-w-[1200px] space-y-3 p-2 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <nav className="grid flex-1 grid-cols-2 gap-1 sm:flex sm:flex-wrap" aria-label="أقسام المشتريات">
        {groups.map(({title, icon: Icon, tabs: sections}) => {
          const active=sections.includes(tab);
          return <button key={title} className={'dawaa-tab inline-flex items-center justify-center gap-2 text-sm '+(active?'is-active':'')}
            aria-pressed={active} onClick={()=>changeTab(sections[0])}><Icon size={16}/>{title}</button>;
        })}
      </nav>
      <button className="btn-secondary inline-flex items-center gap-2" aria-label="تحديث البيانات" title="تحديث البيانات"
        onClick={reload} disabled={report.isFetching}>
        <RefreshCw size={15} className={report.isFetching?'animate-spin':''}/><span className="hidden lg:inline">تحديث</span>
      </button>
    </div>
    {visible.length>1 && <nav className="flex flex-wrap gap-x-4 gap-y-1 border-b dawaa-theme-border" aria-label={group.title}>
      {visible.map(t=><button key={t} className={'border-b-2 py-2 text-sm '+(tab===t?
        'border-[var(--dawaa-theme-primary)] font-bold text-[var(--dawaa-theme-primary)]':'dawaa-caption border-transparent')}
        aria-pressed={tab===t} onClick={()=>changeTab(t)}>{tabs[t]}</button>)}
    </nav>}
    {report.error ? <Panel className="p-4"><p role="alert">{report.error.message}</p><button className="btn-secondary" onClick={()=>void report.refetch()}>إعادة المحاولة</button></Panel> :
      !data && <p>جارٍ تحميل فواتير الشهر…</p>}
    {tab==='month' ? data && !report.error && <ProcurementMonth key={account} data={data} account={account} onNeedFrom={setFrom}
      onOpenSupplier={(code,filter)=>changeTab('suppliers',code,filter)}/> :
      <Panel className="min-w-0 space-y-4 p-4">
        <form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();search();}}>
          <select aria-label="اختيار الفرع" className="input-field !w-auto" value={branch} onChange={e=>setBranch(e.target.value)}>
            <option value="">الفرعان</option>{PURCHASE_BRANCHES.map(b=><option key={b}>{b}</option>)}
          </select>
          <input type="search" maxLength={100} className="input-field min-w-44 flex-1" aria-label="بحث" placeholder={lines?'الصنف أو الكود أو المورد أو رقم الفاتورة':tab==='suppliers'?'اسم المورد أو الكود':'بحث في القسم'} value={input} onChange={e=>{
            setInput(e.target.value); if(!lines || !e.target.value) setQ(searchText(e.target.value));
          }}/>
          {lines && <button type="submit" className="btn-secondary">بحث</button>}
        </form>
        {changed && <p role="status" className="text-xs font-bold">تم تحديث السجل. اضغط زر التحديث لتجديد بقية المؤشرات.</p>}
        <Suspense fallback={<p>جارٍ تحميل القسم…</p>}>
          <div key={[account,rev,tab,branch].join(':')}>
            {tab==='suppliers' ? data && !report.error && <Statements data={data} branch={branch} q={q} selected={selected}/> :
             lines ? data && !report.error && <ItemLines {...scope}/> :
             tab==='orders' ? canRecord && <Orders delegated branch={branch} q={q} onChanged={updated}/> :
             tab==='follow' ? canRecord && <Fulfillment delegated branch={branch} q={q} onChanged={updated}/> :
             tab==='dailyReturns' ? canRecord && <DailyReturns branch={branch} q={q} canRecord={canRecord} onChanged={updated}/> :
             tab==='shortage' ? <ProcurementStockoutReview account={account} branch={branch} rev={rev}/> :
             tab==='counts' ? <ProcurementCountReview account={account} branch={branch} rev={rev}/> :
             <InventoryPane scope={scope} canRecord={canRecord}/>}
          </div>
        </Suspense>
      </Panel>}
  </div>;
}
