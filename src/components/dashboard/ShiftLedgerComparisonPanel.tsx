import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ExternalLink, GitCompareArrows, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Panel,
  SectionTitle,
  EmptyState,
  MiniBox,
} from '@/components/dashboard/DashboardPrimitives';
import ReconciliationMode from './ReconciliationMode';
import { shiftIssue } from '@/lib/purchaseReview/reviewQueue';
import { SHIFT_TYPES } from '@/lib/shiftHandoverCoverage';
import type { AccountantTransaction, AccountantVault } from '@/lib/accountantReport';
import {
  VAULT_BRANCH,
  MISMATCH_TOLERANCE,
  type ComparisonDay,
  compareShiftsWithLedger,
  comparisonTotals,
  handedCash,
  handedElectronic,
  loadMonthHandovers,
  type HandoverShift,
} from '@/lib/shiftLedgerComparison';

const money = (value: number) =>
  Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج.م';
const dayLabel = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString('ar-EG', {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
  });
const diffClass = (value: number) =>
  Math.abs(value) <= MISMATCH_TOLERANCE
    ? 'dawaa-caption'
    : value > 0
      ? 'treasury-warning-text'
      : 'treasury-negative';

function Diff({ value }: { value: number }) {
  return (
    <span className={`font-black whitespace-nowrap ${diffClass(value)}`}>
      {Math.abs(value) <= MISMATCH_TOLERANCE ? '✓' : (value > 0 ? '+' : '') + money(value)}
    </span>
  );
}

