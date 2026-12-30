import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { cairoToday } from '@/lib/attendance/period';
import {
  decideCompensationChange,
  fetchCompensationProfile,
  listCompensationChanges,
  saveCompensationProfile,
  type CompensationChange,
  type CompensationProfileInput,
} from '@/lib/payroll/payrollCompensationService';
import { listFinalizedPayrollSnapshots, type FinalizedPayrollSnapshotHistoryRow } from '@/lib/payroll/payrollFinalizedSnapshotService';
import PayrollManualEntriesPanel from '@/components/payroll/PayrollManualEntriesPanel';

const CARD = 'rounded-2xl border border-gray-100 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900';
const MUTED = 'text-gray-500 dark:text-slate-400';
const INPUT = 'mt-1 w-full rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-xs text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';
const BTN = 'rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50';
const PRIMARY = `${BTN} bg-violet-600 text-white`;
const PLAIN = `${BTN} border border-gray-200 text-gray-700 dark:border-slate-700 dark:text-slate-200`;

type Mode = CompensationProfileInput['salaryCalculationMode'];
const MODES: Array<[Mode, string]> = [
  ['attendance_hours_v1', 'الساعات الفعلية المعتمدة'],
  ['monthly_hour_unit', 'سعر الساعة × ساعات الدوام اليومية'],
  ['legacy_fixed', 'أساسي ثابت'],
];
const RATE_LABELS: Record<string, string> = {
  hourly_rate: 'سعر الساعة الشهري',
  monthly_hour_unit_value: 'سعر الساعة (دوام يومي)',
  contracted_daily_hours: 'ساعات الدوام اليومية',
  monthly_base_salary: 'الأساسي الثابت',
  overtime_hour_rate: 'سعر ساعة الأوفر تايم',
  monthly_incentive_base: 'الحافز الشهري',
  salary_calculation_mode: 'طريقة الحساب',
};
const ERRORS: Array<[string, string]> = [
  ['future_compensation_not_yet_effective', 'تاريخ السريان لسه ماجاش؛ اعتمده في يومه.'],
  ['compensation_profile_changed_since_request', 'السعر اتغير بعد الطلب؛ ارفضه واطلب واحد جديد.'],
  ['invalid_compensation_decision', 'الطلب ده اتاخد فيه قرار، أو إنت اللي قدمته.'],
  ['invalid_compensation_request', 'راجع الأرقام والسبب وتاريخ السريان (من النهارده ورايح).'],
  ['not_authorized', 'الحساب ده مالوش صلاحية.'],
];
const errorText = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return ERRORS.find(([code]) => message.includes(code))?.[1] || message || 'حصلت مشكلة، جرّب تاني.';
};
const shown = (key: string, value: unknown) =>
  key === 'salary_calculation_mode' ? MODES.find(([mode]) => mode === value)?.[1] || '—' : Number(value ?? 0).toLocaleString('en-US');

/** What a request changes, as «السعر: 700 ← 800». */
export function compensationChangeLines(change: Pick<CompensationChange, 'proposed' | 'previous'>): string[] {
  return Object.keys(RATE_LABELS)
    .filter((key) => String(change.previous?.[key] ?? '') !== String(change.proposed?.[key] ?? '')
      && !(Number(change.previous?.[key] ?? 0) === 0 && Number(change.proposed?.[key] ?? 0) === 0))
    .map((key) => `${RATE_LABELS[key]}: ${change.previous ? shown(key, change.previous[key]) : '—'} ← ${shown(key, change.proposed[key])}`);
}

