import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import { uploadFreshness, type PurchaseReviewData } from '@/lib/purchaseReview/ledger';
import { listProcurementSmallInvoices } from '@/lib/purchaseReview/api';
import { displayNumber as n, egp, procurementAttribution, purchaseBonus, supplierRows } from '@/lib/purchaseReview/workspace';
import { monthLabel, shortBranch } from './shared';
import { usePurchasePeriod } from './usePurchasePeriod';
import { PeriodInvoices } from './MonthPurchases';

type Period = ReturnType<typeof usePurchasePeriod>;
type Props = {
  data: PurchaseReviewData;
  account: string;
  onNeedFrom: (from: string) => void;
  onOpenSupplier: (code: string, branch: string) => void;
};

function PeriodPicker({ period, today }: { period: Period; today: string }) {
  const { range, through, monthOffset, custom, setCustom, setMonthOffset } = period;
  const [dates, setDates] = useState(false);
  function move(offset: number) {
    setCustom(null);
    setDates(false);
    setMonthOffset(offset);
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="dawaa-title text-lg">
          {custom ? 'مشتريات الفترة' : 'مشتريات ' + monthLabel(range.from)}
        </h2>
        <div className="flex items-center gap-1">
          <button className="dawaa-tab" aria-label="الشهر السابق" onClick={() => move(monthOffset - 1)}>
            <ChevronRight size={16}/>
          </button>
          <button className="dawaa-tab text-xs" onClick={() => move(0)}>الشهر الحالي</button>
          <button className="dawaa-tab" aria-label="الشهر التالي" disabled={monthOffset >= 0}
            onClick={() => move(monthOffset + 1)}><ChevronLeft size={16}/></button>
          <button className="dawaa-tab text-xs" aria-expanded={dates} onClick={() => setDates(!dates)}>
            تحديد فترة
          </button>
        </div>
      </div>
      {dates && <div className="flex flex-wrap gap-2 text-xs">
        <label>من <input type="date" className="input-field !w-auto" value={range.from} max={today}
          onChange={e => {
            const from = e.target.value;
            if (from && from <= today) setCustom({ from, to: through < from ? from : through });
          }}/></label>
        <label>إلى <input type="date" className="input-field !w-auto" value={through} min={range.from} max={today}
          onChange={e => {
            const to = e.target.value;
            if (to >= range.from && to <= today) setCustom({ from: range.from, to });
          }}/></label>
      </div>}
    </div>
  );
}

