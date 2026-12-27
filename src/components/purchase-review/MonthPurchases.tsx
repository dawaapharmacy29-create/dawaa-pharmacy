import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import { listReviewInvoices, type ReviewInvoice } from '@/lib/purchaseReview/api';
import type { PurchaseBranch } from '@/lib/purchaseReview/ePlusReport';
import {
  allPayments,
  monthRange,
  monthSummary,
  type PurchaseReviewData,
} from '@/lib/purchaseReview/ledger';
import { count, dayLabel, money, monthLabel } from './shared';

// «مشتريات الشهر»: what each branch bought in a month (or any period), credit and cash apart.

export default function MonthPurchases({
  data,
  today,
  onNeedFrom,
  onOpenSupplier,
}: {
  data: PurchaseReviewData;
  today: string;
  onNeedFrom: (from: string) => void;
  onOpenSupplier: (code: string) => void;
}) {
  const [monthOffset, setMonthOffset] = useState(0);
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const range = useMemo(
    () => custom ?? monthRange(today, monthOffset),
    [custom, today, monthOffset]
  );
  // A period starting before the loaded data asks the server for more.
  useEffect(() => {
    if (range.from < data.from) onNeedFrom(range.from);
  }, [range.from, data.from, onNeedFrom]);
  const through = range.to > today ? today : range.to;
  const month = useMemo(
    () => monthSummary(data, { from: range.from, to: through }),
    [data, range.from, through]
  );
  const [q, setQ] = useState('');
  const [branch, setBranch] = useState('');
  const [selected, setSelected] = useState('');
  const payments = useMemo(() => {
    const sums = new Map<string, { cash: number; manual: number; count: number }>();
    for (const p of allPayments(data)) {
      if (p.amount <= 0 || p.paid_on < range.from || p.paid_on > through) continue;
      const key = p.supplier_code + '|' + p.branch;
      const group = sums.get(key) ?? { cash: 0, manual: 0, count: 0 };
      group[p.source === 'treasury' ? 'cash' : 'manual'] += p.amount;
      group.count++;
      sums.set(key, group);
    }
    return sums;
  }, [data, range.from, through]);
  const shown = month.suppliers.filter(
    (s) =>
      (!branch || branch === s.branch) &&
      [s.code, s.name].some((v) => v.toLowerCase().includes(q.trim().toLowerCase()))
  );
  if (range.from < data.from) return <Panel className="p-4">جارٍ تحميل الفترة…</Panel>;
  const date =
    'dawaa-theme-surface dawaa-theme-border rounded-lg border px-2 py-1 text-xs font-bold';

  return (
    <Panel className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="dawaa-title text-lg">
            مشتريات {custom ? 'الفترة' : monthLabel(range.from)}
          </h2>
          <p className="dawaa-caption text-xs font-bold">
            من {dayLabel(range.from)} لـ {dayLabel(range.to > today ? today : range.to)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            className="dawaa-tab text-xs"
            onClick={() => {
              setCustom(null);
              setMonthOffset((m) => m - 1);
            }}
            aria-label="الشهر اللي قبله"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            className={`dawaa-tab text-xs ${!custom && monthOffset === 0 ? 'is-active' : ''}`}
            onClick={() => {
              setCustom(null);
              setMonthOffset(0);
            }}
          >
            الشهر ده
          </button>
          <button
            type="button"
            className="dawaa-tab text-xs"
            disabled={!custom && monthOffset >= 0}
            onClick={() => {
              setCustom(null);
              setMonthOffset((m) => Math.min(0, m + 1));
            }}
            aria-label="الشهر اللي بعده"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="date"
            value={range.from}
            max={today}
            onChange={(e) =>
              e.target.value &&
              setCustom({
                from: e.target.value,
                to: range.to < e.target.value ? e.target.value : range.to,
              })
            }
            className={date}
            aria-label="من"
          />
          <input
            type="date"
            value={through}
            min={range.from}
            max={today}
            onChange={(e) => e.target.value && setCustom({ from: range.from, to: e.target.value })}
            className={date}
            aria-label="لحد"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {(
          [
            [
              'صافي المشتريات',
              month.total.net,
              'var(--dawaa-theme-heading)',
              `${count(month.total.invoices)} فاتورة`,
            ],
            [
              'آجل',
              month.total.credit,
              'var(--dawaa-status-danger-text)',
              'بيتدفع في ميعاد كل مورد',
            ],
            ['نقدي', month.total.cash, 'var(--dawaa-status-success-text)', 'اتدفع من الدرج'],
            [
              'مش محسوب',
              month.total.excluded,
              'var(--dawaa-theme-muted, inherit)',
              'تحويلات ما بينّا وجرد ومستثنى',
            ],
          ] as const
        ).map(([label, value, color, note]) => (
          <div
            key={label}
            className="rounded-2xl p-3"
            style={{ background: 'var(--dawaa-theme-surface-raised)' }}
          >
            <p className="dawaa-caption text-[11px] font-black">{label}</p>
            <p className="text-2xl font-black tabular-nums" style={{ color }}>
              {money(value)}
            </p>
            <p className="dawaa-caption text-[11px] font-bold">{note}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {month.branches.map((b) => {
          return (
            <div
              key={b.branch}
              className="rounded-2xl p-3"
              style={{ background: 'var(--dawaa-theme-surface-raised)' }}
            >
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <p className="text-base font-black" style={{ color: 'var(--dawaa-theme-heading)' }}>
                  {b.branch}
                </p>
                <p className="text-lg font-black tabular-nums">{money(b.net)}</p>
              </div>
              <table className="w-full text-xs font-bold">
                <thead className="dawaa-caption">
                  <tr>
                    <th className="text-start">المخزن</th>
                    <th className="text-start">آجل</th>
                    <th className="text-start">نقدي</th>
                    <th className="text-start">مش محسوب</th>
                  </tr>
                </thead>
                <tbody>
                  {b.stores.map((s) => (
                    <tr key={s.store}>
                      <td className="py-1">{s.store}</td>
                      <td className="tabular-nums">{money(s.credit)}</td>
                      <td className="tabular-nums">{money(s.cash)}</td>
                      <td className="dawaa-caption tabular-nums">{money(s.excluded)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      <div className="mt-5 space-y-2">
        <h3 className="text-lg font-black">كل الموردين اللي اشترينا منهم في الفترة</h3>
        <p className="dawaa-caption text-xs">
          الدفعات بتاريخ الصرف وقد تخص دورة أقدم. النقدي اتدفع من الدرج. اضغط على أي صف لمراجعة
          الفواتير.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            className={date}
            placeholder="اسم المورد أو كوده"
            aria-label="ابحث عن مورد"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select
            value={branch}
            aria-label="الفرع"
            className={date}
            onChange={(e) => setBranch(e.target.value)}
          >
            <option value="">كل الفروع</option>
            {month.branches.map((b) => (
              <option key={b.branch}>{b.branch}</option>
            ))}
          </select>
        </div>
        <p className="text-xs font-black">
          {count(shown.reduce((n, s) => n + s.invoices, 0))} فاتورة ·{' '}
          {money(shown.reduce((n, s) => n + s.net, 0))} جنيه
        </p>
        {shown.map((s) => {
          const key = s.code + '|' + s.branch;
          const paid = payments.get(key);
          return (
            <div key={key} className="dawaa-theme-border rounded-xl border p-3 text-sm">
              <button
                type="button"
                className="w-full text-start"
                aria-expanded={selected === key}
                onClick={() => setSelected(selected === key ? '' : key)}
              >
                <span className="flex flex-wrap justify-between gap-2 font-black">
                  <span>
                    {s.name} · {s.branch}
                  </span>
                  <span>
                    {count(s.invoices)} فاتورة · {money(s.net)} ج
                  </span>
                </span>
                <span className="dawaa-caption block text-xs">
                  أول فاتورة {s.first} · آخر فاتورة {s.last} · آجل {money(s.credit)} · نقدي{' '}
                  {money(s.cash)}
                </span>
                <span className="block text-xs">
                  {count(paid?.count ?? 0)} دفعات · من الخزنة {money(paid?.cash ?? 0)} · خارجها{' '}
                  {money(paid?.manual ?? 0)}
                </span>
              </button>
              {selected === key && (
                <>
                  <button className="dawaa-tab text-xs" onClick={() => onOpenSupplier(s.code)}>
                    حساب المورد ودورات السداد
                  </button>
                  <PeriodInvoices
                    key={range.from + through}
                    code={s.code}
                    branch={s.branch}
                    from={range.from}
                    to={through}
                    expected={s.invoices}
                  />
                </>
              )}
            </div>
          );
        })}
        {!shown.length && <p>لا توجد مشتريات مطابقة للفترة والفلتر.</p>}
      </div>
    </Panel>
  );
}

function PeriodInvoices({
  code,
  branch,
  from,
  to,
  expected,
}: {
  code: string;
  branch: PurchaseBranch;
  from: string;
  to: string;
  expected: number;
}) {
  const [rows, setRows] = useState<ReviewInvoice[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setRows(null);
    setError('');
    if ((Date.parse(to) - Date.parse(from)) / 864e5 > 400) {
      setError('اختار فترة أقصر لفتح التفاصيل، بحد أقصى ٤٠٠ يوم فرق.');
      return;
    }
    listReviewInvoices({ supplier_code: code, branch, from, to })
      .then((x) => {
        if (live) setRows(x.filter((i) => !i.excluded));
      })
      .catch(() => {
        if (live) setError('تعذّر تحميل الفواتير. اقفل الصف وافتحه للمحاولة.');
      });
    return () => {
      live = false;
    };
  }, [from, to, branch, code, expected]);
  if (error) return <p role="alert">{error}</p>;
  if (!rows) return <p role="status">جارٍ تحميل الفواتير…</p>;
  return (
    <div className="max-h-64 overflow-auto text-xs">
      {rows.length !== expected && (
        <p role="alert">
          عدد الفواتير الظاهرة مختلف عن الملخص. حدّث أو اختار فترة أقصر. حد المصدر ١٠٠٠ فاتورة.
        </p>
      )}
      {rows.map((i) => (
        <p key={i.store + '|' + i.serial} className="dawaa-theme-border border-b py-2">
          {i.invoice_at.slice(0, 10)} · {i.store} · مسلسل {i.serial} · رقم المورد{' '}
          {i.supplier_invoice_no || '—'} · {i.payment === 'credit' ? 'آجل' : 'نقدي'} ·{' '}
          {money(i.net)} ج
        </p>
      ))}
    </div>
  );
}