function ChangeCard({ change, name, onDone }: { change: CompensationChange; name?: string; onDone: () => void }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mayDecide = change.state === 'pending' && user?.role === 'general_manager' && change.requested_by !== user.id;
  const decide = async (approve: boolean) => {
    if (!window.confirm(approve ? 'اعتماد السعر الجديد وتطبيقه؟' : 'رفض الطلب؟')) return;
    setBusy(true);
    setError('');
    try {
      await decideCompensationChange(change.id, approve, '');
      onDone();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 rounded-xl border border-gray-100 p-2 dark:border-slate-800">
      <div className="font-bold text-gray-900 dark:text-slate-100">
        {name ? `${name} · ` : ''}{change.state === 'pending' ? 'مستني الاعتماد' : change.state === 'approved' ? 'معتمد' : 'مرفوض'} · من <bdi>{change.effective_from}</bdi>
      </div>
      {compensationChangeLines(change).map((line) => <div key={line}>{line}</div>)}
      <div className={MUTED}>{change.reason}</div>
      {mayDecide ? (
        <div className="mt-2 flex gap-2">
          <button type="button" className={PRIMARY} disabled={busy} onClick={() => void decide(true)}>اعتماد وتطبيق</button>
          <button type="button" className={PLAIN} disabled={busy} onClick={() => void decide(false)}>رفض</button>
        </div>
      ) : null}
      {error ? <div role="alert" className="mt-1 font-bold text-rose-600">{error}</div> : null}
    </div>
  );
}

/** Rate requests the general manager can decide, for every employee at once. Nothing shows when none wait. */
export function PendingCompensationRequests({ names, onChanged }: { names: ReadonlyMap<string, string>; onChanged: (staffId: string) => void }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<CompensationChange[]>([]);
  const approver = user?.role === 'general_manager' ? user.id : null;
  const load = useCallback(() => {
    if (!approver) return;
    void listCompensationChanges()
      .then((all) => setRows(all.filter((row) => row.state === 'pending' && row.requested_by !== approver)))
      .catch(() => setRows([]));
  }, [approver]);
  useEffect(load, [load]);
  if (!rows.length) return null;
  return (
    <details className={CARD}>
      <summary className="cursor-pointer text-sm font-bold text-gray-900 dark:text-slate-100">طلبات تعديل سعر الساعة ({rows.length})</summary>
      {rows.map((row) => (
        <ChangeCard key={row.id} change={row} name={names.get(row.staff_id) || 'موظف خارج الكشف'} onDone={() => { load(); onChanged(row.staff_id); }} />
      ))}
    </details>
  );
}

type Form = Omit<CompensationProfileInput, 'staffId' | 'staffName' | 'branch' | 'effectiveFrom' | 'reason'>;

function CompensationPanel({ staffId, staffName, branch, onChanged }: { staffId: string; staffName: string; branch: string; onChanged: () => void }) {
  const { user } = useAuth();
  const [form, setForm] = useState<Form | null>(null);
  const [changes, setChanges] = useState<CompensationChange[]>([]);
  const [effective, setEffective] = useState(cairoToday());
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  // The approver is the general manager and never the requester, so a request from that account could not be approved.
  const mayRequest = user?.role !== 'general_manager';

  const load = useCallback(async () => {
    setError('');
    try {
      const [row, history] = await Promise.all([fetchCompensationProfile(staffId), listCompensationChanges(staffId)]);
      const mode = row?.salary_calculation_mode as Mode | undefined;
      setForm({
        salaryCalculationMode: mode && MODES.some(([key]) => key === mode) ? mode : row ? 'legacy_fixed' : 'attendance_hours_v1',
        attendanceMonthlyReferenceRate: Number(row?.hourly_rate ?? 0),
        monthlyHourUnitValue: Number(row?.monthly_hour_unit_value ?? 0),
        contractedDailyHours: Number(row?.contracted_daily_hours ?? 0),
        monthlyBaseSalary: Number(row?.monthly_base_salary ?? 0),
        overtimeHourRate: Number(row?.overtime_hour_rate ?? 0),
        monthlyIncentiveBase: Number(row?.monthly_incentive_base ?? 0),
      });
      setChanges(history);
    } catch (cause) {
      setForm(null);
      setError(errorText(cause));
    }
  }, [staffId]);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!form) return;
    if (reason.trim().length < 5) { setError('اكتب سبب التغيير (5 حروف على الأقل).'); return; }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await saveCompensationProfile({ staffId, staffName, branch, ...form, effectiveFrom: effective, reason: reason.trim() });
      setReason('');
      await load();
      setNotice('الطلب اتبعت لاعتماد المدير العام. السعر الحالي ماتغيرش.');
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const field = (key: Exclude<keyof Form, 'salaryCalculationMode'>, label: string) => (
    <label key={key} className="font-bold">{label}
      <input type="number" min={0} className={INPUT} disabled={!mayRequest} value={form?.[key] ?? 0}
        onChange={(event) => setForm((current) => current && { ...current, [key]: Number(event.target.value) || 0 })} />
    </label>
  );
  return (
    <div className={CARD}>
      {form ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="font-bold">طريقة حساب الأساسي
              <select className={INPUT} disabled={!mayRequest} value={form.salaryCalculationMode}
                onChange={(event) => setForm({ ...form, salaryCalculationMode: event.target.value as Mode })}>
                {MODES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {form.salaryCalculationMode === 'attendance_hours_v1' ? field('attendanceMonthlyReferenceRate', RATE_LABELS.hourly_rate) : null}
            {form.salaryCalculationMode === 'monthly_hour_unit' ? [field('monthlyHourUnitValue', RATE_LABELS.hourly_rate), field('contractedDailyHours', RATE_LABELS.contracted_daily_hours)] : null}
            {form.salaryCalculationMode === 'legacy_fixed' ? field('monthlyBaseSalary', RATE_LABELS.monthly_base_salary) : null}
            {field('overtimeHourRate', RATE_LABELS.overtime_hour_rate)}
            {field('monthlyIncentiveBase', RATE_LABELS.monthly_incentive_base)}
            {mayRequest ? (
              <>
                <label className="font-bold">يسري من<input type="date" className={INPUT} min={cairoToday()} value={effective} onChange={(event) => setEffective(event.target.value)} /></label>
                <label className="font-bold">سبب التغيير<input className={INPUT} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
              </>
            ) : null}
          </div>
          {mayRequest ? (
            <button type="button" className={`mt-3 ${PRIMARY}`} disabled={busy} onClick={() => void save()}>ابعت الطلب للاعتماد</button>
          ) : (
            <p className={`mt-2 ${MUTED}`}>طلب تغيير السعر بيتقدم من حساب المدير التنفيذي، وإنت بتعتمده من هنا.</p>
          )}
        </>
      ) : error ? null : <p className={MUTED}>بيحمّل…</p>}
      {notice ? <p role="status" className="mt-2 font-bold text-emerald-600">{notice}</p> : null}
      {error ? <p role="alert" className="mt-2 font-bold text-rose-600">{error}</p> : null}
      {changes.map((change) => <ChangeCard key={change.id} change={change} onDone={() => { void load(); onChanged(); }} />)}
    </div>
  );
}

