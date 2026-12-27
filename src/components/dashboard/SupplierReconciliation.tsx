import ReconciliationMode from './ReconciliationMode';
import { supplierIssue } from '@/lib/purchaseReview/reviewQueue';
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
import { cairoDayOf } from '@/lib/time/cairoDateBoundary';
import type { PurchaseBranch } from '@/lib/purchaseReview/ePlusReport';
import { reconcilePeriod, methods, type Disbursement } from '@/lib/purchaseReview/reconciliation';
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

type Summary = ReturnType<typeof reconcilePeriod>;
const tabs = ['الملخص', 'وسائل الدفع', 'الشيفتات', 'الصرف والسلف', 'خارج البيع', 'الموردين'];
function Entry({ t, inspect }: { t: AccountantTransaction; inspect: Inspect }) {
  return (
    <button
      type="button"
      className="treasury-button m-1 max-w-full whitespace-normal text-start"
      onClick={() => inspect(t)}
    >
      {dayLabel(t.date)} · {shortBranch(VAULT_BRANCH[t.vault_code])} ·{' '}
      {t.direction === 'in' ? 'وارد' : 'صادر'} {t.category_name || t.classification} ·{' '}
      {money(t.amount)} · {rowLabel(t)}
    </button>
  );
}
function TenderRows({ trace, inspect }: { trace: Summary['trace']; inspect: Inspect }) {
  return (
    <div className="divide-y">
      {trace.channels.map((c) => (
        <details key={c.name} className="py-2">
          <summary className="cursor-pointer">
            <strong>{c.name}</strong> · شيفتات {money(c.submitted)} ·{' '}
            {c.recorded == null ? (
              'مفيش بند خزنة مستقل'
            ) : (
              <>
                وارد {money(c.recorded)} ·{' '}
                {c.gap === null
                  ? 'لا توجد تسليمات'
                  : c.gap === 0
                    ? 'متساويان'
                    : (c.gap > 0 ? 'الشيفت أعلى بـ' : 'الوارد أعلى بـ') + money(Math.abs(c.gap))}
              </>
            )}
          </summary>
          {trace.rows
            .filter((x) => x.parts[methods.indexOf(c.name)] !== 0)
            .map((x) => (
              <p key={x.s.id} className="dawaa-caption">
                {shortBranch(x.s.branch as PurchaseBranch)} · {dayLabel(x.s.shift_date)} ·{' '}
                {x.s.shift_type} · {money(x.parts[methods.indexOf(c.name)])} · الإقفال{' '}
                {x.closed ?? 'غير متاح'}
              </p>
            ))}
          {c.entries.map((t) => (
            <Entry key={t.id} t={t} inspect={inspect} />
          ))}
          {!c.entries.length && <small>مفيش وارد مستقل ظاهر بنفس الوسيلة.</small>}
        </details>
      ))}
    </div>
  );
}
function CollectionsView({ r, inspect, tab }: { r: Summary; inspect: Inspect; tab: string }) {
  const [search, setSearch] = useState(''),
    [parts, setParts] = useState<Record<string, string>>({});
  const { trace } = r,
    { visa } = trace;
  const cash = trace.channels[3].entries;
  const read = (t: AccountantTransaction) => {
    const input = (parts[t.id] || '')
      .trim()
      .replace(/[٠-٩]/g, (x) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(x)))
      .replace('٫', '.')
      .replace('،', '.')
      .replace(',', '.');
    if (!input) return 0;
    const v = Math.round(Number(input) * 100);
    return /^\d+(\.\d{1,2})?$/.test(input) && v >= 0 && v <= Math.round(t.amount * 100) ? v : null;
  };
  const invalid = cash.some((t) => read(t) === null);
  const split = cash.reduce((n, t) => n + (read(t) ?? 0), 0) / 100;
  const matches = (t: AccountantTransaction) =>
    [t.category_name, t.description, t.date, t.amount, t.source_details?.source_row].some((v) =>
      String(v ?? '').includes(
        search.trim().replace(/[٠-٩]/g, (x) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(x)))
      )
    );
  const filterBox = (
    <input
      className="dawaa-input"
      aria-label="بحث الخزنة"
      type="search"
      placeholder="سطر أو بند أو مبلغ أو تاريخ"
      value={search}
      onChange={(e) => setSearch(e.target.value)}
    />
  );
  if (tab === 'وسائل الدفع')
    return (
      <>
        <Panel className="space-y-2 p-4">
          <h3 className="font-black">مقارنة طرق التحصيل</h3>
          <p className="dawaa-caption">
            افتح الوسيلة لتتبّع الشيفتات وأصل كل قيد. الكاش بعد مصاريف الدرج. الوارد النقدي بوصف
            فيزا محسوب مرة واحدة مع الفيزا.
          </p>
          <TenderRows trace={trace} inspect={inspect} />
        </Panel>
        <Panel className="space-y-2 p-4">
          <h3 className="font-black">الفيزا من تاريخ الإقفال لآخر يوم مختار</h3>
          <div className="grid grid-cols-2 gap-2">
            <MiniBox label="مرّ ٣ أيام أو أكتر" value={money(visa.aged)} />
            <MiniBox label="في اليوم التاني" value={money(visa.window)} />
            <MiniBox label="قبل اليوم التاني" value={money(visa.recent)} />
            <MiniBox label="تاريخ الإقفال غير متاح" value={money(visa.unknown)} />
          </div>
          <p>الفرق لو كل الوارد اتخصّص للأقدم · {change(visa.aged, trace.channels[2].recorded)}</p>
          <p className="dawaa-caption">
            يومان أو ثلاثة تقويمية من وقت تسجيل التسليم بتوقيت القاهرة. القيد ممكن يخص تسويات مجمعة
            أو فترة سابقة. مفيش تأكيد بنكي أو احتساب عمولات هنا. المرشحات داخل الفترة فقط وممكن تظهر
            لأكتر من قيد من غير ما نوزع مبلغها.
          </p>
          {visa.candidates.map(({ t, eligible, amount }) => (
            <details key={t.id} className="py-2">
              <summary className="cursor-pointer">
                {dayLabel(t.date)} · {shortBranch(VAULT_BRANCH[t.vault_code])} · وارد{' '}
                {money(t.amount)} · إقفالات محتملة {money(amount)}
              </summary>
              <Entry t={t} inspect={inspect} />
              {eligible.map((x) => (
                <p key={x.s.id}>
                  تشغيل {x.s.shift_date} · {x.s.shift_type} · إقفال {x.closed} · {money(x.m.visa)}
                </p>
              ))}
            </details>
          ))}
        </Panel>
      </>
    );
  if (tab === 'الصرف والسلف')
    return (
      <Panel className="space-y-3 p-4">
        <h3 className="font-black">المصروفات والتحويلات والسلف</h3>
        <div className="grid grid-cols-2 gap-2">
          <MiniBox label="كل الوارد" value={money(trace.incoming)} />
          <MiniBox label="كل الصادر" value={money(trace.outgoing)} />
          <MiniBox
            label="مصروف درج محسوب في التسليم"
            value={money(r.shiftSales === null ? null : r.cashExpenses)}
          />
          <MiniBox label="صادر موصوف بسلفة" value={money(trace.advancesTotal)} />
        </div>
        <p className="dawaa-caption">
          سلف الخزنة داخلة في الصادر. مصروف الدرج اتخصم في حساب الكاش المتوقع. التسمية لا تثبت الدفع
          من فودافون، ومفيش خصم جديد من الوارد. خصم المرتب محتاج مرجع صرف.
        </p>
        <details>
          <summary className="cursor-pointer font-bold">
            السلف الظاهرة بالخزنة وتفاصيل مصروفات الشيفتات
          </summary>
          {trace.advances.map((t) => (
            <Entry key={t.id} t={t} inspect={inspect} />
          ))}
          {trace.rows
            .filter((x) => x.m.expenses !== 0)
            .map(({ s, m }) => (
              <div className="py-2" key={s.id}>
                {dayLabel(s.shift_date)} · {shortBranch(s.branch as PurchaseBranch)} ·{' '}
                {s.shift_type} · صرف {money(m.expenses)} · منه درج {money(m.cashExpenses)}
                {m.realExpenseLines.map((item, i) => (
                  <p key={i} className="dawaa-caption">
                    {item.category || 'مصروف'} · {money(Number(item.amount))} ·{' '}
                    {item.payment_source === 'cash'
                      ? 'كاش'
                      : item.payment_source || 'المصدر غير محدد'}
                  </p>
                ))}
              </div>
            ))}
        </details>
        <details>
          <summary className="cursor-pointer font-bold">
            وارد وصادر بنفس السطر والقيمة · {trace.pairs.length} أزواج
          </summary>
          <p>الطرفين موجودين في الإجماليات. راجع أصل الحركة قبل ربطها بالمورد أو بالسلفة.</p>
          {trace.pairs.map((x) => (
            <div key={x.incoming.id}>
              <Entry t={x.incoming} inspect={inspect} />
              <Entry t={x.outgoing} inspect={inspect} />
            </div>
          ))}
        </details>
        {filterBox}
        {trace.groups.map((g) => (
          <details key={g.name}>
            <summary className="cursor-pointer">
              {g.name} · {money(g.amount)} · نتائج {g.entries.filter(matches).length} من{' '}
              {g.entries.length}
            </summary>
            {g.entries.filter(matches).map((t) => (
              <Entry t={t} key={t.id} inspect={inspect} />
            ))}
          </details>
        ))}
      </Panel>
    );
  if (tab === 'خارج البيع')
    return (
      <Panel className="space-y-3 p-4">
        <h3 className="font-black">تجربة فصل الحرق من توريد الكاش</h3>
        <p>
          الحرق مختلط بالمبيعات ومفيش علامة تميزه. اكتب مبلغ معروف من إذن خروج الأصناف. التجربة
          مؤقتة وبتتمسح لما تغيّر التبويب أو الفترة، وإجمالي وارد الخزنة ثابت.
        </p>
        {invalid ? (
          <p role="alert">راجع المبالغ. كل مبلغ من صفر لقيمة الإيصال وبحد أقصى منزلتين عشريتين.</p>
        ) : (
          <>
            <p>
              المفصول {money(split)} · وارد البيع بعد الفصل {money(r.received - split)} · التسليم
              ناقص الوارد بعد الفصل {change(r.netShifts, r.received - split)}
            </p>
            <button className="treasury-button" onClick={() => setParts({})}>
              مسح التجربة
            </button>
          </>
        )}
        {filterBox}
        {cash.filter(matches).map((t) => (
          <div key={t.id} className="flex flex-wrap items-center gap-2">
            <Entry t={t} inspect={inspect} />
            <label>
              منه حرق{' '}
              <input
                inputMode="decimal"
                className="dawaa-input"
                value={parts[t.id] ?? ''}
                aria-invalid={read(t) === null}
                onChange={(e) => setParts({ ...parts, [t.id]: e.target.value })}
              />
            </label>
            {read(t) === null && <strong>مبلغ غير صالح</strong>}
          </div>
        ))}
        {!cash.length && <p>لا يظهر وارد كاش في الفترة المختارة.</p>}
      </Panel>
    );
  return null;
}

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
const unposted = (d: Summary['days'][number]) =>
  d.shifts.length > 0 && !d.receipts.length && d.netShifts > 0;