function Summary({ period, data, account }: { period: Period; data: PurchaseReviewData; account: string }) {
  const { month: { total, branches }, range, through, custom, monthOffset } = period;
  const currentMonth = !custom && monthOffset === 0;
  const bonus = !custom ? purchaseBonus(total.net) : null;
  const attribution = procurementAttribution(period.month);
  const files = uploadFreshness(data.uploads, data.today);
  const late = files.filter(f => !f.upload || (f.daysBehind !== null && f.daysBehind > 1));
  return <>
    <div className="flex flex-wrap items-center gap-x-10 gap-y-3">
      <div>
        <div className="dawaa-caption text-xs">صافي الفرعين والمخزنين · {n(total.invoices)} فاتورة</div>
        <strong className="dawaa-title block text-2xl tabular-nums sm:text-3xl">{egp(total.net)}</strong>
        <p className="dawaa-caption text-xs">من <bdi>{range.from}</bdi> إلى <bdi>{through}</bdi></p>
      </div>
      {bonus && <div className="min-w-0 flex-auto space-y-2 sm:basis-64">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm">{currentMonth ? 'المكافأة الحالية · تقديرية حتى الآن' : 'مكافأة الشهر حسب الإجمالي'}</span>
          <strong className="text-lg text-[var(--dawaa-theme-primary)]">{egp(bonus.amount)}</strong>
        </div>
        <div className="grid gap-2 text-xs sm:grid-cols-3">
          <div className="rounded-lg border p-2">حتى {egp(1_400_000)}<b className="mt-1 block">{egp(2_000)}</b></div>
          <div className="rounded-lg border p-2">أكثر من {egp(1_400_000)} وحتى {egp(1_500_000)}<b className="mt-1 block">{egp(1_000)}</b></div>
          <div className="rounded-lg border p-2">أكثر من {egp(1_500_000)}<b className="mt-1 block">{egp(0)}</b></div>
        </div>
        {currentMonth && <p className="text-xs">المكافأة تتحدد على إجمالي الشهر النهائي؛ كلما قل إجمالي المشتريات زادت المكافأة.</p>}
        {bonus.exceededBy > 0 && <p className="text-xs font-bold">تجاوز إجمالي الشهر سقف المكافأة بـ {egp(bonus.exceededBy)}.</p>}
      </div>}
    </div>
    <PurchaseControlReport period={period} account={account} attribution={attribution}/>
    <details className="text-xs">
      <summary className="cursor-pointer py-1 font-bold">
        تفاصيل الفروع والملفات
        {!!late.length && <span className="ms-2 text-[var(--dawaa-status-warning-text)]">
          {currentMonth ? 'الإجمالي مؤقت' : 'تحديث متأخر'} · {late.map(f => f.store).join('، ')}
        </span>}
      </summary>
      <div className="mt-2 space-y-3">
        <p>نقدي {egp(total.cash)} · آجل {egp(total.credit)} · مستبعد {egp(total.excluded)} من التحويلات الداخلية والفواتير والموردين المستبعدين.</p>
        <div className="grid gap-4 md:grid-cols-2">
          {branches.map(b => <div key={b.branch}>
            <h3 className="mb-1 font-bold">{b.branch} · {egp(b.net)}</h3>
            {b.stores.length > 0 && <table className="w-full text-start tabular-nums">
              <thead className="dawaa-caption"><tr>
                {['المكان','نقدي','آجل','مستبعد'].map(t => <th className="text-start" key={t}>{t}</th>)}
              </tr></thead>
              <tbody>{b.stores.map(s => <tr key={s.store} className="border-t dawaa-theme-border">
                <td className="py-2">{s.store}</td><td>{n(s.cash)}</td><td>{n(s.credit)}</td><td>{n(s.excluded)}</td>
              </tr>)}</tbody>
            </table>}
          </div>)}
        </div>
        <p className="dawaa-caption">آخر فاتورة في كل ملف</p>
        <div className="flex flex-wrap gap-3">{files.map(f =>
          <span key={f.store}>{f.store} · <bdi>{f.upload?.last_day || 'لا يوجد ملف'}</bdi></span>)}</div>
      </div>
    </details>
  </>;
}

function share(value: number, total: number) {
  return total > 0 ? n(Math.round((value / total) * 1000) / 10) + '%' : '٠٪';
}

