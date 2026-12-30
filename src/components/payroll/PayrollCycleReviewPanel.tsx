import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import {
  approvePayrollReviewRows,
  listPayrollCycleReview,
  payrollReviewErrorText,
  payrollReviewNet,
  payrollReviewState,
  payrollReviewTotals,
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

export default function PayrollCycleReviewPanel({ monthCycle, hideWhenEmpty = false }: { monthCycle: string; hideWhenEmpty?: boolean }) {
  const [rows, setRows] = useState<PayrollReviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await listPayrollCycleReview(monthCycle));
    } catch (cause) {
      setRows([]);
      setError(payrollReviewErrorText(cause));
    } finally {
      setLoading(false);
    }
  }, [monthCycle]);
  useEffect(() => { void load(); }, [load]);

  const totals = payrollReviewTotals(rows);
  const waiting = totals.waiting;

  async function approveAll() {
    if (busy.current || !waiting.length) return;
    if (!window.confirm(`هتعتمد مرتبات ${waiting.length} موظف لدورة ${monthCycle} باسمك. راجعت الأسماء والصافي؟`)) return;
    busy.current = true;
    setFailed({});
    setProgress({ done: 0, total: waiting.length });
    try {
      const refused = await approvePayrollReviewRows(waiting, (done) => setProgress({ done, total: waiting.length }));
      setFailed(refused);
      const count = Object.keys(refused).length;
      if (count) toast.warning(`اتعتمد ${waiting.length - count}، و${count} ماتعتمدوش. السبب مكتوب جنب كل اسم.`);
      else toast.success(`تم اعتماد ${waiting.length} موظف.`);
      await load();
    } finally {
      busy.current = false;
      setProgress(null);
    }
  }

  if (hideWhenEmpty && !rows.length && !error) return null;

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
          <button type="button" className="btn-primary inline-flex items-center gap-1" disabled={loading || !!progress || !waiting.length} onClick={() => void approveAll()}>
            <CheckCircle2 size={14} /> {progress ? `بيعتمد ${progress.done} من ${progress.total}…` : `اعتماد الكل (${waiting.length})`}
          </button>
        </div>
      </div>
      {progress ? <div role="status" className="mt-2 text-xs font-bold" style={muted}>ماتقفلش الصفحة لحد ما يخلص.</div> : null}
      {error ? <div role="alert" className="mt-3 text-xs font-bold text-[var(--dawaa-status-danger-text)]">{error}</div> : null}
      {!loading && !error && !rows.length ? <div className="mt-3 text-xs font-bold" style={muted}>مفيش مرتبات متجهزة للاعتماد في الدورة دي.</div> : null}
      {rows.length ? (
        <div className="mt-3 max-h-[60vh] overflow-auto">
          <table className="w-full text-right text-xs font-bold">
            <thead style={muted}>
              <tr><th className="p-2">الاسم</th><th className="p-2">الفرع</th><th className="p-2">الصافي</th><th className="p-2">الحالة</th></tr>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