function HistoryPanel({ staffId }: { staffId: string }) {
  const [rows, setRows] = useState<FinalizedPayrollSnapshotHistoryRow[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    listFinalizedPayrollSnapshots(staffId)
      .then((next) => { if (live) setRows(next); })
      .catch((cause) => { if (live) setError(errorText(cause)); });
    return () => { live = false; };
  }, [staffId]);
  const download = async (cycle: string) => {
    setBusy(true);
    setError('');
    try {
      const { buildEmployeePayrollStatementPdf } = await import('@/lib/payroll/employeePayrollStatementPdf');
      const { pdf, fileName } = await buildEmployeePayrollStatementPdf(staffId, cycle, { requireFinalized: true });
      pdf.save(fileName);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={CARD}>
      {rows?.map((row) => (
        <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 py-2 first:border-0 dark:border-slate-800">
          <b><bdi>{row.month_cycle}</bdi></b>
          <span>الصافي <bdi>{Math.trunc(Number(row.net_salary)).toLocaleString('en-US')}</bdi> ج</span>
          <span className={MUTED}>قفله {row.finalized_by_name || '—'}</span>
          <button type="button" className={PLAIN} disabled={busy} onClick={() => void download(row.month_cycle)}>الكشف النهائي PDF</button>
        </div>
      ))}
      {rows && !rows.length ? <p className={MUTED}>مفيش شهور مقفولة لسه.</p> : null}
      {!rows && !error ? <p className={MUTED}>بيحمّل…</p> : null}
      {error ? <p role="alert" className="font-bold text-rose-600">{error}</p> : null}
    </div>
  );
}

const TOOLS = [['rate', 'سعر الساعة'], ['entries', 'إضافات وخصومات يدوية'], ['history', 'الشهور المقفولة']] as const;

/** The per-employee payroll work, inside the employee's sheet. Each part reads its data only when opened. */
export default function PayrollEmployeeTools({ staffId, staffName, branch, monthCycle, locked, onChanged }: {
  staffId: string; staffName: string; branch: string; monthCycle: string; locked: boolean; onChanged: () => void;
}) {
  const [open, setOpen] = useState<(typeof TOOLS)[number][0] | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {TOOLS.filter(([key]) => !(locked && key === 'entries')).map(([key, label]) => (
          <button key={key} type="button" aria-expanded={open === key} className={open === key ? PRIMARY : PLAIN}
            onClick={() => setOpen(open === key ? null : key)}>{label}</button>
        ))}
      </div>
      {open === 'rate' ? <CompensationPanel staffId={staffId} staffName={staffName} branch={branch} onChanged={onChanged} /> : null}
      {open === 'entries' && !locked ? <PayrollManualEntriesPanel staffId={staffId} monthCycle={monthCycle} onChanged={onChanged} /> : null}
      {open === 'history' ? <HistoryPanel staffId={staffId} /> : null}
    </div>
  );
}