function SupplierIssues({ r, inspect, incomplete, openDays }: {
  r: Summary; inspect: Inspect; incomplete: boolean; openDays: (filter: string) => void;
}) {
  const issues = r.rows.filter(row => supplierIssue(row) !== null);
  const overdue = r.plan.rows.filter(row => row.open > 0);
  const absent = r.days.filter(d => d.absent.length);
  const repeated = r.days.filter(d => d.repeated.length);
  const missingReceipt = r.days.filter(unposted);
  return (
    <Panel className="space-y-3 p-4">
      <h3 className="font-black">دفعات الموردين المحتاجة مراجعة ({issues.length + r.missing.length})</h3>
      {!!r.pending && <p className="treasury-warning-text">دفعات في انتظار ربط البند · {money(r.pending)}</p>}
      {!!r.missing.length && (
        <div role="alert">
          <p>حركات في المشتريات مش ظاهرة في الخزنة. حدّث المصدرين وطابق رقم الحركة.</p>
          {r.missing.map(t => (
            <p key={t.id} className="break-words py-1 text-xs">
              {shortBranch(t.branch)} · {t.day} · {t.category} · {money(t.amount)} · <bdi>{t.id}</bdi>
            </p>
          ))}
        </div>
      )}
      {!issues.length && !r.missing.length && (
        <p>{incomplete ? 'لا توجد استثناءات ظاهرة في القيود المتاحة. راجع تغطية الملفات أولًا.' :
          'لا توجد دفعات معلّقة أو قيود مختلفة في الفترة المحددة.'}</p>
      )}
      {issues.map(row => (
        <details key={row.tx.id} className="treasury-fold">
          <summary>
            <span className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span>{dayLabel(row.tx.date)} · {shortBranch(row.branch)} · {row.name || row.tx.category_name || 'بدون بند'}</span>
              <span>{money(row.tx.amount)}</span>
            </span>
            <span className="treasury-warning-text mt-1 block text-xs">{supplierIssue(row)}</span>
          </summary>
          <div className="treasury-expanded">
            <ul><Payment row={row} inspect={inspect}/></ul>
            <p className="break-all">رقم الحركة · <bdi>{row.tx.id}</bdi></p>
          </div>
        </details>
      ))}
      {!!r.plan.partial && <p className="treasury-warning-text">
        {r.plan.partial} دورة غير مكتملة. راجع بداية المتابعة قبل تقييم التأخير.
      </p>}
      {!!overdue.length && (
        <details className="treasury-fold">
          <summary className="font-bold">دورات فات موعدها وفيها رصيد مفتوح ({overdue.length}) · {money(r.plan.open)}</summary>
          <p className="dawaa-caption text-xs">التخصيص بالأقدم تقديري. راجع كشف المورد والدفعات المعلّقة قبل السداد.</p>
          {overdue.map(({name, bill, open}) => (
            <p key={bill.branch + bill.supplier_code + bill.from} className="py-1">
              <Link className="underline" to={account(bill.supplier_code)}>{name} · {shortBranch(bill.branch)}</Link>
              {' '}· آخر موعد {dayLabel(bill.last)} · باقي {money(open)}
            </p>
          ))}
        </details>
      )}
      {(!!absent.length || !!repeated.length || !!missingReceipt.length) && (
        <div className="space-y-2 border-t pt-3 dawaa-theme-border">
          <h3 className="font-bold">تغطية التوريدات</h3>
          <p className="dawaa-caption text-xs">راجع الإقفال وتاريخ التوريد. شيفت اليوم ممكن يكون لسه مفتوح.</p>
          <div className="flex flex-wrap gap-2">
            {!!absent.length && <button className="treasury-button" onClick={() => openDays('absent')}>إقفالات غير ظاهرة ({absent.length})</button>}
            {!!repeated.length && <button className="treasury-button" onClick={() => openDays('repeat')}>تكرار محتمل ({repeated.length})</button>}
            {!!missingReceipt.length && <button className="treasury-button" onClick={() => openDays('unposted')}>تسليم بلا وارد بنفس اليوم ({missingReceipt.length})</button>}
          </div>
        </div>
      )}
    </Panel>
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
  const [all, setAll] = useState(false);
  const [tab, setTab] = useState(tabs[0]);
  const [dayScope, setDayScope] = useState('all');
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
  const ranked = (r?.days ?? [])
    .filter(
      (d) =>
        dayScope === 'all' ||
        (dayScope === 'unposted' && unposted(d)) ||
        (dayScope === 'absent'
          ? d.absent.length > 0
          : dayScope === 'repeat'
            ? d.repeated.length > 0
            : dayScope === 'none'
              ? d.receipts.length === 0
              : dayScope === 'cash' && d.shifts.length > 0 &&
                d.net != null &&
                d.recordedCash > Math.max(d.net, d.shiftSales))
    )
    .sort((a, b) => {
      const score = (d: typeof a) =>
        Math.max(
          d.net != null && d.shifts.length ? Math.abs(d.net - d.shiftSales) : 0,
          d.shifts.length ? Math.abs(d.netShifts - d.received) : 0
        );
      return score(b) - score(a);
    });
  const attention =
    !!r &&
    (r.missing.length > 0 ||
      r.rows.some((x) => (x.status !== 'linked' && x.status !== 'ignored') || x.possibleManual));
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
          <ReconciliationMode all={all} change={setAll}/>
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
      ) : !all ? (
        <SupplierIssues r={r} inspect={inspect} incomplete={stale || !!lag.length || !data.sales}
          openDays={filter => { setDayScope(filter); setTab('الشيفتات'); setAll(true); }}/>
      ) : (
        <>
          <nav aria-label="تتبع التوريدات" className="flex flex-wrap gap-2">
            {tabs.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={tab === name}
                className={
                  'treasury-button ' + (tab === name ? 'font-bold ring-2 ring-teal-600' : '')
                }
                onClick={() => setTab(name)}
              >
                {name}
              </button>
            ))}
          </nav>
          {stale && (
            <p role="alert" className="treasury-warning-text">
              مزامنة الخزنة متأخرة. راجع آخر حركة قبل الاعتماد.
            </p>
          )}
          <CollectionsView
            key={[tab, scope, from, to].join('|')}
            r={r}
            inspect={inspect}
            tab={tab}
          />
          {tab === 'الملخص' && (
            <>
              <Panel className="space-y-2 p-4">
                <h3 className="font-black">
                  فرق الفواتير عن وارد البيع · {change(r.net, r.received)}
                </h3>
                <p>
                  الفواتير ناقص مبيعات الشيفتات {change(r.net, r.shiftSales)} · مبيعات الشيفتات ناقص
                  التسليم {change(r.shiftSales, r.netShifts)} · التسليم ناقص الوارد{' '}
                  {change(r.netShifts, r.received)}
                </p>
                <p className="dawaa-caption">
                  الفرق محتاج مطابقة. التسليم يشمل التحويلات وممكن يكون تقديري. كل فرع بيتقارن لوحده
                  قبل جمع الفروع.
                </p>
                {branches.map((b) => {
                  const ds = r.days.filter((d) => d.branch === b);
                  const shifts = ds.filter((d) => d.shifts.length);
                  return (
                    <p key={b}>
                      <b>{shortBranch(b)}</b> · التسليم ناقص الوارد{' '}
                      {change(
                        shifts.length ? ds.reduce((v, d) => v + d.netShifts, 0) : null,
                        ds.reduce((v, d) => v + d.received, 0)
                      )}{' '}
                      · شيفتات مش ظاهرة {ds.reduce((v, d) => v + d.absent.length, 0)}
                    </p>
                  );
                })}
                <button
                  className="treasury-button"
                  onClick={() => {
                    setDayScope('absent');
                    setTab('الشيفتات');
                  }}
                >
                  راجع الإقفالات الناقصة
                </button>
                <p className="dawaa-caption">
                  العدد مبني على ٣ شيفتات لكل فرع في الأيام اللي فيها حركة. ممكن يشمل شيفت لسه
                  مفتوح.
                </p>
              </Panel>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                <MiniBox label="صافي فواتير البيع" value={money(r.net)} />
                <MiniBox label="التسليمات النقدية والتحويلات" value={money(r.netShifts)} />
                <MiniBox
                  label="وارد الخزنة تحت بنود البيع"
                  value={money(r.received)}
                  tone="green"
                />
                <MiniBox label="صادر بنود الموردين" value={money(r.issued)} tone="amber" />
              </div>
              <Panel className="space-y-2 p-4">
                <details>
                  <summary className="cursor-pointer font-black">
                    تفاصيل حساب التسليم والسيولة
                  </summary>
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
                          الكاش في {r.estimatedCount} شيفت محسوب من المبيعات بعد مصروفات الدرج لغياب
                          مبلغ التسليم الفعلي.
                        </p>
                      )}
                      <p>
                        الكاش الوارد {money(r.recordedCash)} · فرق الكاش{' '}
                        {change(r.handed, r.recordedCash)} · الوارد الإلكتروني{' '}
                        {money(r.recordedElectronic)} · فرق التحويلات{' '}
                        {change(r.transfers, r.recordedElectronic)}
                      </p>
                      <p className="dawaa-caption">
                        الفرق الموجب معناه إن التسليم أعلى من الوارد المسجل. السالب معناه إن الوارد
                        أعلى.
                      </p>
                    </>
                  )}
                  <p>
                    وارد البيع ناقص صادر الموردين <strong>{change(r.received, r.issued)}</strong> ·
                    وارد آخر {money(r.otherIn)} · صادر آخر {money(r.otherOut)} · صافي حركة الخزنة{' '}
                    {money(r.received + r.otherIn - r.issued - r.otherOut)}
                  </p>
                  <p className="dawaa-caption">
                    المقارنة حسب يوم التشغيل وتاريخ القيد. الوارد ممكن يغطي شيفتات من يوم تاني،
                    والفرق محتاج إيصالات. لا ننسب دفعة مورد لشيفت بعينه.
                  </p>
                  <p className="dawaa-caption">
                    وارد نقدي بوصف «فيزا» ضمن الإلكتروني للمراجعة. التصفيات المستبعدة ضمن باقي حركة
                    الخزنة. الشرطة تعني غياب بيانات المرحلة.
                  </p>
                </details>
              </Panel>
            </>
          )}
          {tab === 'الموردين' && (
            <>
              <Panel className="space-y-2 p-4">
                <h3 className="font-black">من الخزنة لحساب المورد</h3>
                <p>
                  ظهر في الحسابات {money(r.linked)} · معلق {money(r.pending)} · اختلاف أو قبل
                  المتابعة {money(r.review)}
                </p>
                <p className="dawaa-caption">
                  كل قيد محسوب مرة واحدة. الربط برقم الحركة والبند المعتمد في فرعها. توزيع الدفعات
                  على الدورات محسوب بالأقدم أولًا، ومحتاج كشف المورد لتأكيد تخصيص الفواتير.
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
                          · {g.invoices} فاتورة بقيمة {money(g.net)} · {g.entries.length} دفعات
                          مرتبطة بقيمة {money(g.paid)}
                        </summary>
                        <p className="dawaa-caption">
                          الشراء يشمل النقدي والآجل. الصرف مرتبط بتاريخ الدفع وقد يغطي مشتريات
                          سابقة.{' '}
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
                  انتهت مهلتها في الفترة {money(plan.due)} · اتسدد في الموعد {money(plan.onTime)} ·
                  بعد الموعد {money(plan.late)} · لسه مفتوح {money(plan.open)}
                </p>
                <p className="dawaa-caption">
                  تقدير حسب التوزيع بالأقدم من الدفعات المسجلة حتى {data.purchases.today}، للدورات
                  اللي انتهى آخر يوم لها في الفترة قبل اليوم. الدورات الناقصة المستبعدة{' '}
                  {plan.partial}. المعلّق لا يخصم حتى الربط. راجع أي نقص في الملفات أولًا.
                </p>
                {stale && <p role="alert">حدّث مزامنة الخزنة قبل اعتماد النسبة.</p>}
                {plan.rows.map(({ name, bill: b, early, late, open }) => (
                  <p key={b.branch + b.supplier_code + b.from}>
                    <Link className="underline" to={account(b.supplier_code)}>
                      {name} · {shortBranch(b.branch)}
                    </Link>{' '}
                    · آخر موعد {dayLabel(b.last)} · في الموعد {money(early)} · متأخر مدفوع{' '}
                    {money(late)} · باقي {money(open)}
                  </p>
                ))}
              </Panel>
            </>
          )}
          {tab === 'الشيفتات' && (
            <Panel className="space-y-2 p-4">
              <h3 className="font-black">حركة كل يوم وفرع · أكبر الفروق أولًا</h3>
              <select
                value={dayScope}
                aria-label="فلتر الأيام"
                className="dawaa-input"
                onChange={(e) => setDayScope(e.target.value)}
              >
                <option value="all">كل الأيام اللي فيها حركة</option>
                <option value="absent">شيفت غير ظاهر</option>
                <option value="repeat">نوع شيفت مكرر</option>
                <option value="none">يوم بلا وارد بيع</option>
                <option value="unposted">تسليم بلا وارد بنفس اليوم</option>
                <option value="cash">وارد الكاش أعلى من الفواتير والشيفتات</option>
              </select>
              <p className="dawaa-caption">
                الزيادة وحدها لا تثبت حرق أو عجز. راجع تاريخ الإقفال ويوم وصول التحويل.
              </p>
              {!ranked.length && <p>لا توجد أيام مطابقة.</p>}
              {ranked.map((d) => (
                <details className="dawaa-theme-border border-t py-2" key={d.date + d.branch}>
                  <summary className="cursor-pointer font-bold">
                    {dayLabel(d.date)} · {shortBranch(d.branch)} · بيع {money(d.net)} · صافي تسليم{' '}
                    {money(d.shifts.length ? d.netShifts : null)} · وارد {money(d.received)} · صرف
                    للموردين {money(d.issued)}
                    {d.absent.length > 0 && ' · غير ظاهر ' + d.absent.join(' و')}
                    {d.repeated.length > 0 && ' · مكرر ' + d.repeated.join(' و')}
                  </summary>
                  <p>
                    {d.net === null ? 'لا تظهر بيانات بيع' : d.count + ' فاتورة'} ·{' '}
                    {d.shifts.length} تسليم · مبيعات الشيفتات{' '}
                    {money(d.shifts.length ? d.shiftSales : null)}
                  </p>
                  {!!d.shifts.length && (
                    <p>
                      الفواتير ناقص الشيفتات {change(d.net, d.shiftSales)} · التسليم ناقص الوارد{' '}
                      {change(d.netShifts, d.received)} · مصروفات الدرج {money(d.cashExpenses)} ·
                      فرق الكاش {change(d.handed, d.recordedCash)} · فرق التحويلات{' '}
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
                        · فودافون {money(amounts.vodafone)} · إنستا {money(amounts.insta)} · فيزا{' '}
                        {money(amounts.visa)} · أخرى {money(amounts.other)} · إقفال{' '}
                        {cairoDayOf(s.recorded_at) ?? 'غير متاح'}{' '}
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
                  {d.ledger
                    .filter((t) => !receiptKind(t) && !d.payments.some((p) => p.tx.id === t.id))
                    .map((t) => (
                      <Entry key={t.id} t={t} inspect={inspect} />
                    ))}
                  <ul>
                    {d.payments.map((x) => (
                      <Payment key={x.tx.id} row={x} inspect={inspect} />
                    ))}
                  </ul>
                </details>
              ))}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