function ShiftEvidence({ d }: { d: ComparisonDay }) {
  return (
    <>
      {d.shifts.length ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {d.shifts.map((s) => (
            <div key={s.id} className="treasury-shift">
              <b>
                {s.branch.replace('فرع ', '')} · {s.shift_type}
                {s.source_date &&
                  s.source_date !== s.shift_date &&
                  ` · مسجل ${dayLabel(s.source_date)}`}
              </b>
              <span className="dawaa-caption text-xs">
                {s.submitted_by || 'بدون اسم'}
              </span>
              <span className="text-xs">
                كاش {money(handedCash(s))} · تحويلات {money(handedElectronic(s))}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="dawaa-caption text-xs">مفيش شيفتات اتقفلت اليوم ده.</p>
      )}
    </>
  );
}

function Difference({ name, expected, received, gap }: {
  name: string; expected: number; received: number; gap: number;
}) {
  if (Math.abs(gap) <= MISMATCH_TOLERANCE) return null;
  return (
    <span className="mt-1 block text-sm">
      <b>{name} · {gap > 0 ? 'التسليم أعلى' : 'الخزنة أعلى'} بـ {money(Math.abs(gap))}</b>
      <span className="dawaa-caption block text-xs">تسليم {money(expected)} · وارد {money(received)}</span>
    </span>
  );
}

/** «مقارنة تسليم الشيفتات»: shift handovers next to the Dawaa Bills vault, per day, for شكري والشامي. */
export default function ShiftLedgerComparisonPanel({
  month,
  today,
  vaults,
  transactions,
  vaultName,
  coverage,
}: {
  month: string;
  today: string;
  /** The vault codes chosen in the page filter. */
  vaults: string[];
  transactions: AccountantTransaction[];
  vaultName: (code: string) => string;
  coverage: AccountantVault[];
}) {
  const [shifts, setShifts] = useState<HandoverShift[] | null>(null);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const [onlyMismatch, setOnlyMismatch] = useState(false);
  const [day, setDay] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const request = useRef(0);
  const load = useCallback(async () => {
    const id = ++request.current;
    setShifts(null);
    setError('');
    try {
      const next = await loadMonthHandovers(month);
      if (id === request.current) setShifts(next);
    } catch (e) {
      if (id === request.current)
        setError(e instanceof Error ? e.message : 'تعذّر تحميل تسليم الشيفتات');
    }
  }, [month]);
  useEffect(() => {
    setDay('');
    void load();
    const requests = request;
    return () => {
      ++requests.current;
    };
  }, [load]);

  // A string key keeps the memo stable: the page passes a new vaults array on every render.
  const comparedKey = vaults.filter((v) => VAULT_BRANCH[v]).join(',');
  const compared = useMemo(() => (comparedKey ? comparedKey.split(',') : []), [comparedKey]);
  const days = useMemo(
    () => compareShiftsWithLedger(transactions, shifts ?? [], compared, month, today),
    [transactions, shifts, compared, month, today]
  );
  // Compare separately before aggregation. Opposite branch differences can cancel.
  const cases = compared.flatMap(code => {
    const vault = coverage.find(v => v.code === code);
    const scoped = compared.length === 1 ? days :
      compareShiftsWithLedger(transactions, shifts ?? [], [code], month, today);
    return scoped.filter(d => !day || d.date === day).map(d => ({
      code, d, ...shiftIssue(d, vault, SHIFT_TYPES, today),
    }));
  });
  const issues = cases.filter(x => x.needsReview);
  const waiting = cases.filter(x => x.d.date === today && !x.covered && !x.needsReview);
  const totals = comparisonTotals(days);
  const last = days[days.length - 1];
  const visible = days
    .filter((d) => (!day || d.date === day) && (!onlyMismatch || d.mismatch))
    .reverse();

  if (!compared.length)
    return (
      <EmptyState label="خزنة باقي الفروع مالهاش تسليم شيفتات في السيستم؛ اختار الشامي أو شكري أو كل الخزن." />
    );
  if (error) return <EmptyState label={error} error onRetry={() => void load()} />;
  if (!shifts)
    return (
      <div className="flex justify-center py-8" role="status">
        <Loader2 className="animate-spin" />
        <span className="sr-only">جارٍ تحميل تسليم الشيفتات</span>
      </div>
    );

  return (
    <div className="space-y-4">
      <Panel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle
            title={`تسليم الشيفتات قدام الخزنة · ${compared.map(vaultName).join(' + ')}`}
            icon={<GitCompareArrows size={18} />}
          />
          <Link to="/shift-handovers" className="treasury-button">
            <ExternalLink size={16} />
            فتح تسليم الشيفتات
          </Link>
        </div>
        <ReconciliationMode all={all} change={setAll} count={issues.length}/>
        {all && (
          <p className="dawaa-caption text-xs">
            الجدول التفصيلي يجمع الخزن المختارة قبل أي ربط يدوي. الموجب يعني إن التسليم أعلى.
            يشمل الإلكتروني «أخرى» والوارد النقدي بوصف فيزا. القيم خارج تغطية الخزنة غير مؤكدة.
          </p>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-bold">
            يوم معيّن
            <input
              type="date"
              className="dawaa-input mt-1 block"
              min={`${month}-01`}
              max={last?.date}
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          {day ? (
            <button className="treasury-button" onClick={() => setDay('')}>
              كل أيام الشهر
            </button>
          ) : null}
          {all && (
          <label className="flex items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              checked={onlyMismatch}
              onChange={(e) => setOnlyMismatch(e.target.checked)}
            />
            أيام الفرق بس ({totals.mismatchDays})
          </label>
          )}
        </div>
      </Panel>

      {!all ? <Panel className="space-y-3 p-4 text-sm">
        <p className="dawaa-caption text-xs">
          بنقارن كل فرع لوحده قبل أي ربط يدوي. بنعرض فرق الكاش أو التحويلات الأكبر من جنيه، وأي نقص في الإقفالات.
          {vaults.includes('other') ? ' خزنة باقي الفروع خارج المقارنة.' : ''}
        </p>
        {!!waiting.length && <p role="status" className="treasury-warning-text">
          في انتظار تحديث الخزنة لليوم · {waiting.map(x => vaultName(x.code)).join('، ')}
        </p>}
        {!issues.length && <p>لا توجد حالات للمراجعة في الأيام المكتملة لهذا الاختيار.</p>}
        {compared.map(code => {
          const list = issues.filter(x => x.code === code).reverse();
          return list.length > 0 && (
            <details key={code} className="treasury-fold">
              <summary className="flex items-center justify-between font-bold">
                {vaultName(code)} · {list.length.toLocaleString('ar-EG')} يوم
                <ChevronDown size={15}/>
              </summary>
              {list.map(({ d, comparable, reasons, covered }) => (
                <details key={d.date} className="treasury-fold">
                  <summary className="flex items-start justify-between gap-3">
                    <span className="flex-1">
                      <b>{dayLabel(d.date)}</b>
                      {reasons.map(message => <span key={message} className="treasury-warning-text block">{message}</span>)}
                      {comparable && <>
                        <Difference name="الكاش" expected={d.shiftCash} received={d.ledgerCash} gap={d.cashDiff}/>
                        <Difference name="التحويلات" expected={d.shiftElectronic} received={d.ledgerElectronic} gap={d.electronicDiff}/>
                      </>}
                    </span>
                    <ChevronDown size={15}/>
                  </summary>
                  <div className="treasury-expanded space-y-2">
                    {reasons.length > 0 && <p>راجع الإقفالات وإيصالات التسليم قبل حساب أي عجز.</p>}
                    {comparable && Math.abs(d.cashDiff) > MISMATCH_TOLERANCE &&
                      <p>راجع إيصال الإيداع وتاريخه ومصروف الدرج. التوريد ممكن يجمع أكثر من يوم.</p>}
                    {comparable && Math.abs(d.electronicDiff) > MISMATCH_TOLERANCE &&
                      <p>راجع التحويلات وتاريخ إقفال الفيزا مع كشف البنك. افتح المطابقة اليومية للتفصيل حسب وسيلة الدفع.</p>}
                    {!comparable && covered && <p>وارد الكاش {money(d.ledgerCash)} · وارد التحويلات {money(d.ledgerElectronic)}</p>}
                    <ShiftEvidence d={d}/>
                  </div>
                </details>
              ))}
            </details>
          );
        })}
      </Panel> : <>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <MiniBox label="كاش الشيفتات" value={money(totals.shiftCash)} tone="green" />
        <MiniBox label="مبيعات الخزنة" value={money(totals.ledgerCash)} />
        <MiniBox
          label="فرق الكاش المتراكم"
          value={money(last?.cashRunning ?? 0)}
          tone={Math.abs(last?.cashRunning ?? 0) > MISMATCH_TOLERANCE ? 'amber' : 'green'}
        />
        <MiniBox
          label="فرق التحويلات المتراكم"
          value={money(last?.electronicRunning ?? 0)}
          tone={Math.abs(last?.electronicRunning ?? 0) > MISMATCH_TOLERANCE ? 'amber' : 'green'}
        />
      </div>

      <Panel className="p-4">
        <div className="overflow-x-auto">
          <table className="treasury-table treasury-compare">
            <thead>
              <tr>
                <th rowSpan={2}>اليوم</th>
                <th colSpan={4}>الكاش</th>
                <th colSpan={4}>فودافون كاش · إنستا · فيزا · أخرى</th>
              </tr>
              <tr>
                <th>الشيفتات</th>
                <th>الخزنة</th>
                <th>فرق اليوم</th>
                <th>متراكم</th>
                <th>الشيفتات</th>
                <th>الخزنة</th>
                <th>فرق اليوم</th>
                <th>متراكم</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((d) => (
                <Fragment key={d.date}>
                  <tr className={d.mismatch ? 'is-mismatch' : ''}>
                    <td className="whitespace-nowrap">
                      <button
                        type="button"
                        className="flex items-center gap-1 font-bold"
                        aria-expanded={open === d.date}
                        onClick={() => setOpen(open === d.date ? null : d.date)}
                      >
                        {open === d.date ? <ChevronDown size={14} /> : <ChevronLeft size={14} />}
                        {dayLabel(d.date)}
                      </button>
                      <small className="dawaa-caption">
                        {d.shifts.length ? `${d.shifts.length} شيفت` : 'مفيش تسليم'}
                      </small>
                    </td>
                    <td>{money(d.shiftCash)}</td>
                    <td>{money(d.ledgerCash)}</td>
                    <td>
                      <Diff value={d.cashDiff} />
                    </td>
                    <td>
                      <Diff value={d.cashRunning} />
                    </td>
                    <td>{money(d.shiftElectronic)}</td>
                    <td>{money(d.ledgerElectronic)}</td>
                    <td>
                      <Diff value={d.electronicDiff} />
                    </td>
                    <td>
                      <Diff value={d.electronicRunning} />
                    </td>
                  </tr>
                  {open === d.date ? (
                    <tr>
                      <td colSpan={9}>
                        <ShiftEvidence d={d}/>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {!visible.length && (
          <EmptyState label={onlyMismatch ? 'مفيش أيام فيها فرق' : 'مفيش أيام في الفترة دي'} />
        )}
      </Panel>
      </>}
    </div>
  );
}
