import { accountantSyncStale } from '@/lib/accountantReport';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, MiniBox, Panel } from './DashboardPrimitives';
import type { AccountantReport, AccountantTransaction } from '@/lib/accountantReport';
import { loadPurchaseReview } from '@/lib/purchaseReview/api';
import { monthRange, uploadFreshness } from '@/lib/purchaseReview/ledger';
import { loadSalesAnalyticsSummary } from '@/lib/salesAnalyticsSummaryService';
import {
  loadMonthHandovers,
  VAULT_BRANCH,
  receiptKind,
  handedCash,
  handoverAmounts,
} from '@/lib/shiftLedgerComparison';
import { reconcilePeriod, type Disbursement } from '@/lib/purchaseReview/reconciliation';
import { shortBranch, dayLabel } from '../purchase-review/shared';

const money = (n: number | null) =>
  n == null ? '—' : n.toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج';
const change = (a: number | null, b: number | null) =>
  a == null || b == null ? '—' : money(a - b);
const titles = {
  linked: 'مرتبط بالحساب',
  pending: 'بانتظار ربط البند',
  ignored: 'مش مورد',
  conflict: 'راجع اختلاف المصدرين',
  before: 'قبل بدء المتابعة',
};
const account = (code: string) => '/purchase-review?supplier=' + encodeURIComponent(code);
const rowLabel = (t: AccountantTransaction) =>
  t.source_details?.source_row ? `سطر ${t.source_details.source_row}` : 'تفاصيل القيد';
type Inspect = (t: AccountantTransaction) => void;

async function loadSources(month: string, to: string, salesAllowed: boolean) {
  const from = month + '-01';
  const [purchases, shifts, sales] = await Promise.all([
    loadPurchaseReview(from),
    loadMonthHandovers(month),
    salesAllowed
      ? loadSalesAnalyticsSummary({ startDate: from, endDate: to }, true, {
          includeCustomerCards: false,
        })
          .then((r) => (r.errorsBySection?.sales ? null : r.dailySales))
          .catch(() => null)
      : null,
  ]);
  return { purchases, shifts, sales };
}

