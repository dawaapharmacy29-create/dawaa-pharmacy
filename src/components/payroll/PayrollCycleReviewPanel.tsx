import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, LockKeyhole, RefreshCw, Save } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { cairoToday } from '@/lib/attendance/period';
import {
  approvePayrollReviewRows,
  closePayrollCycle,
  decidePayrollReviewRow,
  listPayrollCycleReview,
  payrollReviewErrorText,
  payrollReviewNet,
  payrollReviewState,
  payrollReviewTotals,
  stagePayrollCycle,
  type PayrollReviewRow,
  type PayrollReviewState,
} from '@/lib/payroll/payrollCycleReviewService';

const STATE_LABELS: Record<PayrollReviewState, string> = {
  finalized: 'مقفول نهائي',
  approved: 'معتمد',
  rejected: 'مرفوض',
  own: 'إنت اللي جهّزته',
  blocked: 'عليه مانع',
  waiting: 'مستني الاعتماد',
};
const pounds = (value: number) => `${value.toLocaleString('en-US')} ج`;
const muted = { color: 'var(--dawaa-theme-muted)' };
const border = { borderColor: 'var(--dawaa-theme-border)' };

export default function PayrollCycleReviewPanel({ monthCycle, hideWhenEmpty = false, loadStaff, onClosed }: {
  monthCycle: string;
  hideWhenEmpty?: boolean;
  /** Everyone on the cycle's payroll; without it the panel only reviews what is already saved. */
  loadStaff?: () => Promise<Array<{ staff_id: string; name: string }>>;
  onClosed?: () => void;
}) {
  const { user } = useAuth();
  // The general manager may do every step, his own saved versions included; everyone else keeps the two-person rule.
  const manager = user?.role === 'general_manager';
  const [rows, setRows] = useState<PayrollReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [stageErrors, setStageErrors] = useState<string[]>([]);
  const busy = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const saved = await listPayrollCycleReview(monthCycle);
      setRows(manager ? saved.map((row) => ({ ...row, saved_by_me: false })) : saved);
    } catch (cause) {
      setRows([]);
      setError(payrollReviewErrorText(cause));
    } finally {
      setLoading(false);
    }
  }, [monthCycle, manager]);
  useEffect(() => { void load(); }, [load]);

  const totals = payrollReviewTotals(rows);
  const waiting = totals.waiting;
  const allClosed = rows.length > 0 && rows.every((row) => row.finalized);
  const mayStage = manager && !!loadStaff && !allClosed && cairoToday() > `${monthCycle}-25`;

  /** Runs one step over many salaries with a counter, then reads the list again. */
  async function run(label: string, total: number, step: (tick: (done: number) => void) => Promise<Record<string, string>>) {
    if (busy.current) return null;
    busy.current = true;
    setFailed({});
    setStageErrors([]);
    setProgress({ label, done: 0, total });
    try {
      const refused = await step((done) => setProgress({ label, done, total }));
      await load();
      return refused;
    } catch (cause) {
      toast.error(payrollReviewErrorText(cause));
      return null;
    } finally {
      busy.current = false;
      setProgress(null);
    }
  }

  async function stageAll() {
    if (!loadStaff || busy.current) return;
    let staff: Array<{ staff_id: string; name: string }>;
    try {
      staff = await loadStaff();
    } catch {
      toast.error('تعذر تحميل أسماء موظفين الدورة.');
      return;
    }
    // Someone saved earlier may be off the page's sheet now (left, no punches): keep them in the cycle.
    const listed = new Set(staff.map((person) => person.staff_id));
    staff = [...staff, ...rows.filter((row) => !listed.has(row.staff_id)).map((row) => ({ staff_id: row.staff_id, name: row.staff_name }))];
    const closed = new Set(rows.filter((row) => row.finalized).map((row) => row.staff_id));
    const open = staff.filter((person) => !closed.has(person.staff_id));
    if (!open.length) return;
    if (!window.confirm(`تجهيز مرتبات ${open.length} موظف لدورة ${monthCycle} للاعتماد؟ اللي ماتغيرش هيفضل زي ما هو باعتماده.`)) return;
    const refused = await run('بيجهّز', open.length, (tick) => stagePayrollCycle(open, monthCycle, tick));
    if (!refused) return;
    const problems = open.filter((person) => refused[person.staff_id]).map((person) => `${person.name}: ${refused[person.staff_id]}`);
    setStageErrors(problems);
    if (problems.length) toast.warning(`${problems.length} ماتجهزوش. الأسباب مكتوبة تحت.`);
    else toast.success(`اتجهز ${open.length} مرتب للاعتماد.`);
  }

  async function closeAll() {
    const target = totals.closable;
    if (!target.length) return;
    if (!window.confirm(`قفل مرتبات ${target.length} موظف لدورة ${monthCycle} نهائيًا؟\nالمدفوع ${pounds(totals.payable)}. بعد القفل مفيش تعديل على الدورة دي.`)) return;
    const refused = await run('بيقفل', target.length, (tick) => closePayrollCycle(target, tick));
    if (!refused) return;
    setFailed(refused);
    const count = Object.keys(refused).length;
    if (count) toast.warning(`اتقفل ${target.length - count}، و${count} لأ. السبب مكتوب جنب كل اسم.`);
    else toast.success(`اتقفلت دورة ${monthCycle}.`);
    onClosed?.();
  }

  async function decideOne(row: PayrollReviewRow, decision: 'approved' | 'rejected') {
    let note = '';
    if (decision === 'rejected') {
      note = window.prompt(`سبب رفض مرتب ${row.staff_name}؟`)?.trim() || '';
      if (!note) return;
    } else if (!window.confirm(`اعتماد مرتب ${row.staff_name}؟`)) return;
    const refused = await run('بيسجّل', 1, async () => {
      try {
        await decidePayrollReviewRow(row, decision, note);
        return {} as Record<string, string>;
      } catch (cause) {
        return { [row.snapshot_id]: payrollReviewErrorText(cause) };
      }
    });
    if (refused) setFailed(refused);
  }

  async function approveAll() {
    if (busy.current || !waiting.length) return;
    if (!window.confirm(`هتعتمد مرتبات ${waiting.length} موظف لدورة ${monthCycle} باسمك. راجعت الأسماء والصافي؟`)) return;
    const refused = await run('بيعتمد', waiting.length, (tick) => approvePayrollReviewRows(waiting, tick));
    if (!refused) return;
    setFailed(refused);
    const count = Object.keys(refused).length;
    if (count) toast.warning(`اتعتمد ${waiting.length - count}، و${count} ماتعتمدوش. السبب مكتوب جنب كل اسم.`);
    else toast.success(`تم اعتماد ${waiting.length} موظف.`);
  }

  if (hideWhenEmpty && !rows.length && !error && (loading || !mayStage)) return null;

  return (
    <div className="mt-4 rounded-2xl border p-4" style={border}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-black text-[var(--dawaa-theme-heading)]">اعتماد مرتبات دورة <bdi dir="ltr">{monthCycle}</bdi></div>
          <div className="mt-1 text-xs font-bold" style={muted}>
            {totals.people} موظف · المدفوع {pounds(totals.payable)} لـ {totals.paidPeople} · معتمد {totals.approved} من {totals.people}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary inline-flex items-center gap-1" disabled={loading || !!progress} onClick={() => void load()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> تحديث
          </button>
          {mayStage ? (
            <button type="button" className="btn-secondary inline-flex items-center gap-1" disabled={loading || !!progress} onClick={() => void stageAll()}>
              <Save size={14} /> {rows.length ? 'تجهيز اللي اتغير' : 'تجهيز المرتبات للاعتماد'}
            </button>
          ) : null}
          {waiting.length ? (
            <button type="button" className="btn-primary inline-flex items-center gap-1" disabled={loading || !!progress} onClick={() => void approveAll()}>
              <CheckCircle2 size={14} /> اعتماد الكل ({waiting.length})
            </button>
          ) : null}
          {manager && rows.length && !allClosed ? (
            <button type="button" className="btn-primary inline-flex items-center gap-1" disabled={loading || !!progress || !totals.closable.length}
              title={totals.closable.length ? '' : 'لازم كل المرتبات تتعتمد الأول'} onClick={() => void closeAll()}>
              <LockKeyhole size={14} /> قفل الشهر
            </button>
          ) : null}
        </div>
      </div>
      {progress ? <div role="status" className="mt-2 text-xs font-bold" style={muted}>{progress.label} {progress.done} من {progress.total}… ماتقفلش الصفحة لحد ما يخلص.</div> : null}
      {allClosed ? <div className="mt-2 text-xs font-bold text-[var(--dawaa-status-success-text)]">الدورة دي مقفولة نهائي.</div> : null}
      {stageErrors.length ? <ul role="alert" className="mt-2 text-xs font-bold text-[var(--dawaa-status-danger-text)]">{stageErrors.map((line) => <li key={line}>{line}</li>)}</ul> : null}
      {error ? <div role="alert" className="mt-3 text-xs font-bold text-[var(--dawaa-status-danger-text)]">{error}</div> : null}
      {!loading && !error && !rows.length ? <div className="mt-3 text-xs font-bold" style={muted}>مفيش مرتبات متجهزة للاعتماد في الدورة دي.</div> : null}
      {rows.length ? (
        <div className="mt-3 max-h-[60vh] overflow-auto">
          <table className="w-full text-right text-xs font-bold">
            <thead style={muted}>
              <tr><th className="p-2">الاسم</th><th className="p-2">الفرع</th><th className="p-2">الصافي</th><th className="p-2">الحالة</th><th className="p-2" /></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.snapshot_id} className="border-t" style={border}>
                  <td className="p-2 text-[var(--dawaa-theme-heading)]">{row.staff_name}</td>
                  <td className="p-2" style={muted}>{row.branch || '—'}</td>
                  <td className="p-2 text-[var(--dawaa-theme-heading)]"><bdi>{pounds(payrollReviewNet(row))}</bdi></td>
                  <td className="p-2">
                    {STATE_LABELS[payrollReviewState(row)]}
                    {row.decision && row.reviewer_name ? <span style={muted}> · {row.reviewer_name}</span> : null}
                    {failed[row.snapshot_id] ? <div className="text-[var(--dawaa-status-danger-text)]">{failed[row.snapshot_id]}</div> : null}
                  </td>
                  <td className="p-2">
                    {payrollReviewState(row) === 'waiting' ? (
                      <button type="button" className="underline" style={muted} disabled={!!progress} aria-label={`رفض مرتب ${row.staff_name}`} onClick={() => void decideOne(row, 'rejected')}>رفض</button>
                    ) : payrollReviewState(row) === 'rejected' && row.ready && !row.saved_by_me ? (
                      <button type="button" className="underline" style={muted} disabled={!!progress} aria-label={`اعتماد مرتب ${row.staff_name}`} onClick={() => void decideOne(row, 'approved')}>اعتماد</button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
