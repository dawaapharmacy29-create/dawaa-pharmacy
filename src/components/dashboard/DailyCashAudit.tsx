import { indexReviews, type ReviewModel } from '@/lib/purchaseReview/cashReviews';
import { CashReviewPanel, ReviewProgress, type ReviewActions } from './CashReviewPanel';
import { useCashReviews } from './useCashReviews';
import { ChevronDown, RefreshCw, Wallet, ListChecks, History, Calculator } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AccountantReport, AccountantTransaction } from '@/lib/accountantReport';
import { accountantSyncStale } from '@/lib/accountantReport';
import { VAULT_BRANCH } from '@/lib/shiftLedgerComparison';
import { auditMonths, dailyCashAudit, type AuditMonth } from '@/lib/purchaseReview/dailyCashAudit';
import { loadCashAuditMonth } from '@/lib/purchaseReview/dailyCashAuditService';
import {
  asCents as c,
  describeAuditDay,
  branchBrief,
  byHeadlineAmount,
  priorityDays,
  reviewBrief,
  ledgerDestination,
  type AuditStatus,
} from '@/lib/purchaseReview/cashAuditPresentation';
import { methods } from '@/lib/purchaseReview/reconciliation';
import { shortBranch } from '../purchase-review/shared';
import { Panel } from './DashboardPrimitives';

const money = (value: number | null) =>
  value === null
    ? 'غير متاح'
    : (value / 100).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج';
const delta = (value: number | null) =>
  value === null
    ? 'غير قابل للمقارنة'
    : value === 0
      ? 'متساوي'
      : (value > 0 ? 'التسليم أعلى بـ ' : 'الوارد أعلى بـ ') + money(Math.abs(value));
const states = {
  review: { title: 'فرق يحتاج مراجعة', tone: 'danger' },
  timing: { title: 'فرق توقيت محتمل', tone: 'info' },
  missing: { title: 'بيانات ناقصة', tone: 'warning' },
  matched: { title: 'مطابق حسابيًا', tone: 'success' },
} as const;
type Row = ReviewModel['rows'][number];
type Inspector = (t: AccountantTransaction) => void;

function Amount({ label, value, note }: { label: string; value: number | null; note?: string }) {
  return (
    <div className="dawaa-card rounded-xl p-3">
      <p className="dawaa-caption">{label}</p>
      <p className="dawaa-title text-lg font-black">{money(value)}</p>
      {note && <p className="dawaa-caption text-xs">{note}</p>}
    </div>
  );
}
function Tag({ status }: { status: AuditStatus }) {
  return (
    <span className={'dawaa-badge dawaa-badge--' + states[status].tone}>
      {states[status].title}
    </span>
  );
}
function Flow({ days }: { days: Row['day'][] }) {
  const f = ledgerDestination(days);
  const val = (n: number) => (f.covered ? n : null);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Amount label="وارد المبيعات للخزنة" value={val(f.sales)} />
        <Amount label="وارد آخر" value={val(f.otherIn)} />
        <Amount label="مدفوعات الموردين" value={val(f.suppliers)} />
        <Amount label="سلف مسجلة" value={val(f.advances)} />
        <Amount label="مصروفات وصادر آخر" value={val(f.otherOut)} />
        <Amount
          label="صافي حركة الخزنة"
          value={val(f.net)}
          note="الوارد ناقص الصادر، وليس الرصيد الكلي"
        />
      </div>
      <p className="dawaa-caption text-xs">
        هذه حركات الخزنة المسجلة، وليست توزيعًا مؤكدًا لأموال الشيفتات. لا نخصم مدفوعات الموردين أو
        السلف من فرق التحصيل دون إثبات وسيلة الدفع.
      </p>
    </div>
  );
}

const dateLabel = (date: string) =>
  new Date(date + 'T12:00:00').toLocaleDateString('ar-EG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
const monthLabel = (m: string) =>
  new Date(m + '-15T12:00:00').toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });

function BranchSnapshot({ b, partial }: { b: ReturnType<typeof branchBrief>; partial: boolean }) {
  const gap = partial ? null : b.gap;
  const largest = b.flow.spending[0];
  return (
    <Panel className="p-4 sm:p-5 min-w-0">
      <div className="flex gap-2 items-center justify-between flex-wrap">
        <h2 className="dawaa-title font-bold">{shortBranch(b.branch)} · فرق التسليم والتوريد</h2>
        {b.through && <span className="dawaa-caption text-xs">حتى {dateLabel(b.through)}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 my-2">
        {gap === null ? (
          <strong className="treasury-warning-text">
            {partial
              ? 'الفترة غير مكتملة'
              : b.missingDays
                ? 'أيام بلا تسليم، الفرق غير محسوم'
                : 'التغطية غير متاحة'}
          </strong>
        ) : (
          <>
            <strong className="dawaa-title text-3xl tabular-nums font-black">
              {money(Math.abs(gap))}
            </strong>
            <span className="font-bold">
              {gap > 0 ? 'التسليم أعلى' : gap < 0 ? 'التوريد أعلى' : 'التسليم والتوريد متساويين'}
            </span>
            {(b.missingShifts > 0 || b.hasEstimate) && (
              <span className="dawaa-badge dawaa-badge--warning">
                {b.missingShifts ? 'تسليمات ناقصة' : 'تسليم تقديري'} · محتاج مراجعة
              </span>
            )}
          </>
        )}
      </div>
      {b.through && !partial && (
        <details className="border-t pt-3 mt-3 dawaa-theme-border group">
          <summary className="flex cursor-pointer list-none items-center gap-2">
            <Wallet size={17} aria-hidden className="shrink-0" />
            <span className="font-bold">الفلوس راحت فين؟</span>
            <span className="flex-1 text-end">
              {largest.amount > 0 ? (
                <>
                  أكبر بند صرف{' '}
                  <b>
                    {largest.name} · {money(largest.amount)}
                  </b>
                </>
              ) : (
                'عرض الصادر'
              )}
            </span>
            <ChevronDown size={16} aria-hidden className="shrink-0 group-open:rotate-180" />
          </summary>
          <dl className="mt-3 space-y-2">
            {b.flow.spending.map((x) => (
              <div className="flex justify-between gap-2" key={x.name}>
                <dt>{x.name}</dt>
                <dd className="font-bold tabular-nums">{money(x.amount)}</dd>
              </div>
            ))}
          </dl>
          <p className="dawaa-caption text-xs mt-3">
            صادر الخزنة بدون القيود المتقابلة. الصرف لوحده ما يفسّرش فرق التسليم من غير ربط بقيد.
          </p>
        </details>
      )}
    </Panel>
  );
}

function BranchOverview({
  items,
  partial,
}: {
  items: ReturnType<typeof branchBrief>[];
  partial: boolean;
}) {
  return (
    <Panel className="p-3 sm:p-5">
      <table className="w-full table-fixed text-start text-xs sm:text-base">
        <thead>
          <tr>
            <th className="w-[30%] pb-3 text-start dawaa-caption font-medium">بالجنيه</th>
            {items.map((b) => (
              <th className="pb-3 text-center" key={b.branch}>
                <span className="dawaa-title block text-base">{shortBranch(b.branch)}</span>
                <span className="dawaa-caption block text-xs font-normal">
                  {b.through ? 'حتى ' + dateLabel(b.through) : 'تغطية غير معروفة'}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['invoice', 'بيع الفواتير'],
              ['received', 'توريد المبيعات'],
              ['paid', 'إجمالي الصادر'],
            ] as const
          ).map(([key, label]) => (
            <tr className="border-t dawaa-theme-border" key={key}>
              <th scope="row" className="py-3 text-start font-medium">
                {label}
              </th>
              {items.map((b) => (
                <td
                  key={b.branch}
                  className="py-3 px-1 text-center font-bold tabular-nums break-words"
                >
                  {money(b[key])}
                  {key === 'invoice' && b.invoicePartial && (
                    <small className="block treasury-warning-text">فواتير ناقصة</small>
                  )}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t dawaa-theme-border bg-[var(--dawaa-theme-surface-2)]">
            <th scope="row" className="py-3 ps-1 text-start font-bold">
              فرق التسليم والتوريد
            </th>
            {items.map((b) => (
              <td key={b.branch} className="p-1 text-center tabular-nums">
                {partial || b.gap === null ? (
                  <span className="font-bold">
                    {b.missingDays ? 'أيام بلا تسليم' : 'بيانات ناقصة'}
                  </span>
                ) : (
                  <>
                    <strong className="block">
                      {b.gap === 0 ? 'متساويين' : money(Math.abs(b.gap))}
                    </strong>
                    {b.gap !== 0 && (
                      <span className="block text-xs">
                        {b.gap > 0 ? 'التسليم أعلى' : 'التوريد أعلى'}
                      </span>
                    )}
                    {(b.missingShifts > 0 || b.hasEstimate) && (
                      <span className="block text-xs treasury-warning-text">
                        {b.missingShifts ? 'تسليمات ناقصة' : 'تسليم تقديري'}
                      </span>
                    )}
                  </>
                )}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <details className="mt-3">
        <summary className="font-bold cursor-pointer">الفرق اتحسب إزاي؟</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {items.map((b) => (
            <section key={b.branch} className="min-w-0">
              <h3 className="font-black">{b.branch}</h3>
              {b.through ? (
                <>
                  <dl className="py-2 space-y-1">
                    {(
                      [
                        ['موردين', b.flow.suppliers],
                        ['سلف مسجلة', b.flow.advances],
                        ['مصروفات وصادر آخر', b.flow.otherOut],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-2">
                        <dt>{label}</dt>
                        <dd className="font-bold">{money(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  <p>
                    التسليم المسجّل {money(b.handover)}، والخزنة سجّلت {money(b.received)} من
                    المبيعات.
                  </p>
                  {b.missingDays > 0 && (
                    <p className="treasury-warning-text">
                      فيه {money(b.without)} توريدات في أيام مفيهاش تسليم ظاهر. محتاجين إقفالات
                      الأيام دي عشان نحسب الفرق.
                    </p>
                  )}
                  {b.visa && (
                    <details className="my-2">
                      <summary className="font-bold cursor-pointer">متابعة الفيزا</summary>
                      <p>
                        داخل مهلة التحويل {money(b.visa.pending)} · قديم بلا مقابل{' '}
                        {money(b.visa.overdue)} · تسوية محتملة {money(b.visa.matched)} · إقفال غير
                        مؤكد {money(b.visa.unknown)}
                      </p>
                      <p className="dawaa-caption">
                        التقدير حسب تاريخ الإقفال والتوريدات المتاحة حتى نهاية فترة التحليل. تأكيد
                        التحصيل من البنك.
                      </p>
                    </details>
                  )}
                  {!!b.missingShifts && (
                    <p className="treasury-warning-text">
                      عدد الإقفالات غير الظاهرة {b.missingShifts.toLocaleString('ar-EG')}.
                    </p>
                  )}
                </>
              ) : (
                <p>مفيش تغطية للخزنة في الفترة دي.</p>
              )}
            </section>
          ))}
        </div>
        <p className="dawaa-caption mt-3">
          إجمالي الصادر هنا شامل القيود المتقابلة. حرق الأصناف المختلط بالكاش محتاج تسجيل مستقل.
          محتاجين مرجع يثبت لو مورد أو سلفة اتدفعوا من المحفظة.
        </p>
      </details>
    </Panel>
  );
}

function DayDetails({
  r,
  actions,
  inspect,
  settlementReady,
}: {
  r: Row;
  actions: ReviewActions | null;
  inspect: Inspector;
  settlementReady: boolean;
}) {
  const d = r.day;
  const brief = reviewBrief(r);
  const [open, setOpen] = useState(false);
  const channelDiffs = d.trace.channels
    .flatMap((x, i) => {
      const gap = c(i === 4 ? x.submitted : x.gap);
      return gap ? [{ name: x.name, gap, other: i === 4 }] : [];
    })
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  return (
    <div className="border rounded-2xl dawaa-theme-border px-3 sm:px-4 my-2">
      <button
        type="button"
        aria-expanded={open}
        className="w-full text-start py-3 flex items-center gap-3"
        onClick={() => setOpen(!open)}
      >
        <span className="flex-1 min-w-0">
          <span className="flex items-center justify-between gap-x-3 gap-y-1 flex-wrap">
            <span className="flex items-center gap-2 flex-wrap">
              <strong className="dawaa-title">
                {shortBranch(d.branch)} · {dateLabel(d.date)}
              </strong>
              {r.review.resolved && <span className="dawaa-badge dawaa-badge--success">اتحلّ</span>}
              {r.status === 'missing' && <Tag status="missing" />}
              {!r.review.resolved && r.status === 'timing' && settlementReady && (
                <Tag status="timing" />
              )}
              {r.status === 'matched' && settlementReady && <Tag status="matched" />}
            </span>
            {brief.amount !== null && (
              <strong className="text-base font-black tabular-nums">{money(brief.amount)}</strong>
            )}
          </span>
          <span className="mt-1 block">
            {brief.title}
            {'driver' in brief && brief.driver && (
              <>
                {' '}
                · {brief.driver.name}
                {brief.driver.amount !== brief.amount && <> {money(brief.driver.amount)}</>}
              </>
            )}
          </span>
          {brief.action && <span className="dawaa-caption block mt-1">{brief.action}</span>}
        </span>
        <ChevronDown size={17} aria-hidden className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div className="mb-3 space-y-3 rounded-xl bg-[var(--dawaa-theme-surface-2)] p-3">
          {d.gap !== null ? (
            <p>
              الشيفتات سلّمت <strong>{money(d.handover)}</strong>، واتسجّل في الخزنة{' '}
              <strong>{money(d.incoming)}</strong> من المبيعات.
            </p>
          ) : (
            <p>
              {d.covered
                ? 'وارد المبيعات ' + money(d.incoming) + ' من غير تسليم ظاهر.'
                : 'مفيش بيانات خزنة للمقارنة.'}
            </p>
          )}
          {actions && (r.status !== 'matched' || r.review.records.length > 0) && (
            <CashReviewPanel {...actions} day={r.review} inspect={inspect} />
          )}
          {d.gap !== null && channelDiffs.length > 0 && (
            <div>
              <h4 className="font-bold mb-1">
                {r.review.items.some((i) => i.done)
                  ? 'الفروق الأصلية قبل المراجعة'
                  : 'الفرق جاي منين؟'}
              </h4>
              {channelDiffs.map((x) => (
                <div className="flex justify-between flex-wrap gap-2 py-1" key={x.name}>
                  <span>{x.name}</span>
                  <span>{x.other ? 'بلا بند مقابل · ' + money(x.gap) : delta(x.gap)}</span>
                </div>
              ))}
            </div>
          )}
          {settlementReady && r.card && r.card.pending > 0 && (
            <p>
              من فيزا اليوم {money(r.card.pending)} لسه في مهلة التحويل حسب تاريخ الإقفال. تأكيد
              الوصول من كشف البنك.
            </p>
          )}
          <details>
            <summary className="cursor-pointer font-bold">الفواتير وباقي أسباب المراجعة</summary>
            <div className="mt-3 space-y-4 border-t pt-3 dawaa-theme-border">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Amount label="مبيعات الفواتير" value={d.invoiceTotal} />
                <Amount label="مبيعات الشيفتات" value={d.shiftSales} />
                <Amount label="التسليم" value={d.handover} />
                <Amount label="وارد المبيعات" value={d.covered ? d.incoming : null} />
              </div>
              {d.drawer !== 0 && (
                <p>
                  مصروف الدرج المسجل: <strong>{money(d.drawer)}</strong>
                </p>
              )}
              <div className="space-y-2">
                <h4 className="font-black">السبب الظاهر — المطلوب مراجعته</h4>
                {r.issues.length === 0 && (
                  <p>الأرقام اليومية متطابقة حسابيًا، وليست إثباتًا بنكيًا.</p>
                )}
                {r.issues.map((x, i) => (
                  <div key={i} className="dawaa-card rounded-lg p-3">
                    <div className="flex flex-wrap justify-between gap-2 font-bold">
                      <span>{x.title}</span>
                      {x.amount !== null && <span>{money(x.amount)}</span>}
                    </div>
                    <p className="dawaa-caption">{x.detail}</p>
                    <p className="mt-1">المطلوب: {x.action}</p>
                    {x.sources?.length ? (
                      <div className="mt-2">
                        <p className="dawaa-caption text-xs">
                          أكبر قيود الوارد لهذه الوسيلة في نفس اليوم:
                        </p>
                        {x.sources.map((t) => (
                          <button
                            key={t.id}
                            className="treasury-button m-1"
                            onClick={() => inspect(t)}
                          >
                            {t.category_name ?? t.classification} · {money(c(t.amount))} ·{' '}
                            {t.source_details?.source_row != null
                              ? 'سطر ' + t.source_details.source_row
                              : 'فتح القيد'}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
                {r.issues.length > 1 && (
                  <p className="dawaa-caption text-xs">
                    الأسباب قد تتداخل؛ لا تجمع مبالغها كأنها عجز مستقل.
                  </p>
                )}
              </div>
            </div>
          </details>
          <details>
            <summary className="cursor-pointer font-bold">حركة الخزنة والقيود الأصلية</summary>
            <div className="space-y-3 mt-2">
              {settlementReady &&
                r.card &&
                (r.card.matched !== 0 ||
                  r.card.pending !== 0 ||
                  r.card.overdue !== 0 ||
                  r.card.unknown !== 0) && (
                  <div className="dawaa-card rounded-xl p-3 space-y-2">
                    <h4 className="font-black">تتبّع الفيزا من تاريخ إقفال هذا اليوم</h4>
                    <p>
                      وارد محتمل مرتبط بالإقفال: <strong>{money(r.card.matched)}</strong> · داخل
                      مهلة التسوية: {money(r.card.pending)} · قديم بلا مقابل:{' '}
                      {money(r.card.overdue)} · تاريخ غير مؤكد: {money(r.card.unknown)}
                    </p>
                    <p className="dawaa-caption text-xs">
                      توزيع تقديري بعد يومين أو أكثر، لا يثبت التحويل البنكي. القيد لا يستخدم مرتين.
                    </p>
                    {r.card.allocations.map((a, i) => (
                      <button
                        className="treasury-button m-1"
                        key={i}
                        onClick={() => inspect(a.receipt)}
                      >
                        وارد {a.receipt.date} · {money(a.amount)} · فتح القيد
                      </button>
                    ))}
                  </div>
                )}
              <Flow days={[d]} />
              <details>
                <summary className="cursor-pointer font-bold">
                  وسائل الدفع والإقفالات الأصلية
                </summary>
                <div className="overflow-x-auto mt-2">
                  <table className="w-full text-start whitespace-nowrap">
                    <thead>
                      <tr>
                        {['الوسيلة', 'التسليم', 'الوارد', 'الفرق'].map((x) => (
                          <th className="p-2 text-start" key={x}>
                            {x}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {d.trace.channels.map((x, i) => (
                        <tr className="border-t dawaa-theme-border" key={x.name}>
                          <td className="p-2">{x.name}</td>
                          <td className="p-2">{money(c(x.submitted))}</td>
                          <td className="p-2">
                            {i === 4 ? 'بلا بند مستقل' : money(d.covered ? c(x.recorded) : null)}
                          </td>
                          <td className="p-2">
                            {i === 4 ? '—' : delta(d.covered ? c(x.gap) : null)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {d.trace.rows.map((x) => (
                  <p className="dawaa-caption py-1" key={x.s.id}>
                    {x.s.shift_type} · إقفال {x.closed ?? 'غير متاح'} ·{' '}
                    {methods.map((m, i) => m + ' ' + money(c(x.parts[i]))).join(' · ')}
                  </p>
                ))}
                <p className="dawaa-caption">
                  التراكمي حتى اليوم: {delta(d.running)} (يشمل الوارد في أيام بلا إقفال).
                </p>
              </details>
              <details>
                <summary className="cursor-pointer font-bold">
                  القيود الأصلية في الخزنة ({d.ledger.length})
                </summary>
                {d.trace.pairs.map((p) => (
                  <p key={p.incoming.id}>
                    طرفان بنفس السطر والقيمة · {money(c(p.incoming.amount))} · أثرهما الصافي صفر.
                  </p>
                ))}
                {d.ledger.map((t) => (
                  <button
                    key={t.id}
                    className="treasury-button m-1 whitespace-normal"
                    onClick={() => inspect(t)}
                  >
                    {t.direction === 'in' ? 'وارد' : 'صادر'} · {t.category_name ?? t.classification}{' '}
                    · {money(c(t.amount))} ·{' '}
                    {t.source_details?.source_row != null
                      ? 'سطر ' + t.source_details.source_row
                      : 'تفاصيل'}
                  </button>
                ))}
              </details>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
export default function DailyCashAudit({
  report,
  vaults,
  salesAllowed,
  canReview = false,
  inspect,
}: {
  report: AccountantReport;
  vaults: string[];
  salesAllowed: boolean;
  canReview?: boolean;
  inspect: Inspector;
}) {
  const current = report.today.slice(0, 7);
  const start = current >= '2026-08' && current <= '2027-07' ? '2026-08' : current;
  const [from, setFrom] = useState(start),
    [to, setTo] = useState(current);
  const [request, setRequest] = useState({ from: start, to: current, rev: 0 });
  const [loaded, setLoaded] = useState<AuditMonth[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(true);
  const [dayMonth, setDayMonth] = useState(current);
  const [only, setOnly] = useState<AuditStatus | 'attention' | 'all' | 'history' | 'resolved'>(
    'attention'
  );
  const codes = vaults.filter((v) => !!VAULT_BRANCH[v]);
  const initialBranch = codes.includes('shokry') ? 'shokry' : codes[0];
  const [selected, setSelected] = useState(initialBranch);
  const activeBranch = selected === 'all' || codes.includes(selected) ? selected : initialBranch;
  const [sort, setSort] = useState('gap'),
    [page, setPage] = useState(1);
  const scope = codes.join(',');
  useEffect(() => {
    let active = true;
    setLoaded([]);
    setErrors({});
    setBusy(true);
    setStatus('');
    void (async () => {
      try {
        for (const month of auditMonths(request.from, request.to).reverse()) {
          if (!active) return;
          setStatus('جارٍ تحميل ' + month + '…');
          try {
            const next = await loadCashAuditMonth(month, report, salesAllowed, request.rev > 0);
            if (active) setLoaded((old) => [...old, next]);
          } catch (e) {
            if (active)
              setErrors((old) => ({
                ...old,
                [month]: e instanceof Error ? e.message : 'تعذّر التحميل',
              }));
          }
        }
      } catch (e) {
        if (active) setErrors({ period: e instanceof Error ? e.message : 'فترة غير صالحة' });
      } finally {
        if (active) {
          setBusy(false);
          setStatus('');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [request, report, salesAllowed]);
  const result = useMemo(() => {
    try {
      return { branches: dailyCashAudit(loaded, scope.split(',').filter(Boolean)), error: null };
    } catch (e) {
      return { branches: [], error: e instanceof Error ? e.message : 'تعذرت المطابقة' };
    }
  }, [loaded, scope]);
  const failed = Object.keys(errors).length > 0;
  const branches = result.branches.filter(
    (x) => activeBranch === 'all' || x.vaultCode === activeBranch
  );
  const settlementReady = !busy && !failed;
  const journal = useCashReviews(request, canReview);
  const sourceRows = useMemo(
    () =>
      result.branches.flatMap((b) =>
        b.days.map((d) => ({
          vault: b.vaultCode,
          row: describeAuditDay(d, settlementReady ? b : { ...b, card: null }),
        }))
      ),
    [result, settlementReady]
  );
  const ready = settlementReady && !!journal.data;
  const model = useMemo(
    () => indexReviews(sourceRows, ready ? journal.data! : []),
    [sourceRows, ready, journal.data]
  );
  const actions: ReviewActions | null = ready
    ? { model, save: journal.save, canEdit: canReview, saving: journal.saving }
    : null;
  const visible = model.rows.filter(
    (r) =>
      branches.some((b) => b.branch === r.day.branch) &&
      (dayMonth === 'all' || r.day.date.startsWith(dayMonth))
  );
  const counts = { review: 0, timing: 0, missing: 0, matched: 0 };
  for (const r of visible) if (!r.review.resolved) counts[r.status]++;
  const resolved = visible.filter((r) => r.review.resolved).length;
  const mode = !ready && (only === 'resolved' || only === 'history') ? 'attention' : only;
  const rows = visible
    .filter(
      (r) =>
        mode === 'all' ||
        (mode === 'history'
          ? r.review.records.length > 0
          : mode === 'resolved'
            ? r.review.resolved
            : !r.review.resolved &&
              (mode === 'attention' ? r.status !== 'matched' : r.status === mode))
    )
    .sort((a, b) =>
      sort === 'date' ? b.day.date.localeCompare(a.day.date) : byHeadlineAmount(a, b)
    );
  useEffect(() => setPage(1), [selected, dayMonth, only, sort, request, journal.data]);
  let invalid = false;
  try {
    auditMonths(from, to);
    invalid = to > current;
  } catch {
    invalid = true;
  }
  const [expanded, setExpanded] = useState(false);
  const highlights = priorityDays(visible);
  const openCount = visible.filter((r) => !r.review.resolved && r.status !== 'matched').length;
  const showList = (filter: 'attention' | 'history') => {
    setOnly(filter);
    setPage(1);
    setExpanded(true);
  };
  const resetView = () => {
    setOnly('attention');
    setPage(1);
    setExpanded(false);
  };
  const selectionKey = activeBranch + '-' + dayMonth + '-' + request.rev;
  const summaries = branches.map((b) => branchBrief(b, dayMonth, busy || failed ? [] : visible));
  const pendingSelection =
    busy && (dayMonth === 'all' || !loaded.some((m) => m.report.month === dayMonth));
  const partial = dayMonth === 'all' && (busy || failed);
  const stale = loaded.some((m) => m.report.last_error || accountantSyncStale(m.report.synced_at));
  if (!scope) return <p>مفيش خزنة مرتبطة بتسليمات الشيفتات.</p>;
  return (
    <div className="space-y-4 text-sm" dir="rtl">
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="الشهر المعروض"
          className="dawaa-input !w-auto max-w-full"
          value={dayMonth}
          onChange={(e) => {
            setDayMonth(e.target.value);
            resetView();
          }}
        >
          {auditMonths(request.from, request.to)
            .reverse()
            .map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          <option value="all">كل الفترة</option>
        </select>
        <div role="group" aria-label="الفرع" className="dawaa-tabs max-w-full flex-wrap">
          {[
            initialBranch,
            ...codes.filter((v) => v !== initialBranch),
            ...(codes.length > 1 ? ['all'] : []),
          ].map((v) => (
            <button
              type="button"
              key={v}
              aria-pressed={activeBranch === v}
              className={'dawaa-tab ' + (activeBranch === v ? 'is-active' : '')}
              onClick={() => {
                setSelected(v);
                resetView();
              }}
            >
              {v === 'all' ? 'الكل' : shortBranch(VAULT_BRANCH[v])}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="تحديث"
          title="تحديث"
          className="treasury-button"
          disabled={busy || journal.saving}
          onClick={() => setRequest((r) => ({ ...r, rev: r.rev + 1 }))}
        >
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
        </button>
      </div>
      {stale && (
        <p role="alert" className="treasury-warning-text">
          المزامنة محتاجة مراجعة. الأرقام حسب آخر بيانات متاحة.
        </p>
      )}
      {Object.entries(errors).map(([m, e]) => (
        <p role="alert" key={m} className="treasury-warning-text">
          تعذّر حساب {m} · {e}
        </p>
      ))}
      {result.error && <p role="alert">{result.error}</p>}
      {!result.error &&
        (pendingSelection ? (
          <Panel className="p-5">
            <p role="status">{status || 'بنراجع التسليم والتوريد…'}</p>
          </Panel>
        ) : !visible.length ? (
          <p>مفيش بيانات محمّلة للفترة دي.</p>
        ) : (
          <>
            {busy && (
              <p role="status" className="dawaa-caption">
                بنراجع تسويات الفيزا بين الشهور…
              </p>
            )}
            {partial && <p role="alert">ملخص الفترة جزئي. فيه شهور ما اتحمّلتش.</p>}
            {!expanded && (
              <div
                key={selectionKey}
                className={summaries.length > 1 ? 'grid gap-3 md:grid-cols-2' : ''}
              >
                {summaries.map((b) => (
                  <BranchSnapshot key={b.vaultCode} b={b} partial={partial} />
                ))}
              </div>
            )}
            <Panel className="p-4 sm:p-5">
              {journal.error && (
                <p role="alert" className="treasury-warning-text mb-2">
                  {journal.error}
                </p>
              )}
              {journal.notice && (
                <p role="status" className="font-bold mb-3">
                  {journal.notice}
                </p>
              )}
              {!ready && !journal.error && !busy && (
                <p className="dawaa-caption">
                  {failed
                    ? 'المراجعات متوقفة لحين اكتمال تحميل الفترة. الفروق الظاهرة قبل خصم أي ربط.'
                    : 'جارٍ تحميل سجل المراجعات…'}
                </p>
              )}
              <div className="mb-3 flex items-center justify-between flex-wrap gap-2">
                <h2 className="dawaa-title font-bold text-lg">
                  {expanded
                    ? mode === 'history'
                      ? 'سجل المراجعات'
                      : 'مراجعة الأيام'
                    : 'أبدأ بمراجعة إيه؟'}
                </h2>
                {expanded ? (
                  <button type="button" className="treasury-button" onClick={resetView}>
                    رجوع للملخص
                  </button>
                ) : ready && openCount > 0 ? (
                  <span className="dawaa-caption text-xs">
                    {openCount.toLocaleString('ar-EG')} {activeBranch === 'all' ? 'حالة' : 'يوم'}{' '}
                    للمتابعة
                  </span>
                ) : null}
              </div>
              {expanded && ready && (
                <details className="mb-3">
                  <summary className="cursor-pointer font-bold">اتفسّر كام وفاضل كام؟</summary>
                  <div className="pt-3">
                    <ReviewProgress days={visible.map((r) => r.review)} />
                  </div>
                </details>
              )}
              {!ready && !journal.error && !failed ? null : !expanded ? (
                <>
                  {!highlights.length && (
                    <p>
                      {visible.some((r) => r.day.covered)
                        ? 'مفيش فروق مفتوحة في الأيام المغطاة.'
                        : 'مفيش أيام متاحة للمقارنة.'}
                    </p>
                  )}
                  {highlights.map((row) => (
                    <DayDetails
                      key={selectionKey + row.day.branch + row.day.date}
                      r={row}
                      inspect={inspect}
                      settlementReady={settlementReady}
                      actions={actions}
                    />
                  ))}
                  <div className="flex flex-wrap items-center gap-2 mt-3">
                    <button
                      className="treasury-button"
                      type="button"
                      onClick={() => showList('attention')}
                    >
                      <ListChecks size={16} aria-hidden />
                      كل الفروق المفتوحة
                    </button>
                    {ready && (
                      <button
                        className="treasury-button"
                        type="button"
                        onClick={() => showList('history')}
                      >
                        <History size={16} aria-hidden />
                        سجل المراجعات
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                    <select
                      className="dawaa-input"
                      aria-label="حالة اليوم"
                      value={mode}
                      onChange={(e) => setOnly(e.target.value as typeof only)}
                    >
                      <option value="attention">كل ما يحتاج متابعة</option>
                      <option value="all">كل الأيام</option>
                      {ready && <option value="history">سجل المراجعات</option>}
                      {ready && <option value="resolved">اتحلّ ({resolved})</option>}
                      {Object.entries(states).map(([k, x]) => (
                        <option key={k} value={k}>
                          {x.title} ({counts[k as AuditStatus]})
                        </option>
                      ))}
                    </select>
                    <select
                      className="dawaa-input"
                      aria-label="ترتيب الأيام"
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option value="gap">أكبر مبلغ أولًا</option>
                      <option value="date">الأحدث أولًا</option>
                    </select>
                  </div>
                  {rows.length === 0 && (
                    <p>
                      {mode === 'history'
                        ? 'لسه مفيش مراجعات مسجّلة للفترة دي.'
                        : 'لا توجد أيام في هذه الحالة ضمن البيانات المحمّلة.'}
                    </p>
                  )}
                  {rows.slice((page - 1) * 15, page * 15).map((r) => (
                    <DayDetails
                      key={selectionKey + r.day.branch + r.day.date}
                      r={r}
                      inspect={inspect}
                      settlementReady={settlementReady}
                      actions={actions}
                    />
                  ))}
                  {rows.length > 15 && (
                    <div className="flex items-center gap-2">
                      <button
                        className="treasury-button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => p - 1)}
                      >
                        السابق
                      </button>
                      <span>
                        {page} / {Math.ceil(rows.length / 15)}
                      </span>
                      <button
                        className="treasury-button"
                        disabled={page * 15 >= rows.length}
                        onClick={() => setPage((p) => p + 1)}
                      >
                        التالي
                      </button>
                    </div>
                  )}
                </>
              )}
            </Panel>
            {!expanded && (
              <details className="text-sm" key={'accounting' + selectionKey}>
                <summary className="font-bold cursor-pointer">
                  <Calculator aria-hidden size={16} className="inline mx-1" />
                  التفاصيل المحاسبية
                </summary>
                <div className="space-y-3 mt-3">
                  {ready && (
                    <Panel className="p-4">
                      <h3 className="dawaa-title mb-2">اتفسّر كام وفاضل كام؟</h3>
                      <ReviewProgress days={visible.map((r) => r.review)} />
                    </Panel>
                  )}
                  <BranchOverview items={summaries} partial={partial} />
                </div>
              </details>
            )}
          </>
        ))}
      <details key={'period' + selectionKey} className="text-sm">
        <summary className="cursor-pointer font-bold dawaa-caption">
          الشهور السابقة وإعدادات الفترة
        </summary>
        <div className="mt-2 space-y-3">
          <details>
            <summary className="cursor-pointer font-bold">
              تغيير فترة التحليل ({request.from} — {request.to})
            </summary>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <label>
                من شهر{' '}
                <input
                  className="dawaa-input"
                  type="month"
                  max={to}
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label>
                إلى شهر{' '}
                <input
                  className="dawaa-input"
                  type="month"
                  min={from}
                  max={current}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
              <button
                className="treasury-button"
                disabled={invalid || busy || journal.saving}
                onClick={() => {
                  setDayMonth(to);
                  resetView();
                  setRequest({ from, to, rev: request.rev + 1 });
                }}
              >
                احسب الفترة
              </button>
              {invalid && <p role="alert">اختار لحد ١٢ شهر وحتى الشهر الحالي.</p>}
            </div>
          </details>
          <Panel className="p-4">
            <details>
              <summary className="cursor-pointer dawaa-title font-bold text-lg">
                التفاصيل الشهرية لكل الفترات
              </summary>
              {branches.map((b) => (
                <div className="mt-4" key={b.vaultCode}>
                  <h4 className="font-black">{shortBranch(b.branch)}</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full whitespace-nowrap text-start">
                      <thead>
                        <tr>
                          {[
                            'شهر',
                            'فواتير البيع',
                            'مبيعات الشيفتات',
                            'التسليم',
                            'وارد البيع',
                            'فرق الشهر',
                            'إقفالات ناقصة',
                            'صادر الموردين',
                          ].map((x) => (
                            <th className="p-2 text-start" key={x}>
                              {x}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {b.monthly.map((m) => (
                          <tr className="border-t dawaa-theme-border" key={m.month}>
                            <td className="p-2">
                              <button
                                className="underline"
                                onClick={() => {
                                  setSelected(b.vaultCode);
                                  setDayMonth(m.month);
                                  setOnly('attention');
                                  setExpanded(true);
                                }}
                              >
                                {m.month}
                              </button>
                              <small className="block">
                                {m.paired}/{m.days} يوم مقارن
                              </small>
                            </td>
                            <td className="p-2">
                              {money(m.invoice)}
                              <small className="block">
                                {m.invoiceDays}/{m.days} يوم ظاهر
                              </small>
                            </td>
                            <td className="p-2">{money(m.sales)}</td>
                            <td className="p-2">{money(m.handover)}</td>
                            <td className="p-2">{money(m.incoming)}</td>
                            <td className="p-2">
                              {m.paired < m.days ? 'أيام بلا تسليم' : delta(m.gap)}
                            </td>
                            <td className="p-2">{m.missing}</td>
                            <td className="p-2">{money(m.days ? m.issued : null)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </details>
          </Panel>
        </div>
      </details>
    </div>
  );
}