function PurchaseControlReport({ period, account, attribution }: {
  period: Period;
  account: string;
  attribution: ReturnType<typeof procurementAttribution>;
}) {
  const { range, through } = period;
  return <section dir="rtl" className="dawaa-theme-surface dawaa-theme-border space-y-3 rounded-2xl border p-3 sm:p-4">
    <div>
      <h3 className="dawaa-title text-base">توزيع المشتريات حسب المسؤول</h3>
      <p className="dawaa-caption mt-1 text-xs leading-6">
        الإجمالي يشمل الفرعين. اعتبرنا الشحن الخارجي والمعداوي والحياة والصيدليات مشتريات مباشرة للفروع حسب توجيهك؛ وباقي الموردين تحت متابعة محمد. التصنيف حسب المورد المسجل.
      </p>
    </div>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
      {[
        ['إجمالي مشتريات الفرعين', attribution.totalNet, attribution.totalInvoices],
        ['تحت متابعة محمد', attribution.managedNet, attribution.managedInvoices],
        ['مشتريات مباشرة للفروع', attribution.directNet, attribution.directInvoices],
      ].map(([label, value, invoices]) => (
        <div key={String(label)} className="rounded-xl p-3" style={{ background: 'var(--dawaa-theme-surface-raised)' }}>
          <p className="dawaa-caption text-xs font-bold">{label}</p>
          <p className="mt-1 text-xl font-black tabular-nums">{egp(Number(value))}</p>
          <p className="dawaa-caption text-xs">{n(Number(invoices))} فاتورة</p>
        </div>
      ))}
      <div className="rounded-xl p-3" style={{ background: 'var(--dawaa-theme-surface-raised)' }}>
        <p className="dawaa-caption text-xs font-bold">نسبة الشراء المباشر</p>
        <p className="mt-1 text-xl font-black tabular-nums">{share(attribution.directNet, attribution.totalNet)}</p>
        <p className="dawaa-caption text-xs">من قيمة المشتريات</p>
      </div>
    </div>
    <div className="grid gap-3 md:grid-cols-2">
      {attribution.branches.map((branch) => (
        <div key={branch.branch} className="rounded-xl border p-3 dawaa-theme-border">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <strong>{branch.branch}</strong>
            <strong className="tabular-nums">{egp(branch.totalNet)}</strong>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <p>تحت متابعة محمد <b className="block text-sm">{egp(branch.managedNet)} · {n(branch.managedInvoices)} فاتورة</b></p>
            <p>مباشر للفروع <b className="block text-sm">{egp(branch.directNet)} · {n(branch.directInvoices)} فاتورة</b></p>
          </div>
          <p className="dawaa-caption mt-2 text-xs">المباشر يمثل {share(branch.directNet, branch.totalNet)} من مشتريات الفرع.</p>
        </div>
      ))}
    </div>
    <div>
      <h4 className="mb-2 text-sm font-black">تفصيل الموردين المباشرين للفروع</h4>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {attribution.directSuppliers.filter((supplier) => supplier.invoices > 0).map((supplier) => (
          <div key={supplier.code} className="rounded-xl border p-3 dawaa-theme-border">
            <div className="flex items-baseline justify-between gap-2">
              <b>{supplier.label}</b><strong className="tabular-nums">{egp(supplier.net)}</strong>
            </div>
            <p className="dawaa-caption mt-1 text-xs">{n(supplier.invoices)} فاتورة · كود المورد {supplier.code}</p>
            <p className="dawaa-caption mt-1 text-xs">
              {supplier.branches.map((b) => b.branch.replace('فرع ', '') + ' ' + egp(b.net)).join(' · ')}
            </p>
          </div>
        ))}
        {!attribution.directSuppliers.some((supplier) => supplier.invoices > 0) &&
          <p className="dawaa-caption text-xs">لا توجد فواتير من الموردين المباشرين في الفترة.</p>}
      </div>
    </div>
    <SmallInvoiceReport from={range.from} to={through} account={account}/>
  </section>;
}

function smallInvoiceLimitKey(account: string) {
  return 'dawaa:procurement-small-invoice-limit:v1:' + account;
}
function readSmallInvoiceLimit(account: string) {
  try { return localStorage.getItem(smallInvoiceLimitKey(account)) ?? ''; } catch { return ''; }
}