function Payment({ row: r, inspect }: { row: Disbursement; inspect: Inspect }) {
  return (
    <li className="dawaa-theme-border space-y-1 border-b py-3">
      <div className="flex flex-wrap items-center gap-2 font-bold">
        <span>
          {dayLabel(r.tx.date)} · {shortBranch(r.branch)} · {r.tx.category_name || 'بدون بند'}
        </span>
        <strong>{money(r.tx.amount)}</strong>
        <span className={r.status === 'linked' ? 'dawaa-caption' : 'treasury-warning-text'}>
          {titles[r.status]}
        </span>
        <button className="treasury-button" onClick={() => inspect(r.tx)}>
          {rowLabel(r.tx)}
        </button>
        {r.supplier ? (
          <Link
            className="underline"
            to={account(r.supplier) + '&movement=' + encodeURIComponent(r.tx.id)}
          >
            حساب {r.name}
          </Link>
        ) : r.status === 'pending' ? (
          <Link className="underline" to="/purchase-review?tab=review">
            راجع البند قبل الدفع
          </Link>
        ) : null}
      </div>
      {r.applies.map(({ bill, amount }) => (
        <p className="dawaa-caption" key={bill.from}>
          دورة {dayLabel(bill.from)} إلى {dayLabel(bill.to)} · {bill.invoices} فاتورة · نصيبها{' '}
          {money(amount)} · باقي الدورة الآن {money(bill.remaining)} · آخر موعد{' '}
          {dayLabel(bill.last)}
        </p>
      ))}
      {r.outside > 0 && (
        <p>خارج الدورات المعروضة {money(r.outside)} · راجع أول المدة أو الدفعات المقدمة</p>
      )}
      {r.possibleManual && (
        <p className="treasury-warning-text">
          فيه دفعة يدوية بنفس المبلغ والتاريخ والفرع. راجع المرجعين قبل أي دفع جديد.
        </p>
      )}
    </li>
  );
}
export default function SupplierReconciliation({
  report,
  vaults,
  inspect,
  salesAllowed,
}: {
  report: AccountantReport;
  vaults: string[];
  inspect: Inspect;
  salesAllowed: boolean;
}) {
  const month = report.month,
    first = month + '-01',
    last = monthRange(first).to;
  const end = report.today < last ? report.today : last;
  const [from, setFrom] = useState(first),
    [to, setTo] = useState(end);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadSources>> | null>(null);
  const [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  const scope = vaults.filter((k) => VAULT_BRANCH[k]).join(',');
  const branches = useMemo(
    () => (scope ? scope.split(',').map((k) => VAULT_BRANCH[k]) : []),
    [scope]
  );
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const active = !!scope && end >= first;
  useEffect(() => {
    let current = true;
    setData(null);
    setError('');
    if (active)
      loadSources(month, end, salesAllowed)
        .then((r) => {
          if (current) setData(r);
        })
        .catch((e) => {
          if (current) setError(e instanceof Error ? e.message : 'تعذّر تحميل تفاصيل المطابقة');
        });
    return () => {
      current = false;
    };
  }, [month, end, retry, report, salesAllowed, active]);
  const result = useMemo(() => {
    if (!data || from > to || from < first || to > end) return null;
    try {
      return {
        value: reconcilePeriod(
          data.purchases,
          report.transactions,
          data.shifts,
          data.sales,
          branches,
          { from, to }
        ),
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'تعذّرت المطابقة' };
    }
  }, [data, report, branches, from, to, first, end]);
  if (!active) return <EmptyState label="المطابقة متاحة لشكري والشامي فقط، لحد تاريخ اليوم." />;
  if (error || result?.error)
    return (
      <EmptyState
        error
        label={error || result?.error || 'تعذّرت المطابقة'}
        onRetry={() => setRetry((n) => n + 1)}
      />
    );
  if (!data) return <p role="status">جارٍ مطابقة حسابات الموردين بالتسليمات والخزنة…</p>;
  const r = result?.value;
  const plan = r?.plan;
  const attention =
    !!r &&
    (r.missing.length > 0 || r.rows.some((x) => x.status === 'conflict' || x.possibleManual));
  const matches =
    r?.suppliers.filter((x) =>
      [x.code, x.name].some((t) => t.toLowerCase().includes(query.trim().toLowerCase()))
    ) ?? [];
  const lag = uploadFreshness(data.purchases.uploads, data.purchases.today).filter(
    (x) => branches.includes(x.branch) && (!x.upload || x.upload.last_day < to)
  );
  const stale = !!report.last_error || accountantSyncStale(report.synced_at);
  const cutoff = report.vaults
    .filter((v) => vaults.includes(v.code) && VAULT_BRANCH[v.code])
    .map((v) => v.name + ' ' + (v.last_date ?? 'غير معروف'))
    .join(' · ');
  return (
    <div className="space-y-3 text-sm">
      <Panel className="space-y-2 p-4">
        <h2 className="dawaa-title text-lg">
          المبيعات والتوريدات ومدفوعات الموردين · {branches.map(shortBranch).join(' و')}
        </h2>
        <div className="flex flex-wrap gap-3">
          <label>
            من{' '}
            <input
              className="dawaa-input"
              type="date"
              value={from}
              min={first}
              max={to}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
            />
          </label>
          <label>
            إلى{' '}
            <input
              className="dawaa-input"
              type="date"
              value={to}
              min={from}
              max={end}
              onChange={(e) => e.target.value && setTo(e.target.value)}
            />
          </label>
          <Link to="/purchase-review" className="treasury-button">
            خطة الأسبوع
          </Link>
        </div>
        <p className="dawaa-caption">آخر حركة متاحة · {cutoff} · باقي الفروع خارج المطابقة.</p>
        {lag.length > 0 && (
          <p className="treasury-warning-text">
            راجع تغطية ملفات الشراء حتى نهاية الفترة · {lag.map((x) => x.store).join('، ')}
          </p>
        )}
        {!data.sales && (
          <p className="treasury-warning-text">
            {salesAllowed ? 'قراءة الفواتير غير متاحة.' : 'صافي المبيعات يحتاج صلاحية التحليلات.'}
          </p>
        )}
      </Panel>
      {!r || !plan ? (
        <EmptyState label="اختار فترة صحيحة من نفس الشهر" />
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <MiniBox label="صافي فواتير البيع" value={money(r.net)} />
            <MiniBox label="التسليمات النقدية والتحويلات" value={money(r.netShifts)} />
            <MiniBox label="وارد الخزنة تحت بنود البيع" value={money(r.received)} tone="green" />
            <MiniBox label="صادر بنود الموردين" value={money(r.issued)} tone="amber" />
          </div>
          <Panel className="space-y-2 p-4">
            <h3 className="font-black">فين الفرق؟</h3>
            <p>
              مبيعات الشيفتات {money(r.shiftSales)} · الفرق عن الفواتير{' '}
              {change(r.net, r.shiftSales)} · صافي التسليمات ناقص الوارد{' '}
              {change(r.netShifts, r.received)}
            </p>
            {r.shiftSales !== null && (
              <>
                <p>
                  مصروفات الدرج {money(r.cashExpenses)} · الكاش المتوقع بعد المصروفات{' '}
                  {money(r.expectedCash)} · الكاش المسلم {money(r.handed)} · التحويلات{' '}
                  {money(r.transfers)}
                </p>
                {r.estimatedCount > 0 && (
                  <p className="treasury-warning-text">
                    الكاش في {r.estimatedCount} شيفت محسوب من المبيعات بعد مصروفات الدرج لغياب مبلغ
                    التسليم الفعلي.
                  </p>
                )}
                <p>
                  الكاش الوارد {money(r.recordedCash)} · فرق الكاش{' '}
                  {change(r.handed, r.recordedCash)} · الوارد الإلكتروني{' '}
                  {money(r.recordedElectronic)} · فرق التحويلات{' '}
                  {change(r.transfers, r.recordedElectronic)}
                </p>
                <p className="dawaa-caption">
                  الفرق الموجب معناه إن التسليم أعلى من الوارد المسجل. السالب معناه إن الوارد أعلى.
                </p>
              </>
            )}
            <p>
              وارد البيع ناقص صادر الموردين <strong>{change(r.received, r.issued)}</strong> · وارد
              آخر {money(r.otherIn)} · صادر آخر {money(r.otherOut)} · صافي حركة الخزنة{' '}
              {money(r.received + r.otherIn - r.issued - r.otherOut)}
            </p>
            <p className="dawaa-caption">
              المقارنة حسب يوم التشغيل وتاريخ القيد. الوارد ممكن يغطي شيفتات من يوم تاني، والفرق
              محتاج إيصالات. لا ننسب دفعة مورد لشيفت بعينه.
            </p>
            <p className="dawaa-caption">
              وارد نقدي بوصف «فيزا» ضمن الإلكتروني للمراجعة. التصفيات المستبعدة ضمن باقي حركة
              الخزنة. الشرطة تعني غياب بيانات المرحلة.
            </p>
          </Panel>
          <Panel className="space-y-2 p-4">
            <h3 className="font-black">من الخزنة لحساب المورد</h3>
            <p>
              ظهر في الحسابات {money(r.linked)} · معلق {money(r.pending)} · اختلاف أو قبل المتابعة{' '}
              {money(r.review)}
            </p>
            <p className="dawaa-caption">
              كل قيد محسوب مرة واحدة. الربط برقم الحركة والبند المعتمد في فرعها. توزيع الدفعات على
              الدورات محسوب بالأقدم أولًا، ومحتاج كشف المورد لتأكيد تخصيص الفواتير.
            </p>
            {!!r.missing.length && (
              <p role="alert">
                في حسابات المشتريات {r.missing.length} حركات غائبة من التقرير. حدّث المصدرين قبل
                الاعتماد.
              </p>
            )}
            {attention && (
              <p role="alert" className="treasury-warning-text">
                فيه قيود محتاجة مطابقة أو احتمال تسجيل يدوي مكرر. راجع المصدرين قبل الاعتماد على
                الالتزام.
              </p>
            )}
            <div className="space-y-2 py-2">
              <h4 className="font-bold">كل مورد في كل فرع · اضغط لعرض الدفعات</h4>
              <input
                className="dawaa-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="اسم المورد أو الكود"
                aria-label="فلتر الموردين"
              />
              <div className="max-h-80 overflow-auto">
                {matches.map((g) => (
                  <details
                    key={g.code + '|' + g.branch}
                    className="dawaa-theme-border border-t py-2"
                  >
                    <summary className="cursor-pointer">
                      <strong>
                        {g.name} · {shortBranch(g.branch)}
                      </strong>{' '}
                      · {g.invoices} فاتورة بقيمة {money(g.net)} · {g.entries.length} دفعات مرتبطة
                      بقيمة {money(g.paid)}
                    </summary>
                    <p className="dawaa-caption">
                      الشراء يشمل النقدي والآجل. الصرف مرتبط بتاريخ الدفع وقد يغطي مشتريات سابقة.{' '}
                      <Link className="underline" to={account(g.code)}>
                        افتح حساب المورد
                      </Link>
                    </p>
                    <ul>
                      {g.entries.map((x) => (
                        <Payment key={x.tx.id} row={x} inspect={inspect} />
                      ))}
                    </ul>
                  </details>
                ))}
                {!matches.length && <p>مفيش مورد مطابق في الفترة دي.</p>}
              </div>
            </div>
            <h4 className="font-bold">مراجعة قيود الخزنة</h4>
            <select
              aria-label="حالة الدفع"
              className="dawaa-input"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">كل الحركات</option>
              {Object.entries(titles).map(([k, t]) => (
                <option value={k} key={k}>
                  {t} ({r.rows.filter((x) => x.status === k).length})
                </option>
              ))}
            </select>
            <ul className="max-h-96 overflow-y-auto">
              {r.rows
                .filter((x) => filter === 'all' || x.status === filter)
                .map((x) => (
                  <Payment key={x.tx.id} row={x} inspect={inspect} />
                ))}
            </ul>
            {!r.rows.length && <p>لا توجد قيود شركات أو مخازن في الفترة.</p>}
          </Panel>
          <Panel className="space-y-2 p-4">
            <h3 className="font-black">
              الالتزام بمواعيد الموردين ·{' '}
              {attention || stale || lag.length > 0
                ? 'معلّق للمراجعة'
                : plan.percent == null
                  ? 'لا توجد دورات مكتملة مستحقة'
                  : plan.percent.toFixed(1) + '٪'}
            </h3>
            <p>
              انتهت مهلتها في الفترة {money(plan.due)} · اتسدد في الموعد {money(plan.onTime)} · بعد
              الموعد {money(plan.late)} · لسه مفتوح {money(plan.open)}
            </p>
            <p className="dawaa-caption">
              تقدير حسب التوزيع بالأقدم من الدفعات المسجلة حتى {data.purchases.today}، للدورات اللي
              انتهى آخر يوم لها في الفترة قبل اليوم. الدورات الناقصة المستبعدة {plan.partial}.
              المعلّق لا يخصم حتى الربط. راجع أي نقص في الملفات أولًا.
            </p>
            {stale && <p role="alert">حدّث مزامنة الخزنة قبل اعتماد النسبة.</p>}
            {plan.rows.map(({ name, bill: b, early, late, open }) => (
              <p key={b.branch + b.supplier_code + b.from}>
                <Link className="underline" to={account(b.supplier_code)}>
                  {name} · {shortBranch(b.branch)}
                </Link>{' '}
                · آخر موعد {dayLabel(b.last)} · في الموعد {money(early)} · متأخر مدفوع {money(late)}{' '}
                · باقي {money(open)}
              </p>
            ))}
          </Panel>
          <Panel className="space-y-2 p-4">
            <h3 className="font-black">حركة كل يوم وفرع</h3>
            {r.days.map((d) => (
              <details className="dawaa-theme-border border-t py-2" key={d.date + d.branch}>
                <summary className="cursor-pointer font-bold">
                  {dayLabel(d.date)} · {shortBranch(d.branch)} · بيع {money(d.net)} · صافي تسليم{' '}
                  {money(d.shifts.length ? d.netShifts : null)} · وارد {money(d.received)} · صرف
                  للموردين {money(d.issued)}
                </summary>
                <p>
                  {d.net === null ? 'لا تظهر بيانات بيع' : d.count + ' فاتورة'} · {d.shifts.length}{' '}
                  تسليم · مبيعات الشيفتات {money(d.shifts.length ? d.shiftSales : null)}
                </p>
                {!!d.shifts.length && (
                  <p>
                    مصروفات الدرج {money(d.cashExpenses)} · فرق الكاش{' '}
                    {change(d.handed, d.recordedCash)} · فرق التحويلات{' '}
                    {change(d.transfers, d.recordedElectronic)}
                  </p>
                )}
                {d.shifts.map((s) => {
                  const amounts = handoverAmounts(s);
                  return (
                    <p key={s.id}>
                      {s.shift_type} · للمحاسب {money(handedCash(s))}{' '}
                      {s.cash_handover == null ? 'تقديري' : ''}{' '}
                      {amounts.cashVariance !== 0 && (
                        <span>· المتوقع {money(amounts.toAccountant)}</span>
                      )}{' '}
                      · تحويلات {money(amounts.transfers)} منها أخرى {money(amounts.other)}{' '}
                      {s.source_date && s.source_date !== d.date ? '· مسجل ' + s.source_date : ''}
                    </p>
                  );
                })}
                {d.receipts.map((t) => (
                  <button className="treasury-button m-1" key={t.id} onClick={() => inspect(t)}>
                    {receiptKind(t) === 'visaNote' ? 'فيزا للمراجعة' : t.category_name} ·{' '}
                    {money(t.amount)} · {rowLabel(t)}
                  </button>
                ))}
                <ul>
                  {d.payments.map((x) => (
                    <Payment key={x.tx.id} row={x} inspect={inspect} />
                  ))}
                </ul>
              </details>
            ))}
          </Panel>
        </>
      )}
    </div>
  );
}