function SmallInvoiceReport({ from, to, account }: { from: string; to: string; account: string }) {
  const [limitText, setLimitText] = useState(() => readSmallInvoiceLimit(account));
  const [position, setPosition] = useState({ key: '', page: 0 });
  const key = from + '|' + to + '|' + limitText;
  const page = position.key === key ? position.page : 0;
  const numericLimit = limitText.trim() === '' ? null : Number(limitText);
  const valueLimit = numericLimit !== null && Number.isFinite(numericLimit) && numericLimit >= 0 ? numericLimit : null;
  useEffect(() => {
    try {
      if (limitText.trim()) localStorage.setItem(smallInvoiceLimitKey(account), limitText);
      else localStorage.removeItem(smallInvoiceLimitKey(account));
    } catch { /* Keep the current page usable when browser storage is unavailable. */ }
  }, [account, limitText]);
  const result = useQuery({
    queryKey: ['proc-small-invoices', account, from, to, valueLimit, page],
    queryFn: () => listProcurementSmallInvoices({ from, to, value_limit: valueLimit, offset: page * 20, limit: 20 }),
    retry: false,
    staleTime: 60_000,
    gcTime: 0,
  });
  const data = result.data;
  const setPage = (next: number) => setPosition({ key, page: next });
  return <div className="space-y-3 border-t pt-3 dawaa-theme-border">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h4 className="font-black">الفواتير الصغيرة: أقل من ٣ أصناف</h4>
        <p className="dawaa-caption mt-1 text-xs">نسبة الفواتير من عدد الفواتير، ونسبة قيمتها من إجمالي الشراء.</p>
      </div>
      <label className="flex items-center gap-2 text-xs font-bold">
        حد القيمة
        <input type="number" min="0" step="100" inputMode="decimal" className="input-field !w-32"
          value={limitText} onChange={(event) => { setLimitText(event.target.value); setPosition({ key, page: 0 }); }}
          aria-label="حد قيمة الفاتورة الصغيرة"/>
        جنيه
      </label>
    </div>
    {result.error ? <p role="alert">{result.error.message}</p> : !data ? <p role="status">جارٍ حساب الفواتير الصغيرة…</p> : <>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-xl p-3" style={{ background: 'var(--dawaa-theme-surface-raised)' }}>
          <p className="dawaa-caption text-xs">كل الفواتير في الفترة</p>
          <b className="mt-1 block text-lg">{n(data.summary.all_invoice_count)} فاتورة</b>
          <span className="dawaa-caption text-xs">{egp(data.summary.all_value)}</span>
        </div>
        <div className="rounded-xl p-3" style={{ background: 'var(--dawaa-theme-surface-raised)' }}>
          <p className="dawaa-caption text-xs">أقل من ٣ أصناف</p>
          <b className="mt-1 block text-lg">{n(data.summary.small_invoice_count)} فاتورة · {share(data.summary.small_invoice_count, data.summary.all_invoice_count)}</b>
          <span className="dawaa-caption text-xs">{egp(data.summary.small_value)} · {share(data.summary.small_value, data.summary.all_value)} من القيمة</span>
        </div>
        <div className="rounded-xl p-3" style={{ background: 'var(--dawaa-theme-surface-raised)' }}>
          <p className="dawaa-caption text-xs">أقل من ٣ أصناف وداخل حد القيمة</p>
          {valueLimit === null ?
            <span className="dawaa-caption mt-1 block text-xs">اكتب حدًا بالجنيه لحساب عدد الفواتير وقيمتها داخله.</span> :
            <><b className="mt-1 block text-lg">{n(data.summary.under_limit_count ?? 0)} فاتورة · {share(data.summary.under_limit_count ?? 0, data.summary.all_invoice_count)}</b>
             <span className="dawaa-caption text-xs">{egp(data.summary.under_limit_value ?? 0)} · {share(data.summary.under_limit_value ?? 0, data.summary.all_value)} من القيمة</span></>}
        </div>
      </div>
      <p className="dawaa-caption text-xs">حد القيمة محفوظ على هذا الجهاز لهذا الحساب. الفواتير المستبعدة والموردون المستبعدون غير داخلين في النسب.</p>
      {!data.rows.length ? <p className="dawaa-caption text-xs">
        {valueLimit === null ? 'لا توجد فواتير أقل من ٣ أصناف في الفترة.' : 'لا توجد فواتير أقل من ٣ أصناف داخل حد القيمة المحدد.'}
      </p> :
        <div className="space-y-2">
          <h5 className="text-sm font-bold">
            {valueLimit === null ? 'كل الفواتير الأقل من ٣ أصناف' : 'الفواتير الأقل من ٣ أصناف وبقيمة حتى ' + egp(valueLimit)}
          </h5>
          {data.rows.map((invoice) => (
            <div key={invoice.store + '|' + invoice.serial} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs dawaa-theme-border">
              <div className="min-w-0">
                <b>{invoice.branch} · {invoice.supplier_name}</b>
                <p className="dawaa-caption mt-1">{invoice.invoice_day} · {n(invoice.items)} أصناف · {invoice.payment === 'cash' ? 'نقدي' : 'آجل'}</p>
                <p className="dawaa-caption">مسلسل {invoice.serial} · فاتورة المورد {invoice.supplier_invoice_no || '—'}</p>
              </div>
              <strong className="text-sm tabular-nums">{egp(invoice.net)}</strong>
            </div>
          ))}
          {data.total > 20 && <div className="flex items-center justify-between gap-2 text-xs">
            <button className="btn-secondary" disabled={!page} onClick={() => setPage(page - 1)}>السابق</button>
            <span>{n(page * 20 + 1)} – {n(Math.min(page * 20 + data.rows.length, data.total))} من {n(data.total)}</span>
            <button className="btn-secondary" disabled={(page + 1) * 20 >= data.total} onClick={() => setPage(page + 1)}>التالي</button>
          </div>}
        </div>}
    </>}
  </div>;
}

const pageSize = 10;
const columns = 'grid w-full grid-cols-[minmax(0,1fr)_max-content_1rem] items-center gap-2 py-3 text-start sm:grid-cols-[minmax(0,1fr)_6rem_9rem_1rem]';

function Suppliers({ period, onOpenSupplier }: { period: Period; onOpenSupplier: Props['onOpenSupplier'] }) {
  const { month, range, through, payments } = period;
  const [branch, setBranch] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [invoices, setInvoices] = useState('');
  const [position, setPosition] = useState(0);
  const rows = useMemo(() => supplierRows(month.suppliers, branch, query), [month, branch, query]);
  const page = Math.min(position, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const start = page * pageSize;
  function changePage(next: number) {
    setPosition(next);
    setSelected(null);
    setInvoices('');
  }
  return (
    <Panel className="min-w-0 space-y-3 p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="dawaa-title text-lg">الموردون <span className="dawaa-caption text-sm">({n(rows.length)})</span></h2>
        <label className="relative w-full sm:w-72">
          <Search aria-hidden size={16} className="dawaa-caption pointer-events-none absolute end-3 top-1/2 -translate-y-1/2"/>
          <input className="input-field w-full !pe-9" type="search" aria-label="بحث عن مورد" placeholder="اسم المورد أو الكود"
            maxLength={100} value={query} onChange={e => { setQuery(e.target.value); changePage(0); }}/>
        </label>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="فلترة الموردين حسب الفرع">
        {['', ...month.branches.map(b => b.branch)].map(b =>
          <button key={b} aria-pressed={branch === b} className={'dawaa-tab text-sm ' + (branch === b ? 'is-active' : '')}
            onClick={() => { setBranch(b); changePage(0); }}>
            {b ? shortBranch(b) : 'الفرعان'}
          </button>)}
      </div>
      {(branch || query.trim()) && !!rows.length && <p role="status" className="text-xs font-bold">
        إجمالي النتائج {egp(rows.reduce((sum, r) => sum + r.net, 0))} · {n(rows.reduce((sum, r) => sum + r.invoices, 0))} فاتورة
      </p>}
      {!rows.length ? <p role="status" className="py-4 text-center text-sm">لا توجد مشتريات مطابقة.</p> :
        <div className="text-sm">
          <div className={columns + ' dawaa-caption text-xs'}>
            <span>المورد</span><span className="hidden text-center sm:block">الفواتير</span>
            <span className="text-end">صافي المشتريات</span>
          </div>
          {rows.slice(start, start + pageSize).map(r => {
            const open = selected === r.code;
            return <div key={r.code} className="border-t dawaa-theme-border">
              <button className={columns + ' rounded-lg hover:bg-[var(--dawaa-theme-surface-raised)]'}
                aria-expanded={open} onClick={() => { setSelected(open ? null : r.code); setInvoices(''); }}>
                <span className="min-w-0 break-words font-bold">{r.name}
                  <span className="dawaa-caption mt-1 block text-xs sm:hidden">{n(r.invoices)} فاتورة</span>
                </span>
                <span className="hidden text-center tabular-nums sm:block">{n(r.invoices)}</span>
                <strong className="text-end tabular-nums">{egp(r.net)}</strong>
                <ChevronDown size={16} className={open ? 'rotate-180' : ''}/>
              </button>
              {open && <div className="dawaa-theme-surface mb-3 space-y-3 rounded-xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="dawaa-caption text-xs">كود المورد {r.code}</span>
                  <button className="btn-secondary text-xs" onClick={() => onOpenSupplier(r.code, branch)}>كشف الحساب</button>
                </div>
                {r.branches.map(b => {
                  const paid = payments.get(b.code + '|' + b.branch);
                  const show = invoices === b.branch;
                  return <div key={b.branch} className="space-y-2 border-t pt-3 dawaa-theme-border">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <b>{b.branch} · {egp(b.net)}</b>
                      <button className="dawaa-tab text-xs" aria-expanded={show}
                        onClick={() => setInvoices(show ? '' : b.branch)}>
                        {show ? 'إخفاء الفواتير' : 'عرض الفواتير'} ({n(b.invoices)})
                      </button>
                    </div>
                    <p className="text-xs">نقدي {egp(b.cash)} · آجل {egp(b.credit)}</p>
                    <details className="text-xs">
                      <summary className="cursor-pointer font-semibold">تواريخ الفواتير والدفعات</summary>
                      <p className="mt-2">أول فاتورة <bdi>{b.first}</bdi> · آخر فاتورة <bdi>{b.last}</bdi></p>
                      <p>عدد الدفعات {n(paid?.count ?? 0)} · من الخزنة {egp(paid?.cash ?? 0)} · خارجها {egp(paid?.manual ?? 0)}</p>
                      <p className="dawaa-caption">الدفعات بتاريخ الصرف وقد تخص دورة أقدم.</p>
                    </details>
                    {show && <PeriodInvoices code={b.code} branch={b.branch} from={range.from} to={through}
                      expected={b.invoices} format={n}/>}
                  </div>;
                })}
              </div>}
            </div>;
          })}
        </div>}
      {rows.length > pageSize && <div className="flex items-center justify-between gap-1 text-xs">
        <button className="btn-secondary" disabled={page === 0} onClick={() => changePage(page - 1)}>السابق</button>
        <span>{n(start + 1)} – {n(Math.min(start + pageSize, rows.length))} من {n(rows.length)}</span>
        <button className="btn-secondary" disabled={start + pageSize >= rows.length} onClick={() => changePage(page + 1)}>التالي</button>
      </div>}
    </Panel>
  );
}

export default function ProcurementMonth({ data, account, onNeedFrom, onOpenSupplier }: Props) {
  const period = usePurchasePeriod(data, data.today, onNeedFrom);
  const ready = period.range.from >= data.from;
  return <>
    <Panel className="space-y-4 p-3 sm:p-5">
      <PeriodPicker period={period} today={data.today}/>
      {ready ? <Summary period={period} data={data} account={account}/> : <p role="status">جارٍ تحميل الفترة…</p>}
    </Panel>
    {ready && <Suppliers key={period.range.from + period.through} period={period} onOpenSupplier={onOpenSupplier}/>}
  </>;
}
