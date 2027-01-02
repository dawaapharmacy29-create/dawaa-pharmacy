import { cyclePayDisplay } from '@/lib/payroll/cycleRateSettlement';
import { supabase } from '@/lib/supabase';
import ManualPunchFromMessage from '@/components/attendance/ManualPunchFromMessage';
import {
  decideOvertimeApproval,
  decideOvertimeApprovalCapped,
  getOvertimeDecisionEvidenceV3,
  listPendingOvertime,
  type OvertimeDecisionEvidenceV3,
  type PendingOvertimeRow,
} from '@/lib/attendance/attendanceBreakdownService';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  createContext,
  useContext,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Archive,
  Bike,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  FileSpreadsheet,
  Gauge,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { EmptyState } from '@/components/dashboard/DashboardPrimitives';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import {
  CREDIT_BAND_LABELS,
  DAY_KIND_LABELS,
  WEEK_DAYS,
  creditAlerts,
  dayCreditNote,
  deliveryCreditView,
  fetchDrWaelCreditLedger,
  fetchDrWaelShiftPatterns,
  fetchDrWaelOpenPunches,
  fetchDrWaelAutoHolds,
  applyAutoHolds,
  type DrWaelAutoHold,
  quickPlan,
  orderQuickReview,
  quickReviewEvidenceKey,
  QUICK_SMALL_MINUTES,
  type QuickAction,
  type QuickGroup,
  type QuickItem,
  punchReadings,
  datesInPeriod,
  limitFingerprintsToStaff,
  matchesEmployeeSearch,
  shiftProfiles,
  type DrWaelCreditLedger,
  type DrWaelCreditRow,
  type DrWaelShiftSample,
  type ShiftDrift,
  type StaffAllowances,
  fetchStaffAllowances,
  type ShiftProfile,
  type PunchReading,
  type DrWaelOpenPunches,
  addDays,
  applyDrWaelBranchChange,
  ALL_BRANCHES,
  applyDrWaelShiftChange,
  fetchDrWaelStaffCredit,
  manualPunchQueue,
  manualPunchSuggestion,
  overtimeDayFacts,
  overtimeDecisionErrorText,
  overtimeOpenColleagues,
  overtimePlan,
  overtimeAutoDecision,
  overtimeRequested,
  fetchOvertimeRequests,
  setOvertimeRequest,
  cancelOvertimeRequest,
  type DrWaelOvertimeRequest,
  type OvertimeAutoDecision,
  type OvertimeVerdictTone,
  setDrWaelShiftOrigin,
  sortStaffCredit,
  staffCreditLeaders,
  staffCreditView,
  SHIFT_ORIGINS,
  SHIFT_ORIGIN_EFFECT,
  type DrWaelShiftChange,
  type DrWaelStaffCredit,
  type DrWaelStaffCreditRow,
  type ShiftOrigin,
  branchLabel,
  fetchDrWaelManualPunches,
  isOutsideEngine,
  manualPunchErrorText,
  manualPunchFallsNextDay,
  recordDrWaelManualPunch,
  summarizeManualPunches,
  type DrWaelManualPunch,
  type DrWaelManualPunches,
  type ManualPunchType,
  cairoTime,
  cycleLabel,
  decideQuickDay,
  quickDayOptions,
  type QuickDayDecision,
  dayKind,
  endDrWaelEmployment,
  endEmploymentLeftLines,
  endEmploymentResultText,
  listRecentEndEmployments,
  previewEndEmployment,
  undoEndEmployment,
  undoEndEmploymentText,
  returnToWork,
  returnToWorkText,
  type EndEmploymentPreview,
  type RecentEndEmployment,
  endDrWaelLeave,
  employeeWorkMode,
  idleEmployees,
  isOpenEnded,
  setDrWaelWorkMode,
  WORK_MODE_LABELS,
  type DrWaelSeparationKind,
  type DrWaelWorkMode,
  runningLeaves,
  setDrWaelLeave,
  type DrWaelLeaveKind,
  type DrWaelTimeOff,
  employeeMoney,
  fetchDrWaelDayPunches,
  fetchDrWaelFingerprints,
  fetchDrWaelPayrollExtra,
  payrollStaff,
  staffWithPunches,
  type DrWaelPayrollStaff,
  fetchDrWaelSmartInsights,
  mapWithConcurrency,
  minutesLabel,
  openShifts,
  presentNow,
  type PresentNow,
  recentExceptions,
  setDrWaelRoaming,
  shiftCycle,
  summarizeEmployee,
  todayByBranch,
  workDayRows,
  workingWeekDays,
  type DayKind,
  type DrWaelDay,
  type DrWaelEmployee,
  type DrWaelFingerprints as Data,
  type DrWaelInsight,
  type DrWaelPunch,
  type DrWaelShiftMode,
} from '@/lib/drWaelFingerprints';
import {
  getEmployeePayrollFinancialComposition,
  type EmployeePayrollFinancialCompositionV2,
} from '@/lib/payroll/payrollFinancialCompositionService';
import {
  fetchDrWaelPayrollCache,
  payrollBlockerGroups,
  refreshDrWaelPayrollRow,
  type CachedPayrollRow,
} from '@/lib/payroll/drWaelPayrollPreviewCache';
import PayrollTransparencyPanel from '@/components/payroll/PayrollTransparencyPanel';
import {
  createPayrollManualEntry,
  reversePayrollManualEntry,
} from '@/lib/payroll/payrollManualLedgerService';
import {
  STAFF_DEBT_CATEGORIES,
  STAFF_DEBT_LABELS,
  isStaffDebtCategory,
  staffDebtSum,
  staffDebtTotals,
  type StaffDebtCategory,
} from '@/lib/payroll/staffDebts';
import { withPayrollRetry } from '@/lib/payroll/payrollRetry';
import { payrollCycleTotals, type CycleTotalsInput } from '@/lib/payroll/payrollCycleTotals';
import { getWildcardSearchHint } from '@/lib/appSearch';
import { useAuth } from '@/hooks/useAuth';
import { hasPermission } from '@/lib/core/permissionSystem';
import { cairoDayOf } from '@/lib/time/cairoDateBoundary';
import {
  decideStaffLifecycleChangeV2,
  listPendingStaffLifecycleChangesV2,
  type PendingStaffLifecycleChangeV2,
} from '@/lib/hr/staffLifecycleService';

const PayrollCycleReviewPanel = lazy(() => import('@/components/payroll/PayrollCycleReviewPanel'));
const PayrollEmployeeTools = lazy(() => import('@/components/payroll/PayrollEmployeeTools'));
const PendingCompensationRequests = lazy(() =>
  import('@/components/payroll/PayrollEmployeeTools').then((module) => ({ default: module.PendingCompensationRequests }))
);
const WorkRulesTab = lazy(() => import('@/components/payroll/WorkRulesTab'));
const AttendanceResolutionCenter = lazy(
  () => import('@/components/attendance/AttendanceResolutionCenter')
);

// The look follows the Base44 fingerprint app (fingdawaa): white rounded cards on a light page, an
// indigo → violet accent, branch cards, employee cards with a days drawer and a compact payroll sheet.
// Every number is this app's own (شكري / الشامي / المخزن).

const ATTENDANCE_SECTIONS = [
  { label: 'المراجعة', views: [['quick', 'القرارات'], ['overtime', 'الأوفر تايم']] },
  { label: 'الحضور', views: [['workday', 'حسب اليوم'], ['attendance', 'حسب الموظف'], ['dashboard', 'الموجودون الآن']] },
  { label: 'المرتبات', views: [['salaries', 'كشف الرواتب'], ['adjustments', 'الحوافز والخصومات'], ['credit', 'الكريديت'], ['rules', 'قواعد الشغل']] },
  { label: 'الفريق', views: [['employees', 'الموظفون'], ['leaves', 'الإجازات والأذونات'], ['archive', 'ترك العمل والأرشيف'], ['reports', 'تقارير الموظفين']] },
] as const;
type Tab = (typeof ATTENDANCE_SECTIONS)[number]['views'][number][0];

function attendanceDecisionDate(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

function attendanceDecisionCycle(date: string): string {
  const month = date.slice(0, 7);
  return Number(date.slice(8)) >= 26 ? shiftCycle(month, 1) : month;
}

const CARD =
  'rounded-2xl border border-gray-100 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';
const MUTED = 'text-gray-500 dark:text-slate-400';
// Text that sits on the app page itself (not inside a card) follows the app theme.
const PAGE_HEADING = 'text-[color:var(--dawaa-theme-heading)]';
const PAGE_MUTED = 'text-[color:var(--dawaa-theme-muted)]';
const SOFT = 'rounded-xl bg-gray-50 dark:bg-slate-800/60';
const ACTIVE =
  'bg-gradient-to-l from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/20';
const IDLE =
  'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800';

const TONES = {
  green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  red: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
  blue: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  violet: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  gray: 'bg-gray-100 text-gray-600 dark:bg-slate-800 dark:text-slate-300',
};
type Tone = keyof typeof TONES;
const VALUE_TONES: Record<Tone, string> = {
  green: 'text-emerald-600 dark:text-emerald-400',
  amber: 'text-amber-600 dark:text-amber-400',
  red: 'text-rose-600 dark:text-rose-400',
  blue: 'text-sky-600 dark:text-sky-400',
  violet: 'text-violet-600 dark:text-violet-400',
  gray: 'text-gray-900 dark:text-slate-100',
};
const KIND_TONE: Record<DayKind, Tone> = {
  present: 'green',
  late: 'amber',
  review: 'amber',
  absent: 'red',
  off: 'gray',
  time_off: 'blue',
  other: 'gray',
};
const TIME_OFF_KINDS: Record<string, string> = {
  annual_leave: 'إجازة اعتيادية',
  sick_leave: 'إجازة مرضي',
  approved_absence: 'غياب بإذن',
  permission: 'إذن',
  shift_swap: 'تبديل شيفت',
};
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const money = (value: number) =>
  `${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })} ج`;
const hoursText = (value: number | null | undefined) =>
  Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
const hhmm = (value: string | null) => (value ? value.slice(0, 5) : '—');
const matches = (branch: string, value: string | null | undefined) =>
  branch === 'الكل' || value === branch;

function Pill({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

function Section({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className={`text-base font-bold ${PAGE_HEADING}`}>{title}</h2>
          {subtitle ? <p className={`text-xs ${PAGE_MUTED}`}>{subtitle}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Kpi({ label, value, tone = 'gray' }: { label: string; value: string; tone?: Tone }) {
  return (
    <div className={`${CARD} px-3 py-2`}>
      <div className={`text-[11px] ${MUTED}`}>{label}</div>
      <div className={`text-lg font-bold leading-7 ${VALUE_TONES[tone]}`}>{value}</div>
    </div>
  );
}

/** The cycle for the owner: the cost after every incentive, what the debts take, what is paid out, and what carries over. */
function PayrollCycleSummary({ rows, partial }: { rows: CycleTotalsInput[]; partial: boolean }) {
  const t = useMemo(() => payrollCycleTotals(rows), [rows]);
  if (!t.employees) return null;
  return (
    <section className={`${CARD} space-y-3 p-3`} aria-label="إجمالي المرتبات واللي هيترحل">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-gray-900 dark:text-slate-100">إجمالي المرتبات على التطبيق</h3>
        <span className={`text-[11px] ${MUTED}`}>
          {t.employees} موظف · الصافي مقرّب لتحت لأقرب جنيه{partial ? ' · لسه فيه موظفين ماتحسبوش' : ''}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <Kpi label="الإجمالي بعد كل الحوافز" value={money(t.gross)} tone="green" />
        <Kpi label="سلف وأقساط وجمعيات وديون ومسحوبات" value={money(t.debts)} tone="red" />
        <Kpi label="خصومات تانية" value={money(t.otherDeductions)} tone="red" />
        <Kpi label="الصافي بعد خصم السلف" value={money(t.net)} tone="violet" />
        <Kpi label="هيتصرف فعليًا (الصافي الموجب)" value={money(t.paidOut)} tone="blue" />
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-xs font-bold text-gray-900 dark:text-slate-100">اللي هيترحل للشهر الجاي</h4>
          <span className={`text-[11px] ${MUTED}`}>
            عليهم {money(t.owedNextMonth)} (صافي بالسالب) · باقي أقساط {money(t.installmentsLeft)}
          </span>
        </div>
        {t.carry.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className={MUTED}>
                  <th className="py-1 text-right font-bold">الموظف</th>
                  <th className="py-1 text-right font-bold">باقي مديونية (صافي بالسالب)</th>
                  <th className="py-1 text-right font-bold">باقي الأقساط</th>
                  <th className="py-1 text-right font-bold">الإجمالي اللي هيترحل</th>
                </tr>
              </thead>
              <tbody>
                {t.carry.map((c) => (
                  <tr key={c.name} className="border-t border-gray-100 dark:border-slate-800">
                    <td className="py-1 font-bold text-gray-900 dark:text-slate-100">{c.name}</td>
                    <td className={`py-1 ${c.owed ? VALUE_TONES.red : MUTED}`}>{c.owed ? money(c.owed) : '—'}</td>
                    <td className={`py-1 ${c.installments ? VALUE_TONES.amber : MUTED}`}>{c.installments ? money(c.installments) : '—'}</td>
                    <td className="py-1 font-bold text-gray-900 dark:text-slate-100">{money(c.owed + c.installments)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={`text-xs ${MUTED}`}>مفيش حاجة هتترحل: كل الصافي بالموجب ومفيش أقساط باقية.</p>
        )}
      </div>
    </section>
  );
}

function Chips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          aria-pressed={value === key}
          className={`rounded-lg px-3 py-1 text-xs font-bold transition ${value === key ? ACTIVE : IDLE}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function DataTable({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className={`${CARD} overflow-x-auto`}>
      <table className="w-full text-right text-xs">
        <thead className={`border-b border-gray-100 dark:border-slate-800 ${MUTED}`}>
          <tr>
            {head.map((label) => (
              <th key={label} className="whitespace-nowrap px-3 py-2 font-bold">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-50 dark:divide-slate-800">{children}</tbody>
      </table>
    </div>
  );
}

const Td = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <td className={`whitespace-nowrap px-3 py-2 ${className}`}>{children}</td>
);

const Empty = ({ label }: { label: string }) => (
  <div className={`${CARD} p-6 text-center text-xs font-bold ${MUTED}`}>{label}</div>
);

const Spinner = ({ label }: { label: string }) => (
  <div className={`flex items-center justify-center gap-2 p-8 text-xs ${MUTED}`} role="status">
    <Loader2 size={16} className="animate-spin" /> {label}
  </div>
);

function roleTag(employee: DrWaelEmployee | undefined): { tone: Tone; label: string } {
  const text = `${employee?.role || ''} ${employee?.type || ''}`.toLowerCase();
  if (employee?.delivery || text.includes('deliver') || text.includes('توصيل'))
    return { tone: 'green', label: 'مندوب توصيل' };
  if (text.includes('assist') || text.includes('مساعد')) return { tone: 'violet', label: 'مساعد' };
  if (text.includes('pharmac') || text.includes('صيدلي')) return { tone: 'blue', label: 'صيدلي' };
  if (text.includes('warehouse') || text.includes('مخزن')) return { tone: 'amber', label: 'مخزن' };
  return { tone: 'gray', label: employee?.type || employee?.role || 'موظف' };
}

// What the punches say about one employee, as a card highlight.
function insightFlags(insight: DrWaelInsight | undefined) {
  if (!insight) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {insight.shift ? (
        <Pill tone="amber">
          بيبصم {insight.shift.start}–{insight.shift.end} من {insight.shift.since.slice(5)}
        </Pill>
      ) : null}
      {insight.branch_suggestion ? (
        <Pill tone="blue">بيبصم في {insight.branch_suggestion}</Pill>
      ) : null}
      {insight.roaming ? (
        <Pill tone="violet">
          جرد{insight.today_branch ? ` · النهارده في ${insight.today_branch}` : ''}
        </Pill>
      ) : null}
    </div>
  );
}

const insightRing = (insight: DrWaelInsight | undefined) =>
  insight?.shift
    ? 'border-amber-300 ring-2 ring-amber-300/60 dark:border-amber-500/60 dark:ring-amber-500/30'
    : insight?.branch_suggestion
      ? 'border-sky-300 ring-2 ring-sky-300/60 dark:border-sky-500/60 dark:ring-sky-500/30'
      : 'border-gray-100 dark:border-slate-800';

// What the punches say about the open days, and opening the shift editor on one date. Shared with the decision
// cards so the tabs in between do not have to carry them.
const ReadingContext = createContext<{
  readings: Map<string, PunchReading>;
  openAt: (employee: DrWaelEmployee, date: string) => void;
  today: string;
  reload: () => void;
}>({ readings: new Map(), openAt: () => undefined, today: '', reload: () => undefined });

export default function DrWaelFingerprints() {
  const canDecide = useDayReviewAccess();
  // ?staff=<id> (from «الموجودون الآن» on the dashboard): open on that employee's decisions.
  const [params, setParams] = useSearchParams();
  const staffParam = params.get('staff');
  const dayParam = attendanceDecisionDate(params.get('day'));
  const [decisionTarget, setDecisionTarget] = useState<{ staffId: string; date?: string } | null>(null);
  const decisionPanel = useRef<HTMLElement>(null);
  const [linkError, setLinkError] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  // ?tab=salaries: where the retired payroll page forwards to.
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'salaries' ? 'salaries' : canDecide ? 'quick' : 'dashboard');
  const [cycle, setCycle] = useState<string | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [branch, setBranch] = useState<string>('الكل');
  const [insights, setInsights] = useState<Map<string, DrWaelInsight>>(new Map());
  const [smart, setSmart] = useState<DrWaelEmployee | null>(null);
  const [search, setSearch] = useState('');
  const [ledger, setLedger] = useState<DrWaelCreditLedger | null>(null);
  const [samples, setSamples] = useState<DrWaelShiftSample[]>([]);
  const [smartDate, setSmartDate] = useState<string | null>(null);
  const [openPunches, setOpenPunches] = useState<DrWaelOpenPunches | null>(null);
  const [manualPunches, setManualPunches] = useState<DrWaelManualPunches | null>(null);
  const [manualFailed, setManualFailed] = useState(false);
  const payrollPreview = useRef<PayrollPreview | null>(null);
  const [staffCredit, setStaffCredit] = useState<DrWaelStaffCredit | null>(null);
  const request = useRef(0);
  // Set once the cycle-independent extras have been read, so a period switch reads only that period's data.
  const loadedOnce = useRef(false);
  const [evidenceComplete, setEvidenceComplete] = useState(false);

  const loadInsights = useCallback(async () => {
    try {
      const rows = await fetchDrWaelSmartInsights();
      setInsights(new Map(rows.map((row) => [row.staff_id, row])));
    } catch {
      setInsights(new Map());
    }
  }, []);

  const load = useCallback(
    async (target: string | null, scope: 'all' | 'cycle' = 'all') => {
      const id = ++request.current;
      const current = () => id === request.current;
      setLoading(true);
      setEvidenceComplete(false);
      setError(null);
      setLedger(null);
      if (scope === 'all') setOpenPunches(null);
      // The fingerprints come first and alone: firing the seven page reads together made each one wait on the
      // others (up to 18 s on a busy database). The extras follow two at a time once the page is on screen; if
      // one fails the page still works without it. Smart insights, shift patterns and open punches do not
      // depend on the cycle, so switching period does not read them again.
      try {
        const next = await fetchDrWaelFingerprints(target);
        if (current()) setData(next);
      } catch (e) {
        if (current())
          setError(
            e instanceof Error && e.message.includes('not_authorized')
              ? 'الصفحة دي للمدير العام ود. وائل بس.'
              : 'تعذر تحميل البصمات؛ حاول تاني.'
          );
        return;
      } finally {
        if (current()) setLoading(false);
      }
      if (!current()) return;
      const extras: Array<() => Promise<unknown>> = [
        () =>
          fetchDrWaelManualPunches(target)
            .then((next) => {
              if (current()) {
                setManualPunches(next);
                setManualFailed(false);
              }
            })
            .catch(() => {
              if (current()) {
                setManualPunches(null);
                setManualFailed(true);
              }
            }),
        () =>
          fetchDrWaelCreditLedger(target)
            .then((next) => current() && setLedger(next))
            .catch(() => current() && setLedger(null)),
        () =>
          fetchDrWaelStaffCredit(target)
            .then((next) => current() && setStaffCredit(next))
            .catch(() => current() && setStaffCredit(null)),
      ];
      if (scope === 'all') {
        extras.push(
          () => loadInsights(),
          () =>
            fetchDrWaelOpenPunches()
              .then((next) => current() && setOpenPunches(next))
              .catch(() => current() && setOpenPunches(null)),
          () =>
            fetchDrWaelShiftPatterns()
              .then((next) => current() && setSamples(next))
              .catch(() => current() && setSamples([]))
        );
      }
      const worker = async () => {
        while (extras.length && current()) await extras.shift()!();
      };
      await Promise.all([worker(), worker()]);
      if (current()) {
        if (scope === 'all') loadedOnce.current = true;
        setEvidenceComplete(true);
      }
    },
    [loadInsights]
  );

  useEffect(() => {
    void load(cycle, loadedOnce.current ? 'cycle' : 'all');
  }, [cycle, load]);

  const names = useMemo(() => new Map((data?.employees || []).map((e) => [e.staff_id, e])), [data]);
  const openDecision = useCallback((staffId: string, date?: string) => {
    if (!canDecide) return;
    setDecisionTarget({ staffId, date });
    setBranch('الكل');
    setSearch('');
    setLinkError(false);
    setTab('quick');
  }, [canDecide]);
  useEffect(() => {
    if (tab === 'quick' && decisionTarget) {
      decisionPanel.current?.focus({ preventScroll: true });
      decisionPanel.current?.scrollIntoView({ block: 'start' });
    }
  }, [tab, decisionTarget]);
  useEffect(() => {
    if (!data || !staffParam || loading) return;
    if (canDecide && dayParam && dayParam <= data.today) {
      const targetCycle = attendanceDecisionCycle(dayParam);
      if (data.month_cycle !== targetCycle && cycle !== targetCycle) {
        setCycle(targetCycle);
        return;
      }
    }
    const employee = data.employees.find((e) => e.staff_id === staffParam);
    if (employee && canDecide && (!dayParam || data.days.some((day) =>
      day.staff_id === staffParam && day.date === dayParam && day.date < data.today
    ))) {
      openDecision(staffParam, dayParam || undefined);
    } else if (dayParam) {
      setLinkError(true);
    } else if (employee) {
      setSearch(employee.name);
    }
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('staff');
        next.delete('day');
        return next;
      },
      { replace: true }
    );
  }, [data, staffParam, dayParam, cycle, loading, canDecide, openDecision, setParams]);
  // One search box for every tab: «scoped» is the page data of the employees it finds.
  const found = useMemo(() => {
    if (!data || !search.trim()) return null;
    return new Set(
      data.employees.filter((e) => matchesEmployeeSearch(e.name, search)).map((e) => e.staff_id)
    );
  }, [data, search]);
  const scoped = useMemo(
    () => (data && found ? limitFingerprintsToStaff(data, found) : data),
    [data, found]
  );
  const employees = useMemo(
    () => (scoped?.employees || []).filter((e) => matches(branch, e.branch)),
    [scoped, branch]
  );
  const decisionDays = useMemo(
    () => (scoped?.days || []).filter((day) => matches(branch, day.branch)
      && (!decisionTarget || day.staff_id === decisionTarget.staffId)),
    [scoped, branch, decisionTarget]
  );
  const reviewStaffIds = useMemo(
    () => branch === 'الكل' ? found : new Set(employees.map((employee) => employee.staff_id)),
    [branch, found, employees]
  );
  // Salaries are heavy to compute, so that tab keeps its list and only hides rows while searching.
  const branchEmployees = useMemo(
    () => (data?.employees || []).filter((e) => matches(branch, e.branch)),
    [data, branch]
  );
  // Someone with an advance, installment or debt on the cycle is owed a sheet line even with no punch in it.
  const owedStaff = useMemo(
    () => new Set((data?.manual_entries || []).map((entry) => entry.staff_id)),
    [data]
  );
  // Whoever the owner keeps off this cycle's payroll (the general manager, leavers not paid for it).
  const payrollExcluded = useMemo(() => new Set(data?.payroll_excluded || []), [data]);
  const credit = useMemo(
    () => new Map((ledger?.rows || []).map((row) => [row.staff_id, row])),
    [ledger]
  );
  const profiles = useMemo(
    () => (data ? shiftProfiles(samples, data.today) : new Map<string, ShiftProfile>()),
    [samples, data]
  );
  const readings = useMemo(
    () => punchReadings(openPunches, profiles, insights),
    [openPunches, profiles, insights]
  );
  const openSmart = useCallback((employee: DrWaelEmployee, date?: string) => {
    setSmart(employee);
    setSmartDate(date || null);
  }, []);
  const reading = useMemo(
    () => ({
      readings,
      openAt: openSmart,
      today: data?.today || '',
      reload: () => void load(cycle),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [readings, openSmart, data?.today, cycle]
  );

  if (loading && !data) return <Spinner label="جارٍ تحميل البصمات" />;
  if (!data || !scoped)
    return (
      <EmptyState label={error || 'تعذر تحميل البصمات'} error onRetry={() => void load(cycle)} />
    );

  const section = ATTENDANCE_SECTIONS.find(({ views }) => views.some((view) => view[0] === tab)) ?? ATTENDANCE_SECTIONS[0];
  const current = data.month_cycle;
  const isCurrent = data.today >= data.cycle_start && data.today <= data.cycle_end;
  return (
    <ReadingContext.Provider value={reading}>
      <div className="space-y-4 text-sm" dir="rtl" aria-busy={loading}>
          <div className={`${CARD} space-y-2 p-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setCycle(shiftCycle(current, -1))}
                  disabled={loading}
                  className="rounded-lg px-3 py-1 text-xs font-bold text-gray-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-900"
                >
                  الفترة السابقة
                </button>
                <span className={`rounded-lg px-3 py-1 text-xs font-bold ${ACTIVE}`}>
                  {isCurrent ? 'الفترة الحالية' : cycleLabel(current)}
                </span>
                <button
                  type="button"
                  onClick={() => setCycle(shiftCycle(current, 1))}
                  disabled={loading || isCurrent || data.today <= data.cycle_end}
                  className="rounded-lg px-3 py-1 text-xs font-bold text-gray-600 hover:bg-white disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-900"
                >
                  التالية
                </button>
              </div>
              <div className={`flex items-center gap-2 text-xs ${MUTED}`}>
                <span>
                  {data.cycle_start} ← {data.cycle_end}
                </span>
                <button
                  type="button"
                  onClick={() => void load(cycle)}
                  disabled={loading}
                  aria-label="تحديث"
                  className={`rounded-lg p-1.5 ${IDLE}`}
                >
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                </button>
              </div>
            </div>
            <nav className="grid grid-cols-2 gap-1 sm:grid-cols-4" aria-label="أقسام البصمات">
              {ATTENDANCE_SECTIONS.map(({ label, views }) => {
                const key = views[0][0];
                return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  aria-pressed={section.label === label}
                  className={`min-h-[40px] rounded-xl px-1 py-1.5 text-xs font-bold transition ${section.label === label ? ACTIVE : 'text-gray-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
                >
                  {label}
                </button>
                );
              })}
            </nav>
            <nav className="flex flex-wrap gap-1" aria-label={section.label}>
              {section.views.map(([key, label]) => (
                <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}
                  className={`rounded-lg px-2 py-1.5 text-xs font-bold ${tab === key ? TONES.violet : IDLE}`}>
                  {label}
                </button>
              ))}
              <button type="button" aria-expanded={toolsOpen} onClick={() => setToolsOpen((open) => !open)}
                className={`ms-auto rounded-lg px-2 py-1.5 text-xs font-bold ${IDLE}`}>
                أدوات البصمات
              </button>
            </nav>
            <Chips
              label="الفرع"
              value={branch}
              onChange={(next) => { setDecisionTarget(null); setBranch(next); }}
              options={[
                ['الكل', 'كل الفروع'],
                ...data.branches.map((b) => [b, branchLabel(b)] as const),
              ]}
            />
            <label className="flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 dark:bg-slate-800">
              <Search size={15} className="shrink-0 text-gray-400" />
              <input
                value={search}
                onChange={(e) => {
                  setDecisionTarget(null);
                  setSearch(e.target.value);
                }}
                placeholder="دور على موظف في كل الصفحات… مثال: احمد*نور"
                title={getWildcardSearchHint()}
                aria-label="بحث باسم الموظف في كل الصفحات"
                className="w-full bg-transparent text-xs text-gray-900 outline-none placeholder:text-gray-400 dark:text-slate-100"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="مسح البحث"
                  className="shrink-0 text-gray-400 hover:text-gray-700 dark:hover:text-slate-200"
                >
                  <X size={15} />
                </button>
              ) : null}
            </label>
          </div>
        {toolsOpen ? (
        <ManualPunchPanel
          employees={data.employees}
          days={data.days}
          today={data.today}
          punches={manualPunches}
          failed={manualFailed}
          insights={insights}
          profiles={profiles}
          onSaved={() => void load(cycle)}
        />
        ) : null}
        {linkError ? <p role="alert" className={TONES.amber}>اليوم المطلوب مش متاح للمراجعة في حسابك.</p> : null}
        {tab === 'quick' ? (
          <AttendanceDecisionOverview
            data={decisionTarget ? limitFingerprintsToStaff(scoped, new Set([decisionTarget.staffId])) : scoped}
            branch={branch}
            onNavigate={setTab}
            onOpenDecision={openDecision}
            onDecisionSaved={() => {
              payrollPreview.current = null;
              void load(cycle);
            }}
          />
        ) : null}
        {tab === 'quick' ? (
          <section ref={decisionPanel} tabIndex={-1} aria-label="الاعتماد المباشر" className="scroll-mt-4 focus:outline-none">
            <QuickDecisions
              days={decisionDays}
              focus={decisionTarget ? names.get(decisionTarget.staffId) || null :
                found && found.size === 1 ? names.get([...found][0]) || null : null}
              preferredDate={decisionTarget?.date}
              cycleStart={data.cycle_start}
              cycleEnd={data.cycle_end}
              onClearFocus={() => {
                setDecisionTarget(null);
                setSearch('');
              }}
              today={data.today}
              readings={readings}
              profiles={profiles}
              names={names}
              credit={credit}
              missingLimit={ledger?.missing_limit ?? 2}
              evidenceReady={evidenceComplete && ledger?.month_cycle === data.month_cycle && Boolean(openPunches) && !loading && !error}
              olderCount={
                isCurrent
                  ? (openPunches?.days || []).filter((d) => d.date < data.cycle_start).length
                  : 0
              }
              onOlder={isCurrent ? () => {
                setDecisionTarget(null);
                setCycle(shiftCycle(current, -1));
              } : null}
              onReload={() => {
                payrollPreview.current = null;
                void load(cycle);
              }}
            />
          </section>
        ) : null}
        {tab === 'overtime' ? (
          <OvertimeQuick
            only={reviewStaffIds}
            days={data.days}
            cycleStart={data.cycle_start}
            cycleEnd={data.cycle_end}
            employees={new Map(data.employees.map((e) => [e.staff_id, e]))}
          />
        ) : null}
        {found && tab !== 'quick' ? (
          <SearchResults
            employees={employees}
            ledger={ledger}
            credit={credit}
            profiles={profiles}
            onSmart={openSmart}
          />
        ) : null}
        {error ? (
          <div
            role="alert"
            className={`flex justify-between gap-3 rounded-xl px-3 py-2 text-xs font-bold ${TONES.red}`}
          >
            {error}
            <button type="button" onClick={() => void load(cycle)} className="underline">
              إعادة المحاولة
            </button>
          </div>
        ) : null}

        {tab === 'dashboard' ? (
          <DashboardTab
            data={scoped}
            branch={branch}
            names={names}
            insights={insights}
            onlyStaff={found}
            ledger={ledger}
            credit={credit}
            profiles={profiles}
            onSmart={openSmart}
            onDecisionSaved={() => void load(cycle)}
          />
        ) : null}
        {tab === 'attendance' ? (
          <AttendanceTab
            data={scoped}
            employees={employees}
            insights={insights}
            onSmart={openSmart}
            onDecisionSaved={() => void load(cycle)}
          />
        ) : null}
        {tab === 'workday' ? (
          <WorkDayTab
            data={scoped}
            branch={branch}
            names={names}
            onlyStaff={found}
            onDecisionSaved={() => void load(cycle)}
          />
        ) : null}
        {tab === 'employees' ? (
          <EmployeesTab
            employees={employees.filter((employee) => employee.active)}
            insights={insights}
            onSmart={openSmart}
          />
        ) : null}
        {tab === 'credit' ? (
          <CreditTab
            ledger={ledger}
            employees={employees}
            credit={credit}
            profiles={profiles}
            staffCredit={staffCredit}
            onSmart={openSmart}
            onSaved={() => void load(cycle)}
          />
        ) : null}
        {tab === 'adjustments' ? (
          <AdjustmentsTab data={scoped} employees={employees} names={names} />
        ) : null}
        {tab === 'archive' ? (
          <div className="space-y-3">
            <RecentEndEmploymentsPanel data={scoped} inBranch={(b) => matches(branch, b)}
              onSaved={() => void load(cycle)} />
            <IdleStaffPanel data={scoped} employees={employees} onSmart={openSmart}
              onSaved={() => void load(cycle)} />
          </div>
        ) : null}
        {tab === 'leaves' ? <LeavesTab data={scoped} employees={employees} /> : null}
        {tab === 'salaries' ? (
          <SalariesTab
            key={JSON.stringify([current, branch])}
            cycle={current}
            employees={branchEmployees}
            cycleEmployees={data.employees}
            attendanceDays={data.days}
            owedStaff={owedStaff}
            payrollExcluded={payrollExcluded}
            today={data.today}
            search={search}
            preview={payrollPreview}
            onOpenDecision={openDecision}
          />
        ) : null}
        {tab === 'rules' ? (
          <Suspense fallback={null}><WorkRulesTab employees={employees} /></Suspense>
        ) : null}
        {tab === 'reports' ? <ReportsTab data={scoped} employees={employees} /> : null}
        <Sheet open={Boolean(smart)} onOpenChange={(next) => !next && setSmart(null)}>
          <SheetContent
            side="left"
            className="w-full overflow-y-auto bg-white text-gray-800 dark:bg-slate-950 dark:text-slate-200 sm:max-w-lg"
            dir="rtl"
          >
            {smart ? (
              <SmartEditor
                key={`${smart.staff_id}-${smartDate || ''}`}
                employee={smart}
                focusDate={smartDate}
                insight={insights.get(smart.staff_id)}
                today={data.today}
                branches={data.branches.filter((b) => b !== ALL_BRANCHES)}
                timeOff={data.time_off}
                ledger={ledger}
                credit={credit.get(smart.staff_id)}
                staffCredit={staffCredit}
                profile={profiles.get(smart.staff_id)}
                onSaved={() => void load(cycle)}
              />
            ) : null}
          </SheetContent>
        </Sheet>
      </div>
    </ReadingContext.Provider>
  );
}

// «البصمات اليدوية»: from a name to a saved punch in seconds, with what that employee already has this cycle.
function parseOneDayShiftMessage(message: string) {
  const normalized = message.trim().replace(/[٠-٩۰-۹]/g, (digit) =>
    String(digit.charCodeAt(0) & 15)
  );
  const match = normalized.match(/^غيّ?ر\s+شيفت\s+(.+?)\s+(?:يوم\s+)?(\d{4}-\d{2}-\d{2})\s+من\s+([01]\d|2[0-3]):([0-5]\d)\s+ل(?:حد|ـ)?\s*([01]\d|2[0-3]):([0-5]\d)$/u);
  if (!match) return null;
  const [, name, day, startHour, startMinute, endHour, endMinute] = match;
  const date = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null;
  const duration = (Number(endHour) * 60 + Number(endMinute) - Number(startHour) * 60 - Number(startMinute) + 1440) % 1440;
  if (!duration || duration > 18 * 60) return null;
  return { name, day, start: startHour + ':' + startMinute, end: endHour + ':' + endMinute };
}

function OneDayShiftFromMessage({ employees, today, onSaved }: {
  employees: DrWaelEmployee[];
  today: string;
  onSaved: () => void;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const draft = parseOneDayShiftMessage(message);
  const matching = draft ? employees.filter((employee) =>
    employee.active && matchesEmployeeSearch(employee.name, draft.name)
  ) : [];
  const exact = matching.filter((employee) => employee.name.trim() === draft?.name.trim());
  const employee = exact.length === 1 ? exact[0] : matching.length === 1 ? matching[0] : null;
  const validDate = draft && draft.day >= addDays(today, -40) && draft.day <= addDays(today, 60);
  const eligible = employee && !employee.work_mode && !isOutsideEngine(employee);
  const save = async () => {
    if (!draft || !eligible || !employee || !validDate || busy) return;
    setBusy(true);
    setResult('');
    try {
      const saved = await applyDrWaelShiftChange({
        staffId: employee.staff_id,
        start: draft.start,
        end: draft.end,
        mode: 'day',
        from: draft.day,
        to: null,
        days: null,
        note: 'طلب تغيير ميعاد ليوم واحد من بصمات د. وائل: ' + message.trim(),
        origin: 'management',
      });
      setResult(saved.days_kept_manager_approved
        ? 'اتسجل الشيفت، واليوم المعتمد سابقًا لسه محتاج مراجعة منفصلة.'
        : 'اتسجل الميعاد لليوم المحدد. راجع حالة الحضور بعد إعادة الحساب.');
      onSaved();
    } catch {
      setResult('تعذر حفظ الميعاد. راجع صلاحيتك وحالة اليوم.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="space-y-2 border-t pt-2">
      <summary className="cursor-pointer text-sm font-bold">غيّر شيفت يوم من رسالة</summary>
      <label className="block text-xs">
        غيّر شيفت اسم الموظف يوم 2026-11-25 من 15:30 لحد 23:00
        <textarea className="input-field mt-1 w-full" value={message} disabled={busy} maxLength={240}
          onChange={(event) => { setMessage(event.target.value); setResult(''); }} />
      </label>
      {message.trim() ? (
        <p className="text-xs">
          {!draft ? 'اكتب الاسم واليوم والساعة بنظام ٢٤ ساعة زي المثال.'
            : !validDate ? 'التاريخ خارج نطاق تعديل الشيفت.'
            : !employee ? 'اكتب اسم الموظف كاملًا لتمييزه.'
            : !eligible ? 'الموظف ده بيتحسب من بصماته على جدول مرن.'
            : employee.name + ' · ' + draft.day + ' · ' + draft.start + '–' + draft.end + ' · بطلب الإدارة · يوم واحد'}
        </p>
      ) : null}
      <button type="button" className="btn-primary" disabled={!eligible || !validDate || busy} onClick={() => void save()}>
        {busy ? 'جارٍ الحفظ…' : 'احفظ تغيير اليوم'}
      </button>
      {result ? <p role="status" className="text-xs">{result}</p> : null}
    </details>
  );
}

function ManualPunchPanel({
  employees,
  days,
  today,
  punches,
  failed,
  insights,
  profiles,
  onSaved,
}: {
  employees: DrWaelEmployee[];
  days: DrWaelDay[];
  today: string;
  punches: DrWaelManualPunches | null;
  failed: boolean;
  insights: Map<string, DrWaelInsight>;
  profiles: Map<string, ShiftProfile>;
  onSaved: () => void;
}) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<DrWaelEmployee | null>(null);
  const queue = useMemo(() => manualPunchQueue(employees, days, today), [employees, days, today]);
  const rows = punches?.rows || [];
  const matching = search.trim()
    ? employees.filter((e) => e.active && matchesEmployeeSearch(e.name, search)).slice(0, 6)
    : [];
  return (
    <div className={`${CARD} space-y-2 p-3`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-black text-gray-900 dark:text-slate-100">البصمات اليدوية</h2>
        {punches ? <Pill>{rows.length} في الفترة دي</Pill> : null}
      </div>
      <OneDayShiftFromMessage employees={employees} today={today} onSaved={onSaved} />
      {failed ? (
        <p role="alert" className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
          تعذر تحميل البصمات اليدوية.
        </p>
      ) : null}
      {picked ? null : (
        <label className="flex items-center gap-2 rounded-xl bg-gray-50 px-3 py-2 dark:bg-slate-800">
          <Search size={15} className="shrink-0 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matching[0]) {
                setPicked(matching[0]);
                setSearch('');
              }
            }}
            placeholder="اكتب اسم الموظف…"
            aria-label="بحث باسم الموظف لتسجيل بصمة يدوية"
            className="w-full bg-transparent text-xs text-gray-900 outline-none placeholder:text-gray-400 dark:text-slate-100"
          />
        </label>
      )}
      {!picked && !search.trim() && queue.length ? (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className={MUTED}>ناقصهم بصمة:</span>
          {queue.slice(0, 6).map((item) => (
            <button
              key={item.employee.staff_id}
              type="button"
              onClick={() => setPicked(item.employee)}
              className={`rounded-lg px-2 py-1 font-bold ${IDLE}`}
            >
              {item.employee.name} · {item.type === 'check_in' ? 'حضور' : 'انصراف'}{' '}
              {item.date.slice(5)}
            </button>
          ))}
        </div>
      ) : null}
      {!picked && search.trim() && !matching.length ? (
        <p className={`text-[11px] ${MUTED}`}>مفيش موظف بالاسم ده.</p>
      ) : null}
      {picked ? null : (
        <div className="flex flex-wrap gap-1.5">
          {matching.map((employee) => (
            <button
              key={employee.staff_id}
              type="button"
              onClick={() => {
                setPicked(employee);
                setSearch('');
              }}
              className={`rounded-lg px-3 py-1 text-xs font-bold ${IDLE}`}
            >
              {employee.name} · {branchLabel(employee.branch)}
            </button>
          ))}
        </div>
      )}
      {picked ? (
        <ManualPunchEmployee
          key={picked.staff_id}
          employee={picked}
          days={days.filter((d) => d.staff_id === picked.staff_id)}
          today={today}
          rows={rows.filter((row) => row.staff_id === picked.staff_id)}
          loaded={Boolean(punches)}
          insight={insights.get(picked.staff_id)}
          profile={profiles.get(picked.staff_id)}
          onClose={() => setPicked(null)}
          onSaved={onSaved}
        />
      ) : null}
    </div>
  );
}

function ManualPunchEmployee({
  employee,
  days,
  today,
  rows,
  loaded,
  insight,
  profile,
  onClose,
  onSaved,
}: {
  employee: DrWaelEmployee;
  days: DrWaelDay[];
  today: string;
  rows: DrWaelManualPunch[];
  loaded: boolean;
  insight: DrWaelInsight | undefined;
  profile: ShiftProfile | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [suggestion] = useState(() => manualPunchSuggestion(days, today));
  const [type, setType] = useState<ManualPunchType>(suggestion.type);
  const [date, setDate] = useState(suggestion.date);
  const [time, setTime] = useState(() => {
    if (!suggestion.hint || employee.work_mode || isOutsideEngine(employee)) return '';
    const open = days.find((d) => d.date === suggestion.date);
    const at = suggestion.type === 'check_in' ? open?.scheduled_start : open?.scheduled_end;
    return at ? cairoTime(at) : '';
  });
  const [flipNextDay, setFlipNextDay] = useState(false);
  const [workOrder, setWorkOrder] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const shift = employee.week.find((d) => d.date === date && d.scheduled && !d.off);
  const flexible = Boolean(employee.work_mode) || isOutsideEngine(employee);
  const day = days.find((d) => d.date === date);
  const autoNextDay = manualPunchFallsNextDay({
    type,
    time,
    firstIn: day?.first_in || null,
    shiftStart: flexible ? null : shift?.start || null,
    shiftEnd: flexible ? null : shift?.end || null,
  });
  const nextDay = flipNextDay ? !autoNextDay : autoNextDay;
  const shiftTime = hhmm((type === 'check_in' ? shift?.start : shift?.end) || null);
  const summary = summarizeManualPunches(rows);
  const input = `rounded-lg px-2 py-1 text-xs ${IDLE}`;

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const result = await recordDrWaelManualPunch({
        staffId: employee.staff_id,
        date,
        type,
        time,
        nextDay,
        note,
        workOrder: type === 'check_out' && workOrder,
      });
      setSaved(
        `اتسجلت ${type === 'check_in' ? 'حضور' : 'انصراف'} ${time} · ${
          result.reason_kind === 'work_errand'
            ? 'خروج بسبب أوردر · من غير خصم من رصيد البصمات'
            : result.over_allowance
              ? `فوق السماح (رقم ${result.occurrence_no})`
              : `في السماح (${result.occurrence_no}/${result.allowance_limit})`
        }${result.day_status && result.day_status !== 'approved' ? ' · اليوم لسه محتاج قرار' : ''}`
      );
      setTime('');
      setNote('');
      setWorkOrder(false);
      setFlipNextDay(false);
      onSaved();
    } catch (e) {
      setError(manualPunchErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-gray-900 dark:text-slate-100">
          {employee.name} ·{' '}
          <span className={`text-[11px] ${MUTED}`}>{branchLabel(employee.branch)}</span>
        </span>
        <button type="button" onClick={onClose} className={`text-[11px] underline ${MUTED}`}>
          موظف تاني
        </button>
      </div>
      {loaded ? (
        <div className="flex flex-wrap gap-1">
          <Pill>يدوية {summary.total}</Pill>
          <Pill tone="green">محتسب {summary.counted}</Pill>
          <Pill tone={summary.notCounted ? 'amber' : 'gray'}>
            لسه مش محتسب {summary.notCounted}
          </Pill>
          <Pill>في السماح {summary.insideAllowance}</Pill>
          <Pill tone={summary.overAllowance ? 'red' : 'gray'}>
            فوق السماح {summary.overAllowance}
          </Pill>
          {summary.outsideCount ? <Pill>من غير عداد سماح {summary.outsideCount}</Pill> : null}
          {summary.penalized ? <Pill tone="red">اتخصم {summary.penalized}</Pill> : null}
        </div>
      ) : null}
      {suggestion.hint ? (
        <p className="flex items-center gap-1 text-[11px] font-bold text-violet-700 dark:text-violet-300">
          <Sparkles size={13} /> {suggestion.hint}
          {time ? ` · الساعة من ميعاد شيفته، غيّرها لو مختلفة` : ''}
        </p>
      ) : null}
      <ManualPunchFromMessage
        today={today}
        fallbackDate={date}
        shiftTimeFor={(targetDate, targetType) => {
          if (flexible) return null;
          const target = days.find((d) => d.date === targetDate);
          const at = targetType === 'check_out' ? target?.scheduled_end : target?.scheduled_start;
          if (at) return cairoTime(at);
          const week = employee.week.find((d) => d.date === targetDate && d.scheduled && !d.off);
          return (targetType === 'check_out' ? week?.end : week?.start) || null;
        }}
        onApply={(draft) => {
          if (draft.type) setType(draft.type);
          if (draft.date) setDate(draft.date);
          setTime(draft.time || '');
          setNote(draft.note);
          setWorkOrder(false);
          setFlipNextDay(false);
          setError(null);
          setSaved(null);
        }}
        fieldClass={input}
        buttonClass={IDLE}
        mutedClass={MUTED}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Chips<ManualPunchType>
          label="نوع البصمة"
          value={type}
          onChange={(nextType) => {
            setType(nextType);
            setWorkOrder(false);
          }}
          options={[
            ['check_in', 'حضور'],
            ['check_out', 'انصراف'],
          ]}
        />
        <label className="flex items-center gap-1 text-xs">
          يوم
          <input
            type="date"
            value={date}
            max={today}
            min={addDays(today, -40)}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className={input}
          />
        </label>
        <label className="flex items-center gap-1 text-xs">
          الساعة
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && time && !busy) void save();
            }}
            autoFocus
            aria-label="ساعة البصمة"
            className={input}
          />
        </label>
        {shiftTime !== '—' && !flexible ? (
          <button
            type="button"
            onClick={() => setTime(shiftTime)}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold ${IDLE}`}
          >
            ميعاد الشيفت {shiftTime}
          </button>
        ) : null}
        {date === today ? (
          <button
            type="button"
            onClick={() => setTime(cairoTime(new Date().toISOString()))}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold ${IDLE}`}
          >
            دلوقتي
          </button>
        ) : null}
      </div>
      {type === 'check_out' ? (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={workOrder}
            onChange={(event) => setWorkOrder(event.target.checked)}
          />
          خروج بسبب أوردر (من غير خصم من رصيد البصمات)
        </label>
      ) : null}
      {time ? (
        <label className="flex items-center gap-2 text-[11px]">
          <input
            type="checkbox"
            checked={nextDay}
            onChange={() => setFlipNextDay((value) => !value)}
          />
          الساعة دي صبح اليوم اللي بعده ({addDays(date, 1).slice(5)})
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="السبب (اختياري)"
          aria-label="سبب البصمة اليدوية"
          className={`min-w-0 flex-1 ${input}`}
        />
        <button
          type="button"
          disabled={busy || !time}
          onClick={() => void save()}
          className={`rounded-lg px-4 py-1.5 text-xs font-bold disabled:opacity-50 ${ACTIVE}`}
        >
          {busy ? 'جارٍ الحفظ…' : 'سجّل البصمة'}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{saved}</p>
      ) : null}
      {rows.length ? (
        <ul className="space-y-1">
          {rows.slice(0, 5).map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-1 text-[11px]">
              <span className="font-bold">
                {row.date.slice(5)} · {row.type === 'check_in' ? 'حضور' : 'انصراف'}{' '}
                {cairoTime(row.at)}
              </span>
              <Pill tone={row.counted ? 'green' : 'amber'}>
                {row.counted ? 'محتسب' : 'لسه مش محتسب'}
              </Pill>
              {row.reason_kind === 'work_errand' ? (
                <Pill>أوردر · بدون خصم من الرصيد</Pill>
              ) : null}
              {row.occurrence_no == null ? null : row.occurrence_no <=
                (row.allowance_limit ?? 2) ? (
                <Pill>في السماح</Pill>
              ) : (
                <Pill tone="red">{row.penalized ? 'فوق السماح · اتخصم' : 'فوق السماح'}</Pill>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <QuickShift
        employee={employee}
        today={today}
        insight={insight}
        profile={profile}
        onSaved={onSaved}
      />
    </div>
  );
}

// The shift as one decision: pick the hours and how long they last. Staff on the flexible schedule have no shift.
function QuickShift({
  employee,
  today,
  insight,
  profile,
  onSaved,
}: {
  employee: DrWaelEmployee;
  today: string;
  insight: DrWaelInsight | undefined;
  profile: ShiftProfile | undefined;
  onSaved: () => void;
}) {
  const current = employee.week.find((d) => d.date === today && d.scheduled && !d.off);
  const suggestion = insight?.shift || null;
  const [start, setStart] = useState(suggestion?.start || '');
  const [end, setEnd] = useState(suggestion?.end || '');
  const [from, setFrom] = useState(suggestion?.since || today);
  const [done, setDone] = useState<string | null>(null);
  const input = `rounded-lg px-2 py-1 text-xs ${IDLE}`;
  if (employee.work_mode || isOutsideEngine(employee))
    return (
      <p className={`border-t pt-2 text-[11px] dark:border-slate-700 ${MUTED}`}>
        على الجدول المرن: بيتحسب من أول لآخر بصمة، من غير شيفت محدد.
      </p>
    );
  const presets = (profile?.known || [])
    .filter(
      (shift, i, all) => all.findIndex((x) => x.start === shift.start && x.end === shift.end) === i
    )
    .slice(0, 3);
  return (
    <div className="space-y-2 border-t pt-2 dark:border-slate-700">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold">
          الشيفت{current ? ` دلوقتي ${hhmm(current.start)}–${hhmm(current.end)}` : ''}
        </span>
        {presets.map((shift) => (
          <button
            key={`${shift.start}-${shift.end}`}
            type="button"
            dir="ltr"
            onClick={() => {
              setStart(shift.start);
              setEnd(shift.end);
            }}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold ${IDLE}`}
          >
            {shift.start}–{shift.end}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1">
          من الساعة
          <input
            type="time"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className={input}
          />
        </label>
        <label className="flex items-center gap-1">
          لحد
          <input
            type="time"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={input}
          />
        </label>
        <label className="flex items-center gap-1">
          ابتداءً من يوم
          <input
            type="date"
            value={from}
            min={addDays(today, -40)}
            max={addDays(today, 60)}
            onChange={(e) => e.target.value && setFrom(e.target.value)}
            className={input}
          />
        </label>
      </div>
      {start && end && start !== end ? (
        <ShiftScopePicker
          key={`${start}-${end}-${from}`}
          staffId={employee.staff_id}
          start={start}
          end={end}
          date={from}
          firstDate={from}
          label={`غيّر الشيفت لـ ${start}–${end}`}
          note="قرار سريع من البصمات اليدوية"
          onApplied={(text) => {
            setDone(text);
            onSaved();
          }}
        />
      ) : null}
      {done ? (
        <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{done}</p>
      ) : null}
    </div>
  );
}

// Quick edit from what the fingerprints say: the shift (permanent from a date, one day, or a period) and
// the branch (move with the device, or mark as inventory staff who punch wherever they count).
function SmartEditor({
  employee,
  insight,
  today,
  branches,
  timeOff,
  ledger,
  credit,
  staffCredit,
  profile,
  focusDate,
  onSaved,
}: {
  employee: DrWaelEmployee;
  focusDate: string | null;
  insight: DrWaelInsight | undefined;
  today: string;
  branches: string[];
  timeOff: DrWaelTimeOff[];
  ledger: DrWaelCreditLedger | null;
  credit: DrWaelCreditRow | undefined;
  staffCredit: DrWaelStaffCredit | null;
  profile: ShiftProfile | undefined;
  onSaved: () => void;
}) {
  const suggestion = insight?.shift || null;
  const current = employee.week.find((d) => d.date === today && d.scheduled && !d.off);
  const [origin, setOrigin] = useState<ShiftOrigin | null>(null);
  const [start, setStart] = useState(
    suggestion?.start || hhmm(current?.start || null).replace('—', '')
  );
  const [end, setEnd] = useState(suggestion?.end || hhmm(current?.end || null).replace('—', ''));
  const firstDay = focusDate || today;
  const [mode, setMode] = useState<DrWaelShiftMode>('day');
  const [from, setFrom] = useState(firstDay);
  const [to, setTo] = useState(addDays(firstDay, 6));
  // Permanent starts where the punches changed; a day or a period starts from the day he is looking at.
  const chooseMode = (next: DrWaelShiftMode) => {
    setMode(next);
    setFrom(next === 'permanent' ? suggestion?.since || firstDay : firstDay);
    if (next === 'period') setTo(addDays(firstDay, 6));
  };
  const [days, setDays] = useState<string[]>(() => {
    const working = workingWeekDays(employee.week);
    return working.length ? working : WEEK_DAYS;
  });
  const [moveTo, setMoveTo] = useState(insight?.branch_suggestion || employee.branch);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);

  const run = async (key: string, action: () => Promise<string>) => {
    setBusy(key);
    setMessage(null);
    try {
      setMessage({ tone: 'green', text: await action() });
      onSaved();
    } catch (e) {
      const text = e instanceof Error ? e.message : '';
      setMessage({
        tone: 'red',
        text: text.includes('not_authorized')
          ? 'مفيش صلاحية'
          : text.includes('period')
            ? 'الفترة لازم تكون من يوم لحد 62 يوم'
            : text.includes('18_hours')
              ? 'الشيفت أطول من 18 ساعة'
              : 'ماتسجلش، راجع البيانات وحاول تاني',
      });
    } finally {
      setBusy(null);
    }
  };

  const saveShift = () =>
    run('shift', async () => {
      const result = await applyDrWaelShiftChange({
        staffId: employee.staff_id,
        start,
        end,
        mode,
        from,
        to: mode === 'period' ? to : null,
        days: mode === 'day' ? null : days,
        origin,
      });
      return `اتسجل الميعاد · اتعاد حساب ${result.days_rebuilt} يوم${result.days_kept_manager_approved ? ` · ${result.days_kept_manager_approved} يوم معتمد من مدير ماتغيرش` : ''}`;
    });

  const device = Object.entries(insight?.device_branches || {}).sort((a, b) => b[1] - a[1]);
  const input = `rounded-lg px-2 py-1 text-xs ${IDLE}`;
  return (
    <div className="space-y-4 text-sm text-gray-800 dark:text-slate-200">
      <div>
        <SheetTitle className="text-lg font-bold text-gray-900 dark:text-slate-100">
          {employee.name}
        </SheetTitle>
        <p className={`text-xs ${MUTED}`}>
          {employee.branch} · {roleTag(employee).label}
        </p>
      </div>
      {message ? (
        <div
          role="status"
          className={`rounded-xl px-3 py-2 text-xs font-bold ${TONES[message.tone]}`}
        >
          {message.text}
        </div>
      ) : null}

      {staffCredit ? (
        <StaffCreditCard
          employee={employee}
          row={staffCredit.rows.find((row) => row.staff_id === employee.staff_id)}
          credit={staffCredit}
          onSaved={onSaved}
        />
      ) : null}
      {ledger && credit ? <CreditCard row={credit} ledger={ledger} /> : null}
      {profile && !employee.work_mode ? (
        <ShiftUnderstanding employee={employee} profile={profile} onSaved={onSaved} />
      ) : null}

      <section className={`${CARD} space-y-3 p-3`}>
        <h3 className="flex items-center gap-1 font-bold text-gray-900 dark:text-slate-100">
          <Clock size={15} /> تعديل الشيفت
        </h3>
        {profile?.known.length ? (
          <div className="space-y-1">
            <div className={`text-[11px] ${MUTED}`}>شيفتاته المعروفة (اضغط تتملى تحت)</div>
            <div className="flex flex-wrap gap-1">
              {profile.known.map((shift) => (
                <button
                  key={`${shift.start}-${shift.end}`}
                  type="button"
                  aria-pressed={start === shift.start && end === shift.end}
                  onClick={() => {
                    setStart(shift.start);
                    setEnd(shift.end);
                  }}
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold ${start === shift.start && end === shift.end ? ACTIVE : IDLE}`}
                >
                  {shift.start}–{shift.end} · {shift.days} يوم
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {suggestion ? (
          <div className={`rounded-xl px-3 py-2 text-xs ${TONES.amber}`}>
            البصمة بتقول إنه بيشتغل{' '}
            <b>
              {suggestion.start}–{suggestion.end}
            </b>{' '}
            من {suggestion.since} ({suggestion.days} يوم) بدل الجدول المسجل.
            <ul className="mt-1 space-y-0.5 opacity-90">
              {suggestion.sample.slice(0, 4).map((day) => (
                <li key={day.date}>
                  {day.date}: {cairoTime(day.first_in)} ← {cairoTime(day.last_out)}
                  {day.scheduled_start
                    ? ` (الجدول ${hhmm(day.scheduled_start)}–${hhmm(day.scheduled_end)})`
                    : ' (مالوش جدول)'}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className={`text-xs ${MUTED}`}>مفيش اختلاف واضح بين البصمة والجدول؛ تقدر تعدل يدوي.</p>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            من
            <input
              type="time"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className={input}
            />
          </label>
          <label className="flex items-center gap-1">
            لحد
            <input
              type="time"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className={input}
            />
          </label>
        </div>
        <Chips<DrWaelShiftMode>
          label="مدة التعديل"
          value={mode}
          onChange={chooseMode}
          options={[
            ['day', 'يوم واحد بس'],
            ['period', 'فترة من… لحد…'],
            ['permanent', 'باستمرار'],
          ]}
        />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            {mode === 'day' ? 'اليوم' : 'من يوم'}
            <input
              type="date"
              value={from}
              min={addDays(today, -40)}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
              className={input}
            />
          </label>
          {mode === 'period' ? (
            <label className="flex items-center gap-1">
              لحد يوم
              <input
                type="date"
                value={to}
                min={from}
                max={addDays(from, 62)}
                onChange={(e) => e.target.value && setTo(e.target.value)}
                className={input}
              />
            </label>
          ) : null}
        </div>
        {mode !== 'day' ? (
          <div className="space-y-1">
            <div className={`text-[11px] ${MUTED}`}>
              الأيام اللي هتاخد الميعاد الجديد (الباقي يفضل زي ما هو)
            </div>
            <div className="flex flex-wrap gap-1">
              {WEEK_DAYS.map((day) => {
                const on = days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setDays((list) => (on ? list.filter((d) => d !== day) : [...list, day]))
                    }
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold ${on ? ACTIVE : IDLE}`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <p className={`text-[11px] ${MUTED}`}>
          الأيام اللي فاتت في المدة دي بيتعاد حسابها تلقائي؛ اليوم اللي اعتمده مدير بيفضل زي ما هو.
          {mode === 'period' ? ` هيتعدل ${datesInPeriod(from, to, days)} يوم في الفترة.` : ''}
          {mode === 'permanent'
            ? ' الميعاد ده هيفضل ماشي لحد ما تغيره، وممكن يغيّر التصنيف والمرتب.'
            : ''}
        </p>
        <OriginChips value={origin} onChange={setOrigin} />
        <button
          type="button"
          disabled={
            Boolean(busy) ||
            !origin ||
            !start ||
            !end ||
            start === end ||
            (mode !== 'day' && !days.length) ||
            (mode === 'period' && (to < from || datesInPeriod(from, to, null) > 63))
          }
          onClick={() => void saveShift()}
          className={`w-full rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-50 ${ACTIVE}`}
        >
          {busy === 'shift' ? 'جارٍ الحفظ…' : 'اعتمد الميعاد'}
        </button>
      </section>

      <section className={`${CARD} space-y-3 p-3`}>
        <h3 className="flex items-center gap-1 font-bold text-gray-900 dark:text-slate-100">
          <Users size={15} /> الفرع حسب جهاز البصمة
        </h3>
        <div className="flex flex-wrap gap-1 text-[11px]">
          {device.length ? (
            device.map(([name, count]) => (
              <Pill key={name} tone={name === employee.branch ? 'green' : 'blue'}>
                {name}: {count} يوم
              </Pill>
            ))
          ) : (
            <span className={MUTED}>مفيش بصمات على الأجهزة آخر أسبوعين</span>
          )}
          {insight?.today_branch ? (
            <Pill tone="violet">النهارده: {insight.today_branch}</Pill>
          ) : null}
        </div>
        <label className="flex items-center justify-between gap-2 text-xs">
          <span>
            <b>بيجرد الفروع</b>
            <span className={`block text-[11px] ${MUTED}`}>
              يبصم في أي فرع من غير ما يتقترح نقله (زي فريق المخزن)
            </span>
          </span>
          <input
            type="checkbox"
            checked={Boolean(insight?.roaming ?? employee.roaming)}
            disabled={Boolean(busy)}
            onChange={(e) => {
              const next = e.target.checked;
              void run('roaming', async () => {
                await setDrWaelRoaming(employee.staff_id, next);
                return next ? 'اتسجل إنه بيجرد الفروع' : 'اتشال من فريق الجرد';
              });
            }}
            className="h-4 w-4 accent-violet-600"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={moveTo}
            onChange={(e) => setMoveTo(e.target.value)}
            className={input}
            aria-label="الفرع"
          >
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={Boolean(busy) || moveTo === employee.branch}
            onClick={() =>
              void run('branch', async () => {
                await applyDrWaelBranchChange(employee.staff_id, moveTo);
                return `اتنقل لـ ${moveTo} (والحساب بتاعه كمان)`;
              })
            }
            className={`rounded-lg px-3 py-1.5 font-bold disabled:opacity-50 ${ACTIVE}`}
          >
            {busy === 'branch' ? 'جارٍ النقل…' : 'انقل للفرع'}
          </button>
        </div>
      </section>

      <WorkModePanel employee={employee} onSaved={onSaved} />
      <LeaveArchivePanel employee={employee} today={today} timeOff={timeOff} onSaved={onSaved} />
    </div>
  );
}

const WORK_MODE_HINTS: Record<DrWaelWorkMode, string> = {
  regular: 'شيفت ثابت؛ اليوم اللي مايبصمش فيه بيتحسب غياب.',
  part_time:
    'بيتحاسب على الأيام والساعات اللي حضرها فعلًا؛ اليوم اللي مايجيش فيه مش غياب ومش معلق.',
  joker: 'زي البارت تايم بالساعات الفعلية، وبصمته بتتحسب في أي فرع.',
};

// «نظام الشغل»: regular schedule, part-time or joker (both paid by actual hours).
function WorkModePanel({ employee, onSaved }: { employee: DrWaelEmployee; onSaved: () => void }) {
  const [mode, setMode] = useState<DrWaelWorkMode | null>(employeeWorkMode(employee));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const choose = async (next: DrWaelWorkMode) => {
    if (next === mode || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await setDrWaelWorkMode(employee.staff_id, next);
      setMode(next);
      setMessage({
        tone: 'green',
        text: `بقى ${WORK_MODE_LABELS[next]} · اتعاد حساب ${result.days_rebuilt} يوم من أول الشهر`,
      });
      onSaved();
    } catch (e) {
      const text = e instanceof Error ? e.message : '';
      setMessage({
        tone: 'red',
        text: text.includes('not_authorized') ? 'مفيش صلاحية' : 'ماتسجلش، حاول تاني',
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={`${CARD} space-y-2 p-3`}>
      <h3 className="flex items-center gap-1 font-bold text-gray-900 dark:text-slate-100">
        <Clock size={15} /> نظام الشغل
      </h3>
      {message ? (
        <div
          role="status"
          className={`rounded-xl px-3 py-2 text-xs font-bold ${TONES[message.tone]}`}
        >
          {message.text}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(WORK_MODE_LABELS) as DrWaelWorkMode[]).map((value) => (
          <button
            key={value}
            type="button"
            disabled={busy}
            aria-pressed={mode === value}
            onClick={() => void choose(value)}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-50 ${mode === value ? ACTIVE : IDLE}`}
          >
            {WORK_MODE_LABELS[value]}
          </button>
        ))}
      </div>
      <p className={`text-[11px] ${MUTED}`}>
        {mode ? WORK_MODE_HINTS[mode] : 'مسجل بساعات مرنة (بالساعات الفعلية) من مكان تاني.'}
      </p>
    </section>
  );
}

const LEAVE_KINDS: Array<[DrWaelLeaveKind, string]> = [
  ['approved_absence', 'إجازة بإذن الإدارة'],
  ['annual_leave', 'اعتيادية'],
  ['sick_leave', 'مرضي'],
  ['exceptional_leave', 'استثنائية'],
];
const SEPARATION_KINDS: Array<[DrWaelSeparationKind, string]> = [
  ['resignation', 'استقالة'],
  ['termination', 'إنهاء خدمة'],
  ['contract_end', 'انتهاء عقد'],
  ['other', 'سبب آخر'],
];

function leaveError(text: string): string {
  if (text.includes('cannot_end_viewer')) return 'ماينفعش تعمل ترك عمل لحد من مديري الصفحة';
  if (text.includes('already_undone')) return 'القرار ده اترجع فيه بالفعل';
  if (text.includes('undo_too_late'))
    return 'عدى أكتر من 30 يوم؛ الرجوع في القرار بقى من الموارد البشرية';
  if (text.includes('undo_not_available')) return 'القرار ده قديم؛ الرجوع فيه من الموارد البشرية';
  if (text.includes('other_lifecycle_change_exists'))
    return 'فيه قرار تاني متسجل للموظف ده؛ راجعه من الموارد البشرية';
  if (text.includes('payroll_finalized'))
    return 'مرتبات الشهر ده اتقفلت؛ الرجوع في القرار من الموارد البشرية';
  if (text.includes('later_lifecycle_change_exists'))
    return 'فيه قرار متسجل للموظف ده بعد اليوم ده؛ راجعه من الموارد البشرية';
  if (text.includes('invalid_return_day')) return 'يوم الرجوع لازم يكون بعد آخر يوم شغل، ومن آخر شهرين لحد النهارده';
  if (text.includes('invalid_last_day')) return 'آخر يوم لازم يكون من آخر 4 شهور لحد شهرين قدام';
  if (text.includes('requester_cannot_approve_own'))
    return 'لازم المدير التاني هو اللي يعتمد الأرشفة';
  if (text.includes('not_authorized')) return 'مفيش صلاحية';
  if (text.includes('pending_staff_lifecycle_change_already_exists'))
    return 'فيه طلب أرشفة مفتوح للموظف ده بالفعل';
  if (text.includes('annual_leave_cancel_and_reenter'))
    return 'الإجازة الاعتيادية ماتتقصرش من هنا؛ الغيها من الإجازات واعمل واحدة بالمدة الصح';
  if (text.includes('annual_leave_monthly_cap'))
    return 'الإجازة السنوية بحد أقصى 7 أيام في الدورة الواحدة (26 لـ25)';
  if (text.includes('annual_leave_insufficient_balance')) return 'رصيد الإجازة السنوية مايكفيش';
  if (text.includes('preflight_blocked'))
    return 'سياسة الإجازات رفضت الطلب (غالبًا الرصيد مايكفيش)';
  if (text.includes('out_of_range')) return 'التاريخ بعيد قوي؛ الفترة لحد 3 شهور ومن آخر 40 يوم';
  return 'ماتسجلش، راجع البيانات وحاول تاني';
}

// Before «ترك عمل» runs: what closes, and what stays open for someone to finish.
function EndEmploymentConfirm({
  staffId,
  name,
  lastDay,
  kindLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  staffId: string;
  name: string;
  lastDay: string;
  kindLabel: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [preview, setPreview] = useState<EndEmploymentPreview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setPreview(null);
    setFailed(false);
    previewEndEmployment(staffId, lastDay)
      .then((row) => live && setPreview(row))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [staffId, lastDay]);
  const left = preview ? endEmploymentLeftLines(preview) : [];
  return (
    <div
      role="alertdialog"
      aria-label={`تأكيد ترك عمل ${name}`}
      className={`${CARD} space-y-2 p-3 text-xs`}
    >
      <p className="font-bold text-gray-900 dark:text-slate-100">
        {name}: {kindLabel}، آخر يوم {lastDay}
      </p>
      {failed ? <p className={MUTED}>مقدرتش أجيب التفاصيل، بس القرار ينفع يتنفذ.</p> : null}
      {!preview && !failed ? <p className={MUTED}>بجيب التفاصيل…</p> : null}
      {preview ? (
        <>
          {preview.already ? (
            <p className="font-bold">القرار ده متسجل قبل كده بنفس آخر يوم، ومش هيتغير حاجة.</p>
          ) : null}
          <p className={MUTED}>آخر بصمة: {preview.last_punch_day ?? 'مفيش'}</p>
          <div>
            <p className="font-bold">هيحصل:</p>
            <ul className="list-inside list-disc">
              <li>
                {preview.days_to_close
                  ? `${preview.days_to_close} يوم فاضي بعد آخر يوم هيتقفل «خارج الخدمة» من غير خصم`
                  : 'مفيش أيام فاضية بعد آخر يوم تتقفل'}
              </li>
              <li>
                {preview.closes_now
                  ? 'هيتشال من الحضور والجدول دلوقتي'
                  : 'هيفضل في الحضور لحد آخر يوم، وبعده يتشال'}
                {preview.logins_open
                  ? preview.closes_now
                    ? '، والدخول على التطبيق هيتقفل'
                    : '، والدخول على التطبيق يتقفل معاه'
                  : ''}
              </li>
              <li>حضوره ومرتبه لحد آخر يوم بيفضلوا في مرتبات الشهر</li>
            </ul>
          </div>
          <div>
            <p className="font-bold">هيفضل مفتوح:</p>
            {left.length ? (
              <ul className="list-inside list-disc">
                {left.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className={MUTED}>مفيش حاجة</p>
            )}
          </div>
        </>
      ) : null}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || (!preview && !failed)}
          onClick={onConfirm}
          className="flex-1 rounded-xl bg-rose-600 px-3 py-2 font-bold text-white disabled:opacity-50"
        >
          {busy ? 'جارٍ الحفظ…' : 'تأكيد ترك العمل'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className={`rounded-xl px-3 py-2 font-bold ${IDLE}`}
        >
          رجوع
        </button>
      </div>
    </div>
  );
}

// The last decisions, what each still has open, and taking one back.
function RecentEndEmploymentsPanel({
  data,
  inBranch,
  onSaved,
}: {
  data: Data;
  inBranch: (branch: string) => boolean;
  onSaved: () => void;
}) {
  const [rows, setRows] = useState<RecentEndEmployment[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const [returning, setReturning] = useState<string | null>(null);
  const [returnFrom, setReturnFrom] = useState('');
  const [openLogin, setOpenLogin] = useState(true);
  useEffect(() => {
    let live = true;
    listRecentEndEmployments()
      .then((list) => live && setRows(list))
      .catch(() => live && setRows([]));
    return () => {
      live = false;
    };
  }, [data]);
  const shown = rows.filter((row) => inBranch(row.branch));
  if (!shown.length && !message) return null;
  const today = cairoDayOf(new Date().toISOString()) ?? '';
  const dayAfter = (day: string) => {
    const d = new Date(day + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  };
  const startReturn = (row: RecentEndEmployment) => {
    setAsking(null);
    setReturning(row.change_id);
    setReturnFrom(row.returned_from || today);
    setOpenLogin(true);
  };
  const back = async (row: RecentEndEmployment) => {
    setBusy(row.change_id);
    setMessage(null);
    try {
      setMessage({
        tone: 'green',
        text: returnToWorkText(row.name, await returnToWork(row.staff_id, returnFrom, openLogin)),
      });
      setReturning(null);
      onSaved();
    } catch (e) {
      setMessage({ tone: 'red', text: leaveError(e instanceof Error ? e.message : '') });
    } finally {
      setBusy(null);
    }
  };
  const undo = async (row: RecentEndEmployment) => {
    setBusy(row.change_id);
    setMessage(null);
    try {
      setMessage({
        tone: 'green',
        text: undoEndEmploymentText(row.name, await undoEndEmployment(row.change_id)),
      });
      setAsking(null);
      onSaved();
    } catch (e) {
      setMessage({ tone: 'red', text: leaveError(e instanceof Error ? e.message : '') });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Section title="قرارات ترك العمل" subtitle="آخر 45 يوم · اللي لسه مفتوح لكل قرار">
      {message ? (
        <div
          role="status"
          className={`mb-2 rounded-xl px-3 py-2 text-xs font-bold ${TONES[message.tone]}`}
        >
          {message.text}
        </div>
      ) : null}
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((row) => {
          const left = endEmploymentLeftLines(row);
          return (
            <div key={row.change_id} className={`${CARD} space-y-2 p-3 text-xs`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-gray-900 dark:text-slate-100">{row.name}</span>
                <span className={`text-[11px] ${MUTED}`}>{row.branch}</span>
              </div>
              <p className={MUTED}>
                {SEPARATION_KINDS.find(([value]) => value === row.kind)?.[1] ?? ''} · آخر يوم{' '}
                {row.last_day}
                {row.days_closed ? ` · اتقفل ${row.days_closed} يوم` : ''}
              </p>
              {row.returned_from ? (
                <p className="font-bold text-emerald-700 dark:text-emerald-300">
                  رجع للشغل من {row.returned_from}
                </p>
              ) : null}
              {left.length ? (
                <ul className="list-inside list-disc">
                  {left.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p className={MUTED}>مفيش حاجة مفتوحة</p>
              )}
              {!row.can_undo ? (
                row.can_return ? null : (
                  <p className={`text-[11px] ${MUTED}`}>الرجوع في القرار ده من الموارد البشرية</p>
                )
              ) : asking === row.change_id ? (
                <div className="space-y-1">
                  <p>
                    هيرجع زي ما كان قبل القرار والأيام اللي اتقفلت هترجع. الدخول على التطبيق مش
                    هيتفتح لوحده.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void undo(row)}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white disabled:opacity-50"
                    >
                      {busy === row.change_id ? 'جارٍ الحفظ…' : 'تأكيد الرجوع'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => setAsking(null)}
                      className={`rounded-lg px-3 py-1.5 font-bold ${IDLE}`}
                    >
                      لأ
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => setAsking(row.change_id)}
                  className={`rounded-lg px-3 py-1.5 font-bold ${IDLE}`}
                >
                  رجوع في القرار
                </button>
              )}
              {!row.can_return ? null : returning === row.change_id ? (
                <div className="space-y-2">
                  <label className="flex items-center gap-2">
                    <span>راجع من يوم</span>
                    <input
                      type="date"
                      value={returnFrom}
                      min={dayAfter(row.last_day)}
                      max={today}
                      onChange={(e) => setReturnFrom(e.target.value)}
                      className="rounded-lg border px-2 py-1 text-xs text-gray-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={openLogin}
                      onChange={(e) => setOpenLogin(e.target.checked)}
                    />
                    <span>افتح دخوله على التطبيق كمان</span>
                  </label>
                  <p className={MUTED}>
                    {row.returned_from
                      ? 'يوم الرجوع هيتغير لليوم ده، وبصماته من اليوم ده هتتحسب له.'
                      : 'هيرجع نشط من اليوم ده، وبصماته من اليوم ده هتتحسب له.'}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busy) || !returnFrom}
                      onClick={() => void back(row)}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white disabled:opacity-50"
                    >
                      {busy === row.change_id
                        ? 'جارٍ الحفظ…'
                        : row.returned_from
                          ? 'تأكيد يوم الرجوع'
                          : 'تأكيد الرجوع للشغل'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => setReturning(null)}
                      className={`rounded-lg px-3 py-1.5 font-bold ${IDLE}`}
                    >
                      لأ
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => startReturn(row)}
                  className={`rounded-lg px-3 py-1.5 font-bold ${IDLE}`}
                >
                  {row.returned_from ? 'غيّر يوم الرجوع' : 'رجع للشغل'}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

// Leave for a period, «رجع للشغل» on a running leave, and «ترك عمل» in one tap (an old two-step archive request
// still shows here to approve or cancel).
function LeaveArchivePanel({
  employee,
  today,
  timeOff,
  onSaved,
}: {
  employee: DrWaelEmployee;
  today: string;
  timeOff: DrWaelTimeOff[];
  onSaved: () => void;
}) {
  const running = runningLeaves(timeOff, employee.staff_id, today);
  const [returnDate, setReturnDate] = useState(today);
  const [kind, setKind] = useState<DrWaelLeaveKind>('approved_absence');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 6));
  const [reason, setReason] = useState('');
  const [lastDay, setLastDay] = useState(() => {
    const last = employee.last_punch ? cairoDayOf(employee.last_punch) : null;
    return last && last < today ? last : today;
  });
  const [separation, setSeparation] = useState<DrWaelSeparationKind>('resignation');
  const [archiveReason, setArchiveReason] = useState('');
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [pending, setPending] = useState<PendingStaffLifecycleChangeV2[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);

  const loadPending = useCallback(async () => {
    try {
      const rows = await listPendingStaffLifecycleChangesV2();
      setPending(rows.filter((row) => row.staff_id === employee.staff_id));
    } catch {
      setPending([]);
    }
  }, [employee.staff_id]);
  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  const run = async (key: string, action: () => Promise<string>) => {
    setBusy(key);
    setMessage(null);
    try {
      setMessage({ tone: 'green', text: await action() });
      onSaved();
      void loadPending();
    } catch (e) {
      setMessage({ tone: 'red', text: leaveError(e instanceof Error ? e.message : '') });
    } finally {
      setBusy(null);
    }
  };

  const input = `rounded-lg px-2 py-1 text-xs ${IDLE}`;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  return (
    <section className={`${CARD} space-y-3 p-3`}>
      <h3 className="flex items-center gap-1 font-bold text-gray-900 dark:text-slate-100">
        <CalendarDays size={15} /> إجازة أو ترك عمل
      </h3>
      {message ? (
        <div
          role="status"
          className={`rounded-xl px-3 py-2 text-xs font-bold ${TONES[message.tone]}`}
        >
          {message.text}
        </div>
      ) : null}

      {running.map((leave) => (
        <div key={leave.id} className={`space-y-2 rounded-xl px-3 py-2 text-xs ${TONES.blue}`}>
          <div>
            <b>{leave.label || TIME_OFF_KINDS[leave.kind] || leave.kind}</b> من {leave.start_date}{' '}
            {isOpenEnded(leave.end_date) ? 'ولسه مفتوحة (لحد ما يرجع)' : `لحد ${leave.end_date}`}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              رجع للشغل يوم
              <input
                type="date"
                value={returnDate}
                min={addDays(today, -40)}
                onChange={(e) => e.target.value && setReturnDate(e.target.value)}
                className={input}
              />
            </label>
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() =>
                void run(`end:${leave.id}`, async () => {
                  const result = await endDrWaelLeave(leave.id, returnDate);
                  return result.cancelled
                    ? 'الإجازة اتلغت (رجع قبل ما تبدأ)'
                    : `الإجازة خلصت يوم ${addDays(returnDate, -1)} · اتعاد حساب ${result.days_rebuilt} يوم من البصمات`;
                })
              }
              className={`rounded-lg px-3 py-1.5 font-bold disabled:opacity-50 ${ACTIVE}`}
            >
              {busy === `end:${leave.id}` ? 'جارٍ الحفظ…' : 'إنهاء الإجازة'}
            </button>
          </div>
        </div>
      ))}

      <div className="space-y-2">
        <div className="text-xs font-bold">إجازة لفترة</div>
        <Chips<DrWaelLeaveKind>
          label="النوع"
          value={kind}
          onChange={setKind}
          options={LEAVE_KINDS}
        />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            من
            <input
              type="date"
              value={from}
              min={addDays(today, -40)}
              onChange={(e) => {
                const next = e.target.value;
                if (!next) return;
                setFrom(next);
                if (to < next) setTo(next);
              }}
              className={input}
            />
          </label>
          <label className="flex items-center gap-1">
            لحد
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => e.target.value && setTo(e.target.value)}
              className={input}
            />
          </label>
          <span className={MUTED}>{days > 0 ? `${days} يوم` : ''}</span>
        </div>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="السبب (اختياري)"
          className={`w-full ${input}`}
        />
        <button
          type="button"
          disabled={Boolean(busy) || !from || !to || to < from || days > 93}
          onClick={() =>
            void run('leave', async () => {
              await setDrWaelLeave({ staffId: employee.staff_id, kind, from, to, reason });
              return `اتسجلت ${LEAVE_KINDS.find(([k]) => k === kind)?.[1] || 'الإجازة'} من ${from} لحد ${to}`;
            })
          }
          className={`w-full rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-50 ${ACTIVE}`}
        >
          {busy === 'leave' ? 'جارٍ الحفظ…' : 'سجّل الإجازة'}
        </button>
      </div>

      <div className="space-y-2 border-t border-gray-100 pt-3 dark:border-slate-800">
        <div className="flex items-center gap-1 text-xs font-bold">
          <Archive size={14} /> ترك عمل
        </div>
        {pending.length ? (
          pending.map((row) => (
            <div key={row.id} className={`space-y-2 rounded-xl px-3 py-2 text-xs ${TONES.amber}`}>
              <div>
                طلب أرشفة — آخر يوم شغل {row.last_working_date || row.effective_from}
                {row.requested_by_name ? ` · طلبه ${row.requested_by_name}` : ''}
                <span className="block opacity-80">{row.reason}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void run('approve', async () => {
                      await decideStaffLifecycleChangeV2(row.id, 'approve');
                      return 'اتعتمدت الأرشفة';
                    })
                  }
                  className={`rounded-lg px-3 py-1.5 font-bold disabled:opacity-50 ${ACTIVE}`}
                >
                  اعتمد الأرشفة
                </button>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void run('cancel', async () => {
                      await decideStaffLifecycleChangeV2(row.id, 'cancel', 'اتلغى من بصمات د وائل');
                      return 'اتلغى طلب الأرشفة';
                    })
                  }
                  className={`rounded-lg px-3 py-1.5 font-bold disabled:opacity-50 ${IDLE}`}
                >
                  الغِ الطلب
                </button>
              </div>
            </div>
          ))
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1">
                آخر يوم شغل
                <input
                  type="date"
                  value={lastDay}
                  min={addDays(today, -120)}
                  max={addDays(today, 60)}
                  onChange={(e) => e.target.value && setLastDay(e.target.value)}
                  className={input}
                />
              </label>
              <select
                value={separation}
                onChange={(e) => setSeparation(e.target.value as DrWaelSeparationKind)}
                className={input}
                aria-label="سبب الخروج"
              >
                {SEPARATION_KINDS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <input
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
              placeholder="ملاحظة (اختياري)"
              className={`w-full ${input}`}
            />
            <p className={`text-[11px] ${MUTED}`}>
              بيتنفذ على طول: الحضور والمرتب لحد آخر يوم بيفضلوا ويظهروا في مرتبات الشهر، والأيام
              الفاضية بعده بتتقفل «خارج الخدمة» من غير خصم ومش هتظهر معلقة تاني.
              {employee.last_punch ? ` آخر بصمة: ${cairoDayOf(employee.last_punch)}.` : ''}
            </p>
            {confirmingEnd ? (
              <EndEmploymentConfirm
                staffId={employee.staff_id}
                name={employee.name}
                lastDay={lastDay}
                kindLabel={SEPARATION_KINDS.find(([value]) => value === separation)?.[1] ?? ''}
                busy={busy === 'archive'}
                onCancel={() => setConfirmingEnd(false)}
                onConfirm={() => {
                  void run('archive', async () => {
                    const result = await endDrWaelEmployment({
                      staffId: employee.staff_id,
                      lastDay,
                      kind: separation,
                      note: archiveReason.trim() || null,
                    });
                    setConfirmingEnd(false);
                    return endEmploymentResultText(employee.name, result);
                  });
                }}
              />
            ) : (
              <button
                type="button"
                disabled={Boolean(busy) || !lastDay}
                onClick={() => setConfirmingEnd(true)}
                className="w-full rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                ترك عمل
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function SmartAlerts({
  employees,
  insights,
  onSmart,
}: {
  employees: DrWaelEmployee[];
  insights: Map<string, DrWaelInsight>;
  onSmart: (employee: DrWaelEmployee) => void;
}) {
  const list = employees.filter((e) => {
    const insight = insights.get(e.staff_id);
    return insight?.shift || insight?.branch_suggestion;
  });
  if (!list.length) return null;
  return (
    <Section
      title="تنبيهات البصمة الذكية"
      subtitle="موظفين بيبصموا في ميعاد أو فرع غير المسجل · آخر أسبوعين"
    >
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {list.map((employee) => {
          const insight = insights.get(employee.staff_id);
          return (
            <button
              key={employee.staff_id}
              type="button"
              onClick={() => onSmart(employee)}
              className={`${CARD} border p-3 text-right transition hover:shadow-md ${insightRing(insight)}`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-gray-900 dark:text-slate-100">{employee.name}</span>
                <span className={`text-[11px] ${MUTED}`}>{employee.branch}</span>
              </div>
              {insightFlags(insight)}
              <div className="mt-2 text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                {insight?.shift ? 'اعتمد الميعاد الجديد ←' : 'انقله للفرع ←'}
              </div>
            </button>
          );
        })}
      </div>
    </Section>
  );
}

// «موظفين مش بيحضروا»: «موقوف» or no punch for 5 days and more — close with «ترك عمل» (last day = last punch)
// or open the card to set a leave, part-time or joker.
function IdleStaffPanel({
  data,
  employees,
  onSmart,
  onSaved,
}: {
  data: Data;
  employees: DrWaelEmployee[];
  onSmart: (employee: DrWaelEmployee) => void;
  onSaved: () => void;
}) {
  const rows = idleEmployees(employees, data.time_off, data.today);
  const [kind, setKind] = useState<DrWaelSeparationKind>('resignation');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  if (!rows.length && !message) return null;
  const kindLabel = SEPARATION_KINDS.find(([value]) => value === kind)?.[1] || '';
  const end = async (employee: DrWaelEmployee, lastDay: string) => {
    setBusy(employee.staff_id);
    setMessage(null);
    try {
      const result = await endDrWaelEmployment({
        staffId: employee.staff_id,
        lastDay,
        kind,
      });
      setMessage({ tone: 'green', text: endEmploymentResultText(employee.name, result) });
      setConfirming(null);
      onSaved();
    } catch (e) {
      setMessage({ tone: 'red', text: leaveError(e instanceof Error ? e.message : '') });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Section
      title="موظفين مش بيحضروا"
      subtitle="موقوف أو مابصمش من 5 أيام وأكتر · ترك العمل بيشيله من الحضور ويفضل في مرتبات الشهر"
    >
      {message ? (
        <div
          role="status"
          className={`mb-2 rounded-xl px-3 py-2 text-xs font-bold ${TONES[message.tone]}`}
        >
          {message.text}
        </div>
      ) : null}
      <div className="mb-2">
        <Chips<DrWaelSeparationKind>
          label="نوع ترك العمل"
          value={kind}
          onChange={setKind}
          options={SEPARATION_KINDS}
        />
      </div>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(({ employee, lastPunchDay, daysAway, stopped }) => {
          const lastDay = lastPunchDay && lastPunchDay < data.today ? lastPunchDay : data.today;
          return (
            <div key={employee.staff_id} className={`${CARD} space-y-2 p-3`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-gray-900 dark:text-slate-100">{employee.name}</span>
                <span className={`text-[11px] ${MUTED}`}>{employee.branch}</span>
              </div>
              <div className="flex flex-wrap gap-1 text-[11px]">
                {stopped ? <Pill tone="red">موقوف</Pill> : null}
                <Pill tone="amber">
                  {lastPunchDay ? `آخر بصمة ${lastPunchDay} · من ${daysAway} يوم` : 'مابصمش خالص'}
                </Pill>
              </div>
              {confirming === employee.staff_id ? (
                <EndEmploymentConfirm
                  staffId={employee.staff_id}
                  name={employee.name}
                  lastDay={lastDay}
                  kindLabel={kindLabel}
                  busy={busy === employee.staff_id}
                  onCancel={() => setConfirming(null)}
                  onConfirm={() => void end(employee, lastDay)}
                />
              ) : null}
              <div className="flex flex-wrap gap-2">
                {confirming === employee.staff_id ? null : (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => setConfirming(employee.staff_id)}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {`ترك عمل (آخر يوم ${lastDay})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSmart(employee)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${IDLE}`}
                >
                  إجازة / بارت تايم / جوكر
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

const BAND_TONE = { committed: 'green', regular: 'amber', low: 'red' } as const;

const shiftFixError = (e: unknown) => {
  const text = e instanceof Error ? e.message : '';
  if (text.includes('not_authorized')) return 'مفيش صلاحية';
  if (text.includes('date_out_of_range')) return 'اليوم أقدم من 40 يوم';
  return 'ماتسجلش، حاول تاني';
};

// One employee's credit: delivery discipline minutes (the numbers payroll uses) and the missing-punch allowance.
function CreditCard({ row, ledger }: { row: DrWaelCreditRow; ledger: DrWaelCreditLedger }) {
  const taken = row.missing_used + row.missing_open;
  const delivery = row.delivery;
  const view = delivery ? deliveryCreditView(delivery, ledger.today, ledger.cycle_end) : null;
  return (
    <section className={`${CARD} space-y-3 p-3`}>
      <h3 className="flex items-center gap-1 font-bold text-gray-900 dark:text-slate-100">
        <Gauge size={15} /> الكريديت في الفترة دي
      </h3>
      <div className={`${SOFT} space-y-1 px-3 py-2 text-xs`}>
        <div className="flex items-center justify-between gap-2">
          <b>سماح نسيان البصمة</b>
          <Pill
            tone={
              taken > ledger.missing_limit
                ? 'red'
                : taken === ledger.missing_limit
                  ? 'amber'
                  : 'green'
            }
          >
            {row.missing_used} من {ledger.missing_limit}
          </Pill>
        </div>
        {row.missing_open ? (
          <div className={MUTED}>و{row.missing_open} يوم بصمة ناقصة لسه مستني قرار</div>
        ) : null}
        {row.missing_penalized ? (
          <div className="font-bold text-rose-600 dark:text-rose-400">
            {row.missing_penalized} مرة اتخصم عليها {ledger.missing_penalty} ج
          </div>
        ) : null}
      </div>
      {delivery && view ? (
        <div className={`${SOFT} space-y-2 px-3 py-2 text-xs`}>
          <div className="flex items-center justify-between gap-2">
            <b className="flex items-center gap-1">
              <Bike size={13} /> دقايق الدليفري
            </b>
            <Pill tone={BAND_TONE[view.band]}>
              {view.final ? delivery.band_ar : `لحد دلوقتي: ${CREDIT_BAND_LABELS[view.band]}`}
            </Pill>
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
            <div>
              <div className={MUTED}>المستخدم</div>
              <b className="text-sm">{delivery.minutes} د</b>
            </div>
            <div>
              <div className={MUTED}>كريديت ملتزم</div>
              <b className="text-sm">{delivery.committed_credit} د</b>
            </div>
            <div>
              <div className={MUTED}>كريديت عادي</div>
              <b className="text-sm">{delivery.regular_credit} د</b>
            </div>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-slate-700">
            <div
              className={`h-full rounded-full ${view.band === 'committed' ? 'bg-emerald-500' : view.band === 'regular' ? 'bg-amber-500' : 'bg-rose-500'}`}
              style={{
                width: `${Math.min(100, delivery.regular_credit ? (delivery.minutes / delivery.regular_credit) * 100 : 100)}%`,
              }}
            />
          </div>
          <div className={MUTED}>
            حضور {delivery.attended_days} يوم معتمد
            {delivery.pending_days ? ` + ${delivery.pending_days} مستني قرار` : ''} من{' '}
            {delivery.minimum_days} · الكريديت {delivery.committed_per_day} د ملتزم و
            {delivery.regular_per_day} د عادي لكل يوم حضور
          </div>
          {delivery.excused_minutes ? (
            <div className={MUTED}>{delivery.excused_minutes} د اتشالوا بإذن معتمد</div>
          ) : null}
          {!view.canReachMinimum ? (
            <div className="font-bold text-rose-600 dark:text-rose-400">
              أقصى حضور ممكن {view.reachableDays} يوم، أقل من {delivery.minimum_days}
            </div>
          ) : null}
          {view.bestBand !== 'committed' ? (
            <div className="font-bold text-amber-700 dark:text-amber-300">
              أحسن تصنيف ممكن دلوقتي: {CREDIT_BAND_LABELS[view.bestBand]} حتى لو حضر كل الباقي
            </div>
          ) : null}
          {delivery.days.length ? (
            <details>
              <summary className="cursor-pointer font-bold text-indigo-600 dark:text-indigo-400">
                الأيام اللي سحبت من الكريديت ({delivery.days.length})
              </summary>
              <ul className="mt-1 space-y-0.5">
                {delivery.days.map((day) => (
                  <li key={day.date} className="flex justify-between gap-2">
                    <span>
                      {weekday(day.date)} {day.date.slice(5)}
                    </span>
                    <span className={day.exempt ? MUTED : 'font-bold'}>
                      {day.late ? `تأخير ${day.late}` : ''}
                      {day.late && day.early ? ' · ' : ''}
                      {day.early ? `بدري ${day.early}` : ''}
                      {day.minutes > day.late + day.early
                        ? `${day.late || day.early ? ' · ' : ''}قلّل ساعاته: ${day.minutes} د`
                        : ''}
                      {day.exempt ? ' (بإذن)' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// Every shift change answers who asked for it: له, عليه, or neither.
function OriginChips({
  value,
  onChange,
  hideLabel = false,
}: {
  value: ShiftOrigin | null;
  onChange: (origin: ShiftOrigin) => void;
  hideLabel?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      {hideLabel ? null : <b>مين طلب التغيير؟</b>}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="مين طلب التغيير؟">
        {SHIFT_ORIGINS.map(([key, text]) => (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={value === key}
            className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${value === key ? ACTIVE : IDLE}`}
          >
            {text} · {SHIFT_ORIGIN_EFFECT[key]}
          </button>
        ))}
      </div>
    </div>
  );
}

function ShiftChangeLine({
  change,
  showName = false,
  onSaved,
}: {
  change: DrWaelShiftChange;
  showName?: boolean;
  onSaved: () => void;
}) {
  const [origin, setOrigin] = useState<ShiftOrigin | null>(change.origin);
  const [error, setError] = useState(false);
  const scope =
    change.mode === 'day'
      ? `يوم ${change.from.slice(5)}`
      : change.mode === 'period'
        ? `من ${change.from.slice(5)} لحد ${(change.to || '').slice(5)}`
        : `باستمرار من ${change.from.slice(5)}`;
  const answer = async (next: ShiftOrigin) => {
    const before = origin;
    setOrigin(next);
    setError(false);
    try {
      await setDrWaelShiftOrigin(change.id, next);
      onSaved();
    } catch {
      setOrigin(before);
      setError(true);
    }
  };
  return (
    <li className={`${SOFT} space-y-1 px-2 py-1.5 text-[11px]`}>
      <div>
        {showName && change.name ? <b>{change.name} · </b> : null}
        {change.source ? (
          <span className={MUTED}>
            {change.source === 'team_schedule' ? 'من صفحة الموظفين · ' : 'من مراجعة اليوم · '}
          </span>
        ) : null}
        {scope} ·{' '}
        <span dir="ltr">
          {hhmm(change.start)}–{hhmm(change.end)}
        </span>
        {change.old_start && change.old_end ? (
          <span className={MUTED}>
            {' '}
            بدل{' '}
            <span dir="ltr">
              {hhmm(change.old_start)}–{hhmm(change.old_end)}
            </span>
          </span>
        ) : null}
        {change.old_hours != null &&
        change.new_hours != null &&
        change.new_hours < change.old_hours ? (
          <b className="text-amber-700 dark:text-amber-300">
            {' '}
            · أقل {Math.round((change.old_hours - change.new_hours) * 10) / 10} س
          </b>
        ) : null}
      </div>
      <OriginChips value={origin} onChange={(next) => void answer(next)} hideLabel />
      {error ? (
        <div role="alert" className="font-bold text-rose-700 dark:text-rose-300">
          ما اتحفظش، حاول تاني
        </div>
      ) : null}
    </li>
  );
}

function StaffCreditCard({
  employee,
  row,
  credit,
  onSaved,
}: {
  employee: DrWaelEmployee;
  row: DrWaelStaffCreditRow | undefined;
  credit: DrWaelStaffCredit;
  onSaved: () => void;
}) {
  if (!row) return null;
  const view = staffCreditView(row, credit);
  return (
    <section className={`${CARD} space-y-2 p-3 text-xs`}>
      <h3 className="flex items-center gap-1 font-bold text-gray-900 dark:text-slate-100">
        <Gauge size={15} /> الالتزام والمرونة في الفترة دي
      </h3>
      <div className="flex flex-wrap items-center gap-1.5">
        {employee.work_mode ? (
          <Pill>جدول مرن</Pill>
        ) : view.band ? (
          <Pill tone={BAND_TONE[view.band]}>{CREDIT_BAND_LABELS[view.band]}</Pill>
        ) : (
          <Pill>لسه مفيش أيام معتمدة</Pill>
        )}
        <Pill tone={view.balance > 0 ? 'green' : view.balance < 0 ? 'red' : 'gray'}>
          {view.flexLabel}
        </Pill>
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
        <div className={`${SOFT} py-1.5`}>
          <div className={MUTED}>له</div>
          <b className="text-sm text-emerald-600 dark:text-emerald-400">{row.management}</b>
        </div>
        <div className={`${SOFT} py-1.5`}>
          <div className={MUTED}>عليه</div>
          <b className="text-sm text-rose-600 dark:text-rose-400">{row.employee}</b>
        </div>
        <div className={`${SOFT} py-1.5`}>
          <div className={MUTED}>تصحيح</div>
          <b className="text-sm">{row.correction}</b>
        </div>
      </div>
      <div className={MUTED}>
        {row.attended_days} يوم حضور معتمد · {row.minutes} د تأخير وبدري
        {row.excused_minutes ? ` · ${row.excused_minutes} د بإذن` : ''}
        {row.absent_days ? ` · ${row.absent_days} غياب` : ''}
        {row.missing_used ? ` · ${row.missing_used} نسيان بصمة` : ''}
      </div>
      {row.reduced ? (
        <div className="font-bold text-amber-700 dark:text-amber-300">
          قلّل ساعاته من نفسه في {row.reduced} تغيير
        </div>
      ) : null}
      {row.changes.length ? (
        <details open={row.unclassified > 0}>
          <summary className="cursor-pointer font-bold text-indigo-600 dark:text-indigo-400">
            تغييرات الميعاد ({row.changes.length})
            {row.unclassified ? ` · ${row.unclassified} مستني تحديد` : ''}
          </summary>
          <ul className="mt-1 space-y-1">
            {row.changes.map((change) => (
              <ShiftChangeLine key={change.id} change={change} onSaved={onSaved} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function StaffCreditPanel({
  credit,
  employees,
  onSmart,
  onSaved,
}: {
  credit: DrWaelStaffCredit | null;
  employees: DrWaelEmployee[];
  onSmart: (employee: DrWaelEmployee) => void;
  onSaved: () => void;
}) {
  if (!credit) return <Empty label="كريديت الالتزام والمرونة مش متاح دلوقتي؛ حدّث الصفحة." />;
  const shown = new Map(employees.map((employee) => [employee.staff_id, employee]));
  const rows = credit.rows.filter((row) => shown.get(row.staff_id)?.active);
  const scheduled = rows.filter((row) => !shown.get(row.staff_id)?.work_mode);
  const leaders = staffCreditLeaders(rows, credit);
  const committed = staffCreditLeaders(scheduled, credit).committed;
  const unclassified = credit.unclassified.filter((change) => shown.has(change.staff_id));
  const names = (list: DrWaelStaffCreditRow[]) =>
    list.length ? list.map((row) => row.name).join('، ') : 'لسه محدش';
  return (
    <Section
      title="الالتزام والمرونة"
      subtitle={`التغيير بطلب مننا له، ومن الموظف عليه، وتصحيح الجدول محايد · ملتزم لحد ${credit.committed_per_day} د في اليوم وعادي لحد ${credit.regular_per_day} د · للعرض بس ومش بيأثر على المرتب`}
    >
      <div className="mb-3 grid gap-2 md:grid-cols-2">
        <div className={`${CARD} p-3 text-xs`}>
          <div className={MUTED}>الأكتر التزامًا</div>
          <b>{names(committed)}</b>
        </div>
        <div className={`${CARD} p-3 text-xs`}>
          <div className={MUTED}>الأكتر تعاونًا</div>
          <b>{names(leaders.flexible)}</b>
        </div>
      </div>
      {unclassified.length ? (
        <details open className={`${CARD} mb-3 p-3 text-xs`}>
          <summary className="cursor-pointer font-bold text-amber-700 dark:text-amber-300">
            {unclassified.length} تغيير قديم مستني تحديد مين طلبه، ومش محسوب لحد ما تحدده
          </summary>
          <ul className="mt-2 space-y-1">
            {unclassified.map((change) => (
              <ShiftChangeLine key={change.id} change={change} showName onSaved={onSaved} />
            ))}
          </ul>
        </details>
      ) : null}
      {rows.length ? (
        <DataTable
          head={['الموظف', 'الفرع', 'الالتزام', 'د / يوم', 'غياب', 'له', 'عليه', 'الرصيد']}
        >
          {sortStaffCredit(rows, credit).map((row) => {
            const employee = shown.get(row.staff_id) as DrWaelEmployee;
            const view = staffCreditView(row, credit);
            return (
              <tr key={row.staff_id}>
                <Td>
                  <button
                    type="button"
                    onClick={() => onSmart(employee)}
                    className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {row.name}
                  </button>
                </Td>
                <Td className={MUTED}>{employee.branch}</Td>
                <Td>
                  {employee.work_mode ? (
                    <Pill>جدول مرن</Pill>
                  ) : view.band ? (
                    <Pill tone={BAND_TONE[view.band]}>{CREDIT_BAND_LABELS[view.band]}</Pill>
                  ) : (
                    '—'
                  )}
                </Td>
                <Td>{employee.work_mode || !row.attended_days ? '—' : view.minutesPerDay}</Td>
                <Td>{row.absent_days || '—'}</Td>
                <Td className="font-bold text-emerald-600 dark:text-emerald-400">
                  {row.management || '—'}
                </Td>
                <Td className="font-bold text-rose-600 dark:text-rose-400">
                  {row.employee || '—'}
                  {row.reduced ? ` (قلّل ${row.reduced})` : ''}
                </Td>
                <Td className="font-bold">
                  <span dir="ltr">{view.balance > 0 ? `+${view.balance}` : view.balance}</span>
                </Td>
              </tr>
            );
          })}
        </DataTable>
      ) : (
        <Empty label="مفيش موظفين بالفلتر ده" />
      )}
    </Section>
  );
}

// A correction asks how far it goes: one day, a period, or from now on. For a weekday, each of those is that weekday.
function ShiftScopePicker({
  staffId,
  start,
  end,
  date,
  weekDay,
  firstDate,
  label,
  note,
  onApplied,
}: {
  staffId: string;
  start: string;
  end: string;
  /** The day a «one day» correction lands on. */
  date: string;
  weekDay?: string;
  /** Where «from now on» starts, the first day the punches show it. */
  firstDate?: string;
  label: string;
  note: string;
  onApplied: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<DrWaelShiftMode>('day');
  // For a weekday the period starts on the days the punches already show.
  const [from, setFrom] = useState(weekDay ? firstDate || date : date);
  const [to, setTo] = useState(weekDay ? date : addDays(date, 6));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState<ShiftOrigin | null>(null);
  const weekDays = weekDay ? [weekDay] : null;
  const name = weekDay ? weekDay.replace(/^ال/, '') : '';
  const input = `rounded-lg px-2 py-1 text-xs ${IDLE}`;
  const count = datesInPeriod(from, to, weekDays);
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      const startFrom = mode === 'day' ? date : mode === 'period' ? from : firstDate || date;
      const result = await applyDrWaelShiftChange({
        staffId,
        start,
        end,
        mode,
        from: startFrom,
        to: mode === 'period' ? to : null,
        days: mode === 'day' ? null : weekDays,
        note,
        origin,
      });
      onApplied(
        `بقى ${start}–${end} · اتعاد حساب ${result.days_rebuilt} يوم${result.days_kept_manager_approved ? ` · ${result.days_kept_manager_approved} يوم معتمد من مدير ماتغيرش` : ''}`
      );
      setOpen(false);
    } catch (e) {
      const text = e instanceof Error ? e.message : '';
      setError(text.includes('period') ? 'الفترة لازم تكون من يوم لحد 62 يوم' : shiftFixError(e));
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`rounded-lg px-3 py-1 text-[11px] font-bold ${ACTIVE}`}
      >
        {label}
      </button>
    );
  return (
    <div className="w-full space-y-2 rounded-xl border border-violet-200 p-2 dark:border-violet-500/30">
      <Chips<DrWaelShiftMode>
        label="التعديل لمدة إيه؟"
        value={mode}
        onChange={setMode}
        options={[
          ['day', `يوم ${date.slice(5)} بس`],
          ['period', weekDay ? `كل ${name} في فترة` : 'فترة من… لحد…'],
          ['permanent', weekDay ? `كل ${name} باستمرار` : 'باستمرار'],
        ]}
      />
      {mode === 'period' ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            من
            <input
              type="date"
              value={from}
              onChange={(e) => e.target.value && setFrom(e.target.value)}
              className={input}
            />
          </label>
          <label className="flex items-center gap-1">
            لحد
            <input
              type="date"
              value={to}
              min={from}
              max={addDays(from, 62)}
              onChange={(e) => e.target.value && setTo(e.target.value)}
              className={input}
            />
          </label>
          <span className={MUTED}>{count} يوم</span>
        </div>
      ) : null}
      {mode === 'permanent' ? (
        <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
          الجدول هيتغير من {firstDate || date} ولحد ما تغيره، والأيام اللي فاتت هيتعاد حسابها وممكن
          التصنيف والمرتب يتغيروا.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
          {error}
        </p>
      ) : null}
      <OriginChips value={origin} onChange={setOrigin} />
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy || !origin || (mode === 'period' && !count)}
          onClick={() => void apply()}
          className={`rounded-lg px-3 py-1 text-[11px] font-bold disabled:opacity-50 ${ACTIVE}`}
        >
          {busy ? 'جارٍ الحفظ…' : `طبّق ${start}–${end}`}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setOpen(false)}
          className={`text-[11px] underline ${MUTED}`}
        >
          إلغاء
        </button>
      </div>
    </div>
  );
}

// The decision card's reading: which of his shifts these punches are, and what the day would be on it.
function PunchReadingNote({ day }: { day: DrWaelDay }) {
  const { readings, reload } = useContext(ReadingContext);
  const [applied, setApplied] = useState<string | null>(null);
  const reading = readings.get(`${day.staff_id}-${day.date}`);
  if (!reading) return null;
  if (applied)
    return (
      <div className={`rounded-lg px-2 py-1 text-[11px] font-bold ${TONES.green}`}>{applied}</div>
    );
  const clock = (at: string | null) => (at ? at.slice(11) : 'ناقصة');
  const minutes = reading.late + reading.early;
  return (
    <div className="space-y-1 rounded-lg bg-violet-50 px-2 py-1.5 text-[11px] text-violet-900 dark:bg-violet-500/10 dark:text-violet-200">
      <div className="flex items-center gap-1 font-bold">
        <Sparkles size={12} /> البصمة بتقول شيفت {reading.start}–{reading.end}
        <span className="font-normal">
          ·{' '}
          {reading.source === 'suggested'
            ? 'الشيفت المقترح ليه'
            : reading.source === 'known'
              ? 'من شيفتاته المعروفة'
              : reading.source === 'drift'
                ? 'شيفته كله اتحرك في آخر 4 أسابيع'
                : 'من البصمة بس، مش من شيفتاته'}
        </span>
      </div>
      <div>
        حضور {clock(reading.inAt)} · انصراف {clock(reading.outAt)}
        {reading.source !== 'punches'
          ? ` · على الشيفت ده ${minutes ? `${minutesLabel(minutes)} تأخير/انصراف` : 'مظبوط'}`
          : ''}
        {reading.nowMinutes ? ` (دلوقتي ${minutesLabel(reading.nowMinutes)})` : ''}
      </div>
      {reading.source === 'punches' ? (
        <div className="font-bold text-amber-700 dark:text-amber-300">
          اتأكد إنه مش تأخير أو خروج بدري قبل ما تعتبره شيفت.
        </div>
      ) : null}
      <ShiftScopePicker
        staffId={day.staff_id}
        start={reading.start}
        end={reading.end}
        date={reading.date}
        label="اقراها على الشيفت ده"
        note="قراءة البصمة على شيفت الموظف"
        onApplied={(text) => {
          setApplied(text);
          reload();
        }}
      />
    </div>
  );
}

// What the punches say about how this employee really works, with one-click corrections.
function ShiftUnderstanding({
  employee,
  profile,
  onSaved,
}: {
  employee: DrWaelEmployee;
  profile: ShiftProfile;
  onSaved: () => void;
}) {
  const [message, setMessage] = useState<{ tone: Tone; text: string } | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const applied = (key: string, text: string) => {
    setDone((list) => [...list, key]);
    setMessage({ tone: 'green', text });
    onSaved();
  };
  const days = profile.mismatches.filter((m) => !done.includes(m.sample.date));
  const weekly = profile.weekly.filter((p) => !done.includes(p.day));
  const drift = profile.drift && !done.includes('drift') ? profile.drift : null;
  if (!profile.rotating && !drift && !days.length && !weekly.length && !message) return null;
  return (
    <section className={`${CARD} space-y-2 p-3`}>
      <h3 className="flex items-center gap-1 font-bold text-gray-900 dark:text-slate-100">
        <Sparkles size={15} /> فهم الشيفتات المتغيرة
      </h3>
      <p className={`text-[11px] ${MUTED}`}>
        {profile.rotating ? `بيتناوب على ${profile.known.length} شيفتات حسب بصمة آخر 45 يوم. ` : ''}
        التصحيح قرارك: ولا يوم بيتغير لوحده، واليوم اللي اعتمده مدير مش بيتعرض هنا.
      </p>
      {message ? (
        <div
          role="status"
          className={`rounded-xl px-3 py-2 text-xs font-bold ${TONES[message.tone]}`}
        >
          {message.text}
        </div>
      ) : null}
      {drift ? (
        <div className={`${SOFT} space-y-1 px-3 py-2 text-xs`}>
          <div>
            آخر 4 أسابيع بيشتغل تقريبًا{' '}
            <b dir="ltr">
              {drift.start}–{drift.end}
            </b>{' '}
            والجدول {drift.scheduledStart}–{drift.scheduledEnd} ({drift.days} يوم من {drift.of})
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={MUTED}>
              {drift.minutes
                ? `الجدول محمّل الأيام المفتوحة ${minutesLabel(drift.minutes)} تأخير/انصراف`
                : 'الشيفت كله اتحرك، مش تأخير'}
            </span>
            <ShiftScopePicker
              staffId={employee.staff_id}
              start={drift.start}
              end={drift.end}
              date={drift.latest}
              firstDate={drift.from}
              label="غيّر شيفته"
              note="الشيفت كله اتحرك حسب البصمة"
              onApplied={(text) => applied('drift', `الشيفت: ${text}`)}
            />
          </div>
        </div>
      ) : null}
      {weekly.map((pattern) => (
        <div key={pattern.day} className={`${SOFT} space-y-1 px-3 py-2 text-xs`}>
          <div>
            كل <b>{pattern.day.replace(/^ال/, '')}</b> بيشتغل تقريبًا{' '}
            <b>
              {pattern.start}–{pattern.end}
            </b>{' '}
            والجدول {pattern.scheduledStart}–{pattern.scheduledEnd} ({pattern.days} مرات)
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={MUTED}>
              الجدول محمّل الأيام دي {minutesLabel(pattern.minutes)} تأخير/انصراف
            </span>
            <ShiftScopePicker
              staffId={employee.staff_id}
              start={pattern.start}
              end={pattern.end}
              date={pattern.dates[pattern.dates.length - 1]}
              weekDay={pattern.day}
              firstDate={pattern.from}
              label={`عدّل ${pattern.day}`}
              note="تصحيح يوم الأسبوع من نمط البصمة"
              onApplied={(text) => applied(pattern.day, `${pattern.day}: ${text}`)}
            />
          </div>
        </div>
      ))}
      {days.slice(0, 8).map((mismatch) => (
        <div
          key={mismatch.sample.date}
          className={`${SOFT} flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs`}
        >
          <span>
            {weekday(mismatch.sample.date)} {mismatch.sample.date.slice(5)}: اشتغل{' '}
            <b>
              {mismatch.shift.start}–{mismatch.shift.end}
            </b>
            {mismatch.minutes ? (
              <span className={MUTED}> · عليه {minutesLabel(mismatch.minutes)} بسبب الجدول</span>
            ) : null}
            {!mismatch.shift.scheduled ? (
              <span className="block text-[11px] text-amber-700 dark:text-amber-300">
                الشيفت ده من البصمة بس ومش موجود في جدوله: اتأكد إنه مش تأخير
              </span>
            ) : null}
          </span>
          <ShiftScopePicker
            staffId={employee.staff_id}
            start={mismatch.shift.start}
            end={mismatch.shift.end}
            date={mismatch.sample.date}
            label="اعتبره الشيفت ده"
            note="تصحيح من نمط البصمة"
            onApplied={(text) =>
              applied(mismatch.sample.date, `يوم ${mismatch.sample.date}: ${text}`)
            }
          />
        </div>
      ))}
      {days.length > 8 ? (
        <p className={`text-[11px] ${MUTED}`}>و{days.length - 8} يوم أقدم.</p>
      ) : null}
    </section>
  );
}

// Employees whose punches follow another shift than the schedule, with the minutes that is costing them.
function ShiftFixesPanel({
  employees,
  profiles,
  credit,
  onSmart,
}: {
  employees: DrWaelEmployee[];
  profiles: Map<string, ShiftProfile>;
  credit: Map<string, DrWaelCreditRow>;
  onSmart: (employee: DrWaelEmployee) => void;
}) {
  const rows = employees
    .filter((e) => !e.work_mode)
    .map((employee) => {
      const profile = profiles.get(employee.staff_id);
      const days = profile?.mismatches.length || 0;
      const weekly = profile?.weekly || [];
      const drift = profile?.drift || null;
      const minutes =
        (profile?.mismatches.reduce((sum, m) => sum + m.minutes, 0) || 0) +
        weekly.reduce((sum, p) => sum + p.minutes, 0) +
        (drift?.minutes || 0);
      return { employee, days, weekly, drift, minutes };
    })
    .filter((row) => row.days || row.weekly.length || row.drift)
    .sort((a, b) => b.minutes - a.minutes);
  if (!rows.length) return null;
  return (
    <Section
      title="البصمة ماشية على شيفت غير الجدول"
      subtitle="آخر 40 يوم · الدقايق دي ممكن تكون محسوبة عليه بسبب جدول مش مظبوط، راجعها قبل ما تأثر على التصنيف"
    >
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(({ employee, days, weekly, drift, minutes }) => (
          <button
            key={employee.staff_id}
            type="button"
            onClick={() => onSmart(employee)}
            className={`${CARD} border-r-4 border-r-violet-400 p-3 text-right transition hover:shadow-md`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 font-bold text-gray-900 dark:text-slate-100">
                {employee.name}
                {credit.get(employee.staff_id)?.delivery ? (
                  <Bike size={12} className="text-emerald-500" />
                ) : null}
              </span>
              <span className={`text-[11px] ${MUTED}`}>{employee.branch}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {drift ? (
                <Pill tone="violet">
                  كل الأيام {drift.start}–{drift.end} بدل {drift.scheduledStart}–{drift.scheduledEnd}
                </Pill>
              ) : null}
              {weekly.map((pattern) => (
                <Pill key={pattern.day} tone="violet">
                  كل {pattern.day.replace(/^ال/, '')} {pattern.start}–{pattern.end}
                </Pill>
              ))}
              {days ? <Pill tone="amber">{days} يوم على شيفت تاني</Pill> : null}
              {minutes ? <Pill tone="red">{minutesLabel(minutes)}</Pill> : null}
            </div>
            <div className="mt-2 text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
              راجع وصحّح ←
            </div>
          </button>
        ))}
      </div>
    </Section>
  );
}

function CreditAlertsPanel({
  ledger,
  employees,
  onSmart,
}: {
  ledger: DrWaelCreditLedger | null;
  employees: DrWaelEmployee[];
  onSmart: (employee: DrWaelEmployee) => void;
}) {
  if (!ledger) return null;
  const byId = new Map(employees.map((e) => [e.staff_id, e]));
  const alerts = creditAlerts(ledger).filter((alert) => byId.has(alert.staffId));
  if (!alerts.length) return null;
  return (
    <Section title="تنبيهات الكريديت" subtitle="اللي محتاج متابعة قبل ما الفترة تتقفل">
      <ul className={`${CARD} divide-y divide-gray-50 dark:divide-slate-800`}>
        {alerts.slice(0, 12).map((alert) => {
          const employee = byId.get(alert.staffId) as DrWaelEmployee;
          return (
            <li key={`${alert.staffId}-${alert.text}`}>
              <button
                type="button"
                onClick={() => onSmart(employee)}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-right text-xs hover:bg-gray-50 dark:hover:bg-slate-800/60"
              >
                <span className="font-bold text-gray-900 dark:text-slate-100">{employee.name}</span>
                <Pill tone={alert.severity === 'danger' ? 'red' : 'amber'}>{alert.text}</Pill>
              </button>
            </li>
          );
        })}
      </ul>
      {alerts.length > 12 ? (
        <p className={`text-[11px] ${PAGE_MUTED}`}>وكمان {alerts.length - 12} في تبويب الكريديت.</p>
      ) : null}
    </Section>
  );
}

// Quick answers under the search box: who, their credit, and the way to edit.
function SearchResults({
  employees,
  ledger,
  credit,
  profiles,
  onSmart,
}: {
  employees: DrWaelEmployee[];
  ledger: DrWaelCreditLedger | null;
  credit: Map<string, DrWaelCreditRow>;
  profiles: Map<string, ShiftProfile>;
  onSmart: (employee: DrWaelEmployee) => void;
}) {
  if (!employees.length)
    return <Empty label="مفيش موظف بالاسم ده. جرّب جزء من الاسم أو استخدم * مثل احمد*نور" />;
  return (
    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
      {employees.slice(0, 6).map((employee) => {
        const row = credit.get(employee.staff_id);
        const view =
          ledger && row?.delivery
            ? deliveryCreditView(row.delivery, ledger.today, ledger.cycle_end)
            : null;
        const profile = profiles.get(employee.staff_id);
        return (
          <div key={employee.staff_id} className={`${CARD} space-y-2 p-3`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-gray-900 dark:text-slate-100">{employee.name}</span>
              <span className={`text-[11px] ${MUTED}`}>{employee.branch}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {ledger && row ? (
                <Pill
                  tone={row.missing_used + row.missing_open > ledger.missing_limit ? 'red' : 'gray'}
                >
                  سماح البصمة {row.missing_used}/{ledger.missing_limit}
                </Pill>
              ) : null}
              {view && row?.delivery ? (
                <Pill tone={BAND_TONE[view.band]}>
                  دليفري {row.delivery.minutes}/{row.delivery.committed_credit} د
                </Pill>
              ) : null}
              {profile?.rotating ? (
                <Pill tone="violet">بيتناوب {profile.known.length} شيفتات</Pill>
              ) : null}
              {profile?.mismatches.length || profile?.weekly.length ? (
                <Pill tone="amber">فيه تصحيح مقترح</Pill>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onSmart(employee)}
              className={`w-full rounded-lg px-3 py-1.5 text-xs font-bold ${ACTIVE}`}
            >
              الشيفت والكريديت
            </button>
          </div>
        );
      })}
      {employees.length > 6 ? (
        <p className={`text-[11px] ${PAGE_MUTED}`}>و{employees.length - 6} كمان تحت في الصفحة.</p>
      ) : null}
    </div>
  );
}

// All the credit of the cycle in one table.
function CreditTab({
  ledger,
  employees,
  credit,
  profiles,
  staffCredit,
  onSmart,
  onSaved,
}: {
  ledger: DrWaelCreditLedger | null;
  employees: DrWaelEmployee[];
  credit: Map<string, DrWaelCreditRow>;
  profiles: Map<string, ShiftProfile>;
  staffCredit: DrWaelStaffCredit | null;
  onSmart: (employee: DrWaelEmployee) => void;
  onSaved: () => void;
}) {
  if (!ledger) return <Empty label="الكريديت مش متاح دلوقتي؛ حدّث الصفحة وحاول تاني." />;
  const rows = employees
    .map((employee) => ({ employee, row: credit.get(employee.staff_id) }))
    .filter((item): item is { employee: DrWaelEmployee; row: DrWaelCreditRow } =>
      Boolean(item.row)
    );
  const delivery = rows
    .filter((item) => item.row.delivery)
    .sort(
      (a, b) =>
        (b.row.delivery as NonNullable<DrWaelCreditRow['delivery']>).minutes -
        (a.row.delivery as NonNullable<DrWaelCreditRow['delivery']>).minutes
    );
  const missing = rows
    .filter((item) => item.row.missing_used + item.row.missing_open > 0)
    .sort(
      (a, b) => b.row.missing_used + b.row.missing_open - (a.row.missing_used + a.row.missing_open)
    );
  return (
    <div className="space-y-5">
      <StaffCreditPanel
        credit={staffCredit}
        employees={employees}
        onSmart={onSmart}
        onSaved={onSaved}
      />
      <CreditAlertsPanel ledger={ledger} employees={employees} onSmart={onSmart} />
      <ShiftFixesPanel
        employees={employees.filter((e) => e.active)}
        profiles={profiles}
        credit={credit}
        onSmart={onSmart}
      />
      <Section
        title="كريديت دقايق الدليفري"
        subtitle="نفس أرقام محرك المرتبات · التصنيف بيتحسم لما يوصل الحد الأدنى للحضور"
      >
        {delivery.length ? (
          <DataTable head={['الموظف', 'الحضور', 'المستخدم', 'ملتزم', 'عادي', 'التصنيف']}>
            {delivery.map(({ employee, row }) => {
              const d = row.delivery as NonNullable<DrWaelCreditRow['delivery']>;
              const view = deliveryCreditView(d, ledger.today, ledger.cycle_end);
              return (
                <tr key={employee.staff_id}>
                  <Td>
                    <button
                      type="button"
                      onClick={() => onSmart(employee)}
                      className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {employee.name}
                    </button>
                  </Td>
                  <Td>
                    {d.attended_days}
                    {d.pending_days ? ` + ${d.pending_days}` : ''} / {d.minimum_days}
                  </Td>
                  <Td className="font-bold">{d.minutes} د</Td>
                  <Td>{d.committed_credit} د</Td>
                  <Td>{d.regular_credit} د</Td>
                  <Td>
                    <Pill tone={BAND_TONE[view.band]}>
                      {view.final ? d.band_ar : `لحد دلوقتي: ${CREDIT_BAND_LABELS[view.band]}`}
                    </Pill>
                  </Td>
                </tr>
              );
            })}
          </DataTable>
        ) : (
          <Empty label="مفيش موظفين دليفري بالفلتر ده" />
        )}
      </Section>
      <Section
        title="سماح نسيان البصمة"
        subtitle={`أول ${ledger.missing_limit} مرات في الفترة سماح، وبعدها ممكن خصم ${ledger.missing_penalty} ج للمرة`}
      >
        {missing.length ? (
          <DataTable head={['الموظف', 'الفرع', 'اتسجل', 'مستني قرار', 'اتخصم']}>
            {missing.map(({ employee, row }) => (
              <tr key={employee.staff_id}>
                <Td>
                  <button
                    type="button"
                    onClick={() => onSmart(employee)}
                    className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {employee.name}
                  </button>
                </Td>
                <Td className={MUTED}>{employee.branch}</Td>
                <Td className="font-bold">
                  {row.missing_used} / {ledger.missing_limit}
                </Td>
                <Td>{row.missing_open || '—'}</Td>
                <Td>{row.missing_penalized || '—'}</Td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty label="مفيش بصمات ناقصة في الفترة دي" />
        )}
      </Section>
    </div>
  );
}

function DashboardTab({
  data,
  branch,
  names,
  insights,
  onlyStaff,
  ledger,
  credit,
  profiles,
  onSmart,
  onDecisionSaved,
}: {
  data: Data;
  branch: string;
  names: Map<string, DrWaelEmployee>;
  insights: Map<string, DrWaelInsight>;
  onlyStaff: ReadonlySet<string> | null;
  ledger: DrWaelCreditLedger | null;
  credit: Map<string, DrWaelCreditRow>;
  profiles: Map<string, ShiftProfile>;
  onSmart: (employee: DrWaelEmployee) => void;
  onDecisionSaved: () => void;
}) {
  const [review, setReview] = useState<DayReview | null>(null);
  const canReview = useDayReviewAccess();
  const branches = data.branches.filter((b) => matches(branch, b));
  // «Who is in now» and «present today» come from the punches themselves: a day is resolved only after its
  // shift ends, so the resolved days miss everyone still on shift.
  const [punches, setPunches] = useState<{ today: DrWaelPunch[]; all: DrWaelPunch[] } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([fetchDrWaelDayPunches(data.today), fetchDrWaelDayPunches(addDays(data.today, -1))])
      .then(([todays, yesterdays]) => {
        if (alive) setPunches({ today: todays, all: [...yesterdays, ...todays] });
      })
      .catch(() => {
        if (alive) setPunches(null);
      });
    return () => {
      alive = false;
    };
  }, [data]);
  const homeBranch = (staffId: string, fallback: string | null) =>
    names.get(staffId)?.branch || fallback || '';
  const open: PresentNow[] = (
    punches
      ? presentNow(punches.all)
      : openShifts(data.days, data.today).map((day) => ({
          staffId: day.staff_id,
          name: names.get(day.staff_id)?.name || '—',
          punchBranch: day.branch,
          since: day.first_in || '',
        }))
  ).filter((row) => !onlyStaff || onlyStaff.has(row.staffId));
  const today = todayByBranch(data, data.today).filter((row) => matches(branch, row.branch));
  const presentToday = punches
    ? new Set(
        punches.today
          .filter(
            (p) =>
              p.staff_id &&
              (!onlyStaff || onlyStaff.has(p.staff_id)) &&
              matches(branch, homeBranch(p.staff_id, p.branch))
          )
          .map((p) => p.staff_id)
      ).size
    : null;
  const sum = (key: 'present' | 'late' | 'review' | 'absent') =>
    key === 'present' && presentToday != null
      ? String(presentToday)
      : String(today.reduce((total, row) => total + row[key], 0));
  const groups = recentExceptions(
    data.days.filter((day) => matches(branch, day.branch)),
    data.today
  );
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Kpi label={`حضور النهارده · ${weekday(data.today)}`} value={sum('present')} tone="green" />
        <Kpi label="متأخرين" value={sum('late')} tone="amber" />
        <Kpi label="يحتاج مراجعة" value={sum('review')} tone="violet" />
        <Kpi label="غياب" value={sum('absent')} tone="red" />
      </div>
      <SmartAlerts
        employees={data.employees.filter((e) => e.active && matches(branch, e.branch))}
        insights={insights}
        onSmart={onSmart}
      />
      <ShiftFixesPanel
        employees={data.employees.filter((e) => e.active && matches(branch, e.branch))}
        profiles={profiles}
        credit={credit}
        onSmart={onSmart}
      />
      <CreditAlertsPanel
        ledger={ledger}
        employees={data.employees.filter((e) => matches(branch, e.branch))}
        onSmart={onSmart}
      />
      <Section title="الحاضرون الآن" subtitle="بصمة حضور النهارده أو امبارح بالليل من غير انصراف">
        <div className="grid gap-3 md:grid-cols-3">
          {branches.map((b) => {
            const list = open.filter((row) => homeBranch(row.staffId, row.punchBranch) === b);
            return (
              <div key={b} className={`${CARD} p-3`}>
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-gray-900 dark:text-slate-100">{b}</h3>
                  <span className={`rounded-lg p-1.5 ${TONES.violet}`}>
                    <Users size={16} />
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-gray-900 dark:text-slate-100">
                    {list.length}
                  </span>
                  <span className={`text-xs ${MUTED}`}>موظف لم يسجل انصرافه</span>
                </div>
                {list.length ? (
                  <ul className="mt-2 divide-y divide-gray-50 border-t border-gray-100 dark:divide-slate-800 dark:border-slate-800">
                    {list.map((row) => {
                      const employee = names.get(row.staffId);
                      const away =
                        row.punchBranch && row.punchBranch !== b ? row.punchBranch : null;
                      return (
                        <li
                          key={row.staffId}
                          className="flex items-center justify-between py-1.5 text-xs"
                        >
                          <span className="flex items-center gap-1 font-bold text-gray-800 dark:text-slate-200">
                            {employee?.name || row.name}
                            {employee?.delivery ? (
                              <Bike size={12} className="text-emerald-500" />
                            ) : null}
                            {away ? <Pill tone="blue">بصم في {away}</Pill> : null}
                          </span>
                          <span className={MUTED}>{cairoTime(row.since)}</span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      </Section>
      <ReviewQueue
        groups={groups}
        names={names}
        canReview={canReview}
        ledger={ledger}
        credit={credit}
        onOpen={(day) =>
          setReview({
            staffId: day.staff_id,
            name: names.get(day.staff_id)?.name || 'موظف',
            date: day.date,
          })
        }
        onDecisionSaved={onDecisionSaved}
      />
      <DayReviewSheet
        review={canReview ? review : null}
        onClose={() => setReview(null)}
        onDecisionSaved={onDecisionSaved}
      />
    </div>
  );
}

function AttendanceTab({
  data,
  employees,
  insights,
  onSmart,
  onDecisionSaved,
}: {
  data: Data;
  employees: DrWaelEmployee[];
  insights: Map<string, DrWaelInsight>;
  onSmart: (employee: DrWaelEmployee) => void;
  onDecisionSaved: () => void;
}) {
  const [filter, setFilter] = useState<'all' | 'review' | 'smart'>('all');
  const [open, setOpen] = useState<DrWaelEmployee | null>(null);
  const flagged = (staffId: string) => {
    const insight = insights.get(staffId);
    return Boolean(insight?.shift || insight?.branch_suggestion);
  };
  const rows = employees
    .map((employee) => ({ employee, summary: summarizeEmployee(employee.staff_id, data.days) }))
    .filter(
      ({ employee, summary }) =>
        filter === 'all' ||
        (filter === 'review' && summary.reviewDays > 0) ||
        (filter === 'smart' && flagged(employee.staff_id))
    );
  const branches = data.branches.filter((b) => rows.some((row) => row.employee.branch === b));
  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center gap-2 p-2`}>
        <Chips<'all' | 'review' | 'smart'>
          label="الحالة"
          value={filter}
          onChange={setFilter}
          options={[
            ['all', 'الكل'],
            ['review', 'يحتاج مراجعة'],
            ['smart', 'ميعاد أو فرع مختلف'],
          ]}
        />
      </div>
      <Section title="متابعة الموظفين حسب الفرع">
        {branches.length ? null : <Empty label="مفيش موظفين بالفلتر ده" />}
        {branches.map((b) => {
          const list = rows.filter((row) => row.employee.branch === b);
          return (
            <details key={b} open className={`${CARD} group p-3`}>
              <summary className="flex cursor-pointer list-none items-center justify-between">
                <span className="font-bold text-gray-900 dark:text-slate-100">{b}</span>
                <span className={`flex items-center gap-1 text-xs ${MUTED}`}>
                  {list.length} موظف
                  <ChevronDown size={14} className="transition group-open:rotate-180" />
                </span>
              </summary>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {list.map(({ employee, summary }) => {
                  const insight = insights.get(employee.staff_id);
                  return (
                    <div
                      key={employee.staff_id}
                      className={`rounded-xl border p-2.5 ${insightRing(insight)}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-gray-900 dark:text-slate-100">
                            {employee.name}
                          </div>
                          <div className={`text-[11px] ${MUTED}`}>{roleTag(employee).label}</div>
                        </div>
                        {summary.reviewDays ? (
                          <Pill tone="amber">{summary.reviewDays} يوم يحتاج مراجعة</Pill>
                        ) : (
                          <Pill tone="green">مكتمل</Pill>
                        )}
                      </div>
                      {insightFlags(insight)}
                      <div className="mt-2 flex items-center justify-between text-[11px]">
                        <span className={MUTED}>
                          {summary.workedDays} يوم حضور · {hoursText(summary.hours)} ساعة
                        </span>
                        <span className="flex gap-3">
                          <button
                            type="button"
                            onClick={() => onSmart(employee)}
                            className="font-bold text-amber-600 hover:underline dark:text-amber-400"
                          >
                            عدّل الشيفت/الفرع
                          </button>
                          <button
                            type="button"
                            onClick={() => setOpen(employee)}
                            className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            عرض الأيام ←
                          </button>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </details>
          );
        })}
      </Section>
      <Sheet open={Boolean(open)} onOpenChange={(next) => !next && setOpen(null)}>
        <SheetContent
          side="left"
          className="w-full overflow-y-auto bg-white text-gray-800 dark:bg-slate-950 dark:text-slate-200 sm:max-w-xl"
          dir="rtl"
        >
          {open ? (
            <EmployeeDays employee={open} data={data} onDecisionSaved={onDecisionSaved} />
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function EmployeeDays({
  employee,
  data,
  onDecisionSaved,
}: {
  employee: DrWaelEmployee;
  data: Data;
  onDecisionSaved: () => void;
}) {
  const canReview = useDayReviewAccess();
  const [review, setReview] = useState<DayReview | null>(null);
  const days = data.days
    .filter((day) => day.staff_id === employee.staff_id)
    .sort((a, b) => a.date.localeCompare(b.date));
  return (
    <div className="space-y-3 text-sm">
      <SheetTitle className="text-lg font-bold text-gray-900 dark:text-slate-100">
        {employee.name}
      </SheetTitle>
      <p className={`text-xs ${MUTED}`}>
        {employee.branch} · {cycleLabel(data.month_cycle)}
      </p>
      {days.length ? (
        <DataTable head={['التاريخ', 'اليوم', 'الحضور', 'الانصراف', 'الساعات', 'الحالة']}>
          {days.map((day) => {
            const kind = dayKind(day);
            return (
              <tr key={`${day.date}-${day.branch}`}>
                <Td>{day.date}</Td>
                <Td>{weekday(day.date)}</Td>
                <Td className="font-bold text-emerald-600">{cairoTime(day.first_in)}</Td>
                <Td className="font-bold text-rose-600">{cairoTime(day.last_out)}</Td>
                <Td>{day.hours ? hoursText(day.hours) : '—'}</Td>
                <Td>
                  <Pill tone={KIND_TONE[kind]}>{DAY_KIND_LABELS[kind]}</Pill>
                  {canReview && day.review ? (
                    <button
                      type="button"
                      className="btn-secondary mt-1 text-xs"
                      onClick={() =>
                        setReview({
                          staffId: employee.staff_id,
                          name: employee.name,
                          date: day.date,
                        })
                      }
                    >
                      مراجعة البصمة
                    </button>
                  ) : null}
                  {day.missing_punch && day.punches === 1 ? (
                    <span className="mr-1">
                      <Pill tone="amber">بصمة واحدة</Pill>
                    </span>
                  ) : null}
                  {day.other_branch ? (
                    <span className="mr-1">
                      <Pill tone="blue">بصم في {day.other_branch}</Pill>
                    </span>
                  ) : null}
                </Td>
              </tr>
            );
          })}
        </DataTable>
      ) : (
        <Empty label="مفيش أيام في الفترة دي" />
      )}
      <DayReviewSheet
        review={canReview ? review : null}
        onClose={() => setReview(null)}
        onDecisionSaved={onDecisionSaved}
      />
    </div>
  );
}

type DayReview = { staffId: string; name: string; date: string };

function useDayReviewAccess() {
  const { user } = useAuth();
  return (
    user?.role === 'general_manager' ||
    user?.role === 'executive_manager' ||
    hasPermission(user, 'manage_payroll')
  );
}

// What happened on a day under review, in one plain sentence.
function dayStory(day: DrWaelDay): string {
  switch (day.resolution) {
    case 'missing_checkout':
      return `فيه حضور ${cairoTime(day.first_in)}، ومفيش انصراف مؤكد`;
    case 'missing_checkin':
      return `فيه انصراف ${cairoTime(day.last_out)}، ومفيش حضور مؤكد`;
    case 'absence_review':
      return 'كان في الجدول وما بصمش خالص';
    case 'early_leave_review':
      return `مشي قبل الميعاد بـ ${day.early_leave_minutes} دقيقة (اشتغل ${minutesLabel(Number(day.hours || 0) * 60)})`;
    case 'late':
      return `اتأخر ${day.late_minutes} دقيقة`;
    case 'no_schedule':
      return 'مش في الجدول ومفيش بصمة';
    case 'off_day':
    case 'approved_time_off':
      return 'يوم أوف / إجازة ومستني اعتماد';
    case 'worked_on_off':
      return 'بصم في يوم أوف — محتاج تقرر يتحسب ولا لأ';
    case 'schedule_conflict':
      return 'فيه أكتر من جدول لليوم، اختار الجدول الصحيح';
    case 'very_late':
      return `تأخير ${day.late_minutes} دقيقة · دخول ${cairoTime(day.first_in)} · خروج ${cairoTime(day.last_out)}`;
    case 'needs_event_review':
      return 'بصمات متلخبطة — محتاج تراجعها';
    default:
      return day.first_in
        ? `حضر ${cairoTime(day.first_in)} · انصرف ${cairoTime(day.last_out)}`
        : day.last_out
          ? `فيه انصراف ${cairoTime(day.last_out)}، ومفيش حضور مؤكد`
          : 'ملخص اليوم مفيهوش دخول أو خروج';
  }
}

// The kind of decision a day needs, for the filter chips and the colour of its card.
type QueueKind = 'forgot' | 'absent' | 'early' | 'off' | 'other';
const QUEUE_KINDS: Record<QueueKind, { label: string; tone: Tone; edge: string }> = {
  forgot: { label: 'نسي بصمة', tone: 'amber', edge: 'border-r-amber-400' },
  absent: { label: 'ما بصمش', tone: 'red', edge: 'border-r-rose-400' },
  early: { label: 'مشي بدري / اتأخر', tone: 'violet', edge: 'border-r-violet-400' },
  off: { label: 'أوف من غير جدول', tone: 'gray', edge: 'border-r-slate-400' },
  other: { label: 'محتاج مراجعة', tone: 'blue', edge: 'border-r-sky-400' },
};
function queueKind(day: DrWaelDay): QueueKind {
  switch (day.resolution) {
    case 'missing_checkout':
    case 'missing_checkin':
      return 'forgot';
    case 'absence_review':
      return 'absent';
    case 'early_leave_review':
    case 'late':
      return 'early';
    case 'no_schedule':
    case 'off_day':
    case 'approved_time_off':
      return 'off';
    default:
      return 'other';
  }
}

const BUTTON_TONE = {
  primary:
    'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400',
  danger:
    'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20',
  neutral:
    'border border-gray-200 bg-white text-gray-800 hover:bg-gray-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700',
} as const;

// Days waiting for a decision, newest first. One click decides a plain day and the card leaves the
// list at once (it comes back with the reason if the save fails); late-only days are folded.
function ReviewQueue({
  groups,
  names,
  canReview,
  ledger,
  credit,
  onOpen,
  onDecisionSaved,
}: {
  groups: Array<{ date: string; days: DrWaelDay[] }>;
  names: Map<string, DrWaelEmployee>;
  canReview: boolean;
  ledger: DrWaelCreditLedger | null;
  credit: Map<string, DrWaelCreditRow>;
  onOpen: (day: DrWaelDay) => void;
  onDecisionSaved: () => void;
}) {
  const { openAt } = useContext(ReadingContext);
  const [gone, setGone] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [kindFilter, setKindFilter] = useState<QueueKind | 'all'>('all');
  const [showInfo, setShowInfo] = useState(false);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  const refreshTimer = useRef<number | null>(null);
  const key = (day: DrWaelDay) => `${day.staff_id}-${day.date}`;

  // Reload the page data once the decisions stop, not after every click.
  const scheduleRefresh = () => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => onDecisionSaved(), 2500);
  };
  useEffect(
    () => () => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    },
    []
  );

  const open = groups.flatMap((g) => g.days.filter((d) => d.review && !gone[key(d)]));
  const infoOnly = groups.flatMap((g) => g.days.filter((d) => !d.review));
  const counts = open.reduce<Record<string, number>>((acc, day) => {
    const kind = queueKind(day);
    acc[kind] = (acc[kind] || 0) + 1;
    return acc;
  }, {});
  const doneCount = Object.keys(gone).length;
  const total = open.length + doneCount;

  const decide = async (day: DrWaelDay, decision: QuickDayDecision, label: string) => {
    const k = key(day);
    const who = names.get(day.staff_id)?.name || 'موظف';
    setGone((g) => ({ ...g, [k]: `${who}: ${label}` }));
    setFailed((f) => ({ ...f, [k]: '' }));
    try {
      const result = await decideQuickDay(day.staff_id, day.date, decision);
      if (result.approved === false) {
        setGone((g) => ({ ...g, [k]: `${who}: ${label} (البصمة اتسجلت، واليوم فاضل للمراجعة)` }));
      }
      scheduleRefresh();
      return true;
    } catch (error) {
      setGone((g) => {
        const next = { ...g };
        delete next[k];
        return next;
      });
      setFailed((f) => ({
        ...f,
        [k]: error instanceof Error ? error.message : 'تعذّر حفظ القرار',
      }));
      return false;
    }
  };

  // The clear cases of a day: one obvious decision (forgot a punch → shift time; worked → approve).
  const obvious = (days: DrWaelDay[]) =>
    days
      .map((day) => ({ day, options: quickDayOptions(day) }))
      .filter(({ options }) => options.length === 1 && options[0].tone === 'primary');
  const decideAll = async (date: string, items: ReturnType<typeof obvious>) => {
    if (!window.confirm(`هيتنفّذ ${items.length} قرار واضح ليوم ${date}. تكمل؟`)) return;
    setBulkBusy(date);
    for (const { day, options } of items) await decide(day, options[0].decision, options[0].label);
    setBulkBusy(null);
  };

  const recent = Object.values(gone).slice(-3).reverse();

  return (
    <Section
      title="قرارات الحضور المستنية"
      subtitle="آخر 5 أيام · كل يوم جنبه القرار المناسب بضغطة، و«تفاصيل» للحالات المعقدة"
    >
      <div className={`${CARD} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-gray-900 dark:text-slate-100">
              {open.length}
            </span>
            <span className={`text-sm font-bold ${MUTED}`}>يوم مستني قرار</span>
          </div>
          {doneCount ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <Check size={14} /> خلّصت {doneCount} من {total}
            </span>
          ) : null}
        </div>
        {total ? (
          <div className="h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${Math.round((doneCount / total) * 100)}%` }}
            />
          </div>
        ) : null}
        <div className="flex flex-wrap gap-1.5">
          {(['all', ...(Object.keys(QUEUE_KINDS) as QueueKind[])] as const).map((kind) => {
            const count = kind === 'all' ? open.length : counts[kind] || 0;
            if (kind !== 'all' && !count) return null;
            const active = kindFilter === kind;
            return (
              <button
                key={kind}
                type="button"
                onClick={() => setKindFilter(kind)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition ${active ? ACTIVE : IDLE}`}
              >
                {kind === 'all' ? 'الكل' : QUEUE_KINDS[kind].label} · {count}
              </button>
            );
          })}
        </div>
        {!canReview ? (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
            القرارات للمدير العام أو اللي معاه صلاحية المرتبات — تقدر تشوف الحالات بس.
          </p>
        ) : null}
        {recent.length ? (
          <ul className="space-y-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            {recent.map((line) => (
              <li key={line} className="flex items-center gap-1">
                <Check size={12} /> {line}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {open.length === 0 ? (
        <div className={`${CARD} flex flex-col items-center gap-1 p-6 text-center`}>
          <Check className="text-emerald-500" size={28} />
          <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
            مفيش قرارات مستنية
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => {
            const days = group.days.filter(
              (d) =>
                d.review && !gone[key(d)] && (kindFilter === 'all' || queueKind(d) === kindFilter)
            );
            if (!days.length) return null;
            const clear = canReview ? obvious(days) : [];
            return (
              <div key={group.date} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className={`text-sm font-black ${PAGE_HEADING}`}>
                    {weekday(group.date)} · {group.date.slice(8, 10)}/{group.date.slice(5, 7)}
                    <span className={`ms-2 text-xs font-bold ${PAGE_MUTED}`}>
                      {days.length} قرار
                    </span>
                  </span>
                  {clear.length > 1 ? (
                    <button
                      type="button"
                      disabled={bulkBusy !== null}
                      onClick={() => void decideAll(group.date, clear)}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60 dark:bg-emerald-500/10 dark:text-emerald-300"
                    >
                      {bulkBusy === group.date ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Check size={13} />
                      )}
                      نفّذ الواضح ({clear.length})
                    </button>
                  ) : null}
                </div>
                <ul className="space-y-2">
                  {days.map((day) => {
                    const k = key(day);
                    const employee = names.get(day.staff_id);
                    const kind = QUEUE_KINDS[queueKind(day)];
                    const options = canReview ? quickDayOptions(day) : [];
                    const name = employee?.name || '—';
                    const note = ledger
                      ? dayCreditNote(
                          day,
                          credit.get(day.staff_id),
                          ledger.missing_limit,
                          ledger.missing_penalty
                        )
                      : null;
                    return (
                      <li
                        key={k}
                        className={`${CARD} border-r-4 ${kind.edge} flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between`}
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black ${TONES[kind.tone]}`}
                          >
                            {name
                              .replace(/^د\s*\/?\s*/, '')
                              .trim()
                              .charAt(0) || '؟'}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-black text-gray-900 dark:text-slate-100">
                                {name}
                              </span>
                              <Pill tone={kind.tone}>{kind.label}</Pill>
                              {employee && !employee.active ? (
                                <Pill tone="gray">ساب الشغل</Pill>
                              ) : null}
                              {day.other_branch ? (
                                <Pill tone="blue">
                                  بصم في {day.other_branch.replace('فرع ', '')}
                                </Pill>
                              ) : null}
                            </div>
                            <div className="text-[13px] text-gray-700 dark:text-slate-300">
                              {dayStory(day)}
                            </div>
                            <div
                              className={`flex flex-wrap items-center gap-x-2 text-[11px] ${MUTED}`}
                            >
                              <span>{day.branch.replace('فرع ', '')}</span>
                              {day.scheduled_start ? (
                                <span className="inline-flex items-center gap-0.5">
                                  <Clock size={11} /> {cairoTime(day.scheduled_start)}–
                                  {cairoTime(day.scheduled_end)}
                                </span>
                              ) : null}
                              {employee ? (
                                <button
                                  type="button"
                                  onClick={() => openAt(employee, day.date)}
                                  className="font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                                >
                                  عدّل الشيفت
                                </button>
                              ) : null}
                            </div>
                            {canReview ? <PunchReadingNote day={day} /> : null}
                            {note ? (
                              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-700 dark:text-violet-300">
                                <Gauge size={12} /> {note}
                              </div>
                            ) : null}
                            {failed[k] ? (
                              <div className="rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                                ما اتحفظش: {failed[k]}
                              </div>
                            ) : null}
                          </div>
                        </div>
                        {canReview ? (
                          <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:items-center">
                            {options.map((option) => (
                              <button
                                key={option.decision}
                                type="button"
                                disabled={bulkBusy !== null}
                                onClick={() => void decide(day, option.decision, option.label)}
                                className={`min-h-[40px] rounded-xl px-4 text-sm font-bold transition disabled:opacity-60 ${BUTTON_TONE[option.tone]} ${options.length === 1 ? 'col-span-2' : ''}`}
                              >
                                {option.label}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => onOpen(day)}
                              className={`min-h-[40px] rounded-xl px-3 text-sm font-bold ${options.length ? `text-xs underline ${MUTED}` : `col-span-2 ${BUTTON_TONE.neutral}`}`}
                            >
                              {options.length ? 'تفاصيل' : 'راجع التفاصيل'}
                            </button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      {infoOnly.length ? (
        <div className="mt-3">
          <button
            type="button"
            className={`text-xs font-bold underline ${PAGE_MUTED}`}
            onClick={() => setShowInfo((v) => !v)}
          >
            {showInfo ? 'إخفاء' : 'اعرض'} {infoOnly.length} يوم فيه تأخير بس (اتحسب تلقائي، مش محتاج
            قرار)
          </button>
          {showInfo ? (
            <ul className="mt-1 grid gap-1 text-[11px] md:grid-cols-2">
              {infoOnly.map((day) => (
                <li key={key(day)} className={PAGE_MUTED}>
                  {day.date.slice(5)} · {names.get(day.staff_id)?.name || '—'} ·{' '}
                  {day.late_minutes > 0 ? `متأخر ${day.late_minutes} د` : ''}
                  {day.early_leave_minutes > 0 ? ` · مشي بدري ${day.early_leave_minutes} د` : ''}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

type WeeklyAttendanceDecisions = {
  start: string;
  end: string;
  system: number;
  manager: number;
  recent: Array<{
    staff_id: string;
    name: string;
    attendance_date: string;
    decided_by: 'system' | 'manager';
    status: string;
  }>;
};

function WeeklyAttendanceReview({ onSaved }: { onSaved: () => void }) {
  const [report, setReport] = useState<WeeklyAttendanceDecisions | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [review, setReview] = useState<DayReview | null>(null);

  const [copyStatus, setCopyStatus] = useState('');

  async function copyReport() {
    if (!report) return;
    setCopyStatus('');
    const lines = report.recent.slice(0, 5).map((item) => {
      const url = new URL(window.location.pathname, window.location.origin);
      url.searchParams.set('staff', item.staff_id);
      url.searchParams.set('day', item.attendance_date);
      return `${item.name} · ${item.attendance_date} · ${item.decided_by === 'system' ? 'النظام' : 'المدير'}\n${url}`;
    });
    try {
      await navigator.clipboard.writeText([
        `ملخص الحضور · ${report.start} إلى ${report.end}`,
        `اعتماد النظام: ${report.system} · اعتماد المدير: ${report.manager}`,
        ...lines,
      ].join('\n'));
      setCopyStatus('اتنسخ الملخص للمشاركة');
    } catch {
      setCopyStatus('تعذر نسخ الملخص');
    }
  }

  async function loadReport() {
    setState('loading');
    try {
      const { data, error } = await supabase.rpc('get_dr_wael_weekly_decisions_v1');
      if (error || !data || !Array.isArray(data.recent)) throw new Error('weekly_decisions_unavailable');
      setReport(data as WeeklyAttendanceDecisions);
      setState('idle');
    } catch {
      setState('error');
    }
  }

  return (
    <section className={`${SOFT} space-y-2 p-3 text-xs`}>
      <button type="button" className="font-bold underline" disabled={state === 'loading'}
        onClick={() => void loadReport()}
      >
        {state === 'loading' ? 'جارٍ تحميل ملخص الأسبوع…' : report ? 'حدّث ملخص الأسبوع' : 'افتح ملخص الأسبوع'}
      </button>
      {state === 'error' ? <p role="alert">تعذر تحميل الملخص. جرّب تاني.</p> : null}
      {report ? (
        <>
          <p><bdi>{report.start}</bdi> إلى <bdi>{report.end}</bdi> · آخر اعتماد لكل موظف ويوم</p>
          <div className="flex flex-wrap gap-2">
            <Pill tone="green">النظام اعتمد {report.system}</Pill>
            <Pill tone="blue">المدير اعتمد {report.manager}</Pill>
          </div>
          <button type="button" className="font-bold underline" onClick={() => void copyReport()}>
            انسخ ملخص الرسالة
          </button>
          {copyStatus ? <p role="status">{copyStatus}</p> : null}
          {report.recent.length ? (
            <details>
              <summary className="cursor-pointer font-bold">راجع آخر {report.recent.length} قرار</summary>
              <ul className="mt-2 space-y-2">
                {report.recent.map((item) => (
                  <li key={`${item.staff_id}:${item.attendance_date}`}>
                    <button type="button" className="font-bold underline"
                      onClick={() => setReview({ staffId: item.staff_id, date: item.attendance_date, name: item.name })}
                    >
                      {item.name} · <bdi>{item.attendance_date}</bdi>
                    </button>
                    {' · '}{item.decided_by === 'system' ? 'النظام' : 'المدير'}
                    {item.status !== 'approved' ? ' · اليوم مفتوح للمراجعة حاليًا' : ''}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
      <DayReviewSheet review={review} onClose={() => setReview(null)} onDecisionSaved={() => {
        onSaved();
        void loadReport();
      }} />
    </section>
  );
}

function AttendanceDecisionOverview({
  data,
  branch,
  onNavigate,
  onOpenDecision,
  onDecisionSaved,
}: {
  data: Data;
  branch: string;
  onNavigate: (tab: Tab) => void;
  onOpenDecision: (staffId: string, date?: string) => void;
  onDecisionSaved: () => void;
}) {
  const canReviewDay = useDayReviewAccess();
  const names = new Map(data.employees.map((employee) => [employee.staff_id, employee.name]));
  const pending = data.days
    .filter((day) => day.date < data.today && matches(branch, day.branch)
      && day.status !== 'approved' && day.review)
    .sort((a, b) => a.date.localeCompare(b.date));
  const byEmployee = new Map<string, DrWaelDay[]>();
  for (const day of pending) {
    const days = byEmployee.get(day.staff_id) ?? [];
    days.push(day);
    byEmployee.set(day.staff_id, days);
  }
  const employeesWithIssues = [...byEmployee.entries()];
  const [showAll, setShowAll] = useState(false);
  const visibleEmployees = showAll ? employeesWithIssues : employeesWithIssues.slice(0, 3);
  return (
    <section className={`${CARD} mx-auto max-w-2xl space-y-3 p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-black">مركز مراجعة الحضور</h2>
          <p className={`mt-1 text-xs ${MUTED}`}>النطاق الحالي · القرارات حتى أمس</p>
        </div>
        <Pill tone={pending.length ? 'amber' : 'green'}>{pending.length ? 'يحتاج متابعة' : 'لا توجد معلقات'}</Pill>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Kpi label="أيام معلقة" value={String(pending.length)} tone={pending.length ? 'amber' : 'green'} />
        <Kpi label="موظفون يحتاجون مراجعة" value={String(byEmployee.size)} tone="violet" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={`min-h-[44px] rounded-xl p-2 text-xs font-bold ${IDLE}`} onClick={() => onNavigate('overtime')}>
          <Clock className="mx-auto mb-1" size={16} /> مراجعة الأوفر تايم
        </button>
        <button type="button" className={`min-h-[44px] rounded-xl p-2 text-xs font-bold ${IDLE}`} onClick={() => onNavigate('dashboard')}>
          <Users className="mx-auto mb-1" size={16} /> الموجودون الآن
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Pill tone={pending.length ? 'amber' : 'green'}>{byEmployee.size} موظف · {pending.length} يوم للمراجعة</Pill>
        <button type="button" className={`rounded-lg px-2 py-1 text-xs font-bold ${IDLE}`} onClick={() => onNavigate('salaries')}>
          موانع المرتبات
        </button>
        <button type="button" className={`rounded-lg px-2 py-1 text-xs font-bold ${IDLE}`} onClick={() => onNavigate('adjustments')}>
          تفاصيل الحوافز والخصومات
        </button>
      </div>
      {pending.length ? (
        <ul className="space-y-2">
          {visibleEmployees.map(([staffId, days]) => {
            const name = names.get(staffId) || 'موظف';
            const first = days[0];
            return (
              <li key={staffId} className={`${SOFT} space-y-2 p-3 text-xs`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><b>{name}</b> · {branchLabel(first.branch)} · {days.length} يوم</div>
                  {canReviewDay ? (
                    <button type="button" className={`min-h-[36px] rounded-lg px-3 font-bold ${BUTTON_TONE.primary}`}
                      aria-label={`افتح قرارات ${name}`}
                      onClick={() => onOpenDecision(staffId, first.date)}>
                      افتح القرار
                    </button>
                  ) : null}
                </div>
                <p className={MUTED}><bdi>{first.date}</bdi> · {dayStory(first)}</p>
                {days.length > 1 ? (
                  <details>
                    <summary className="cursor-pointer font-bold">باقي الأيام ({days.length - 1})</summary>
                    <ul className="mt-2 space-y-1">
                      {days.slice(1).map((day) => (
                        <li key={day.date} className="flex flex-wrap items-center justify-between gap-2">
                          <span><bdi>{day.date}</bdi> · {dayStory(day)}</span>
                          {canReviewDay ? (
                            <button type="button" className="min-h-[36px] font-bold underline"
                              aria-label={`افتح قرار ${name} يوم ${day.date}`}
                              onClick={() => onOpenDecision(staffId, day.date)}>
                              افتح القرار
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : <p className={`text-xs ${MUTED}`}>مفيش أيام حضور معلّقة في النطاق ده.</p>}
      {employeesWithIssues.length > 3 ? (
        <button type="button" className={`rounded-lg px-3 py-2 text-xs font-bold ${IDLE}`}
          onClick={() => setShowAll((open) => !open)}>
          {showAll ? 'عرض أول ٣ موظفين' : `عرض كل الموظفين (${employeesWithIssues.length})`}
        </button>
      ) : null}
      {canReviewDay ? <WeeklyAttendanceReview onSaved={onDecisionSaved} /> : null}
    </section>
  );
}

function DayReviewSheet({
  review,
  onClose,
  onDecisionSaved,
}: {
  review: DayReview | null;
  onClose: () => void;
  onDecisionSaved: () => void;
}) {
  return (
    <Sheet open={Boolean(review)} onOpenChange={(open) => !open && onClose()}>
      {review ? (
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-4xl" dir="rtl">
          <SheetTitle className="mb-4 pe-8">
            {review.name} · {review.date}
          </SheetTitle>
          <Suspense fallback={<Spinner label="جارٍ تجهيز مراجعة اليوم" />}>
            <AttendanceResolutionCenter
              key={`${review.staffId}:${review.date}`}
              initialDate={review.date}
              initialStaffId={review.staffId}
              initialTriage="all"
              embedded
              onDecisionSaved={onDecisionSaved}
            />
          </Suspense>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}

// The daily screen: the clear decisions in one click, then the rest one at a time with one recommended action.
const QUICK_GROUPS: Record<QuickGroup, string> = {
  stopped: 'غياب موظف موقوف أو مش شغال، من غير بصمة',
  forgot: 'نسيان بصمة في حدود السماح',
  shift: 'اشتغل على شيفت تاني من شيفتاته',
  small: `دقايق بسيطة (${QUICK_SMALL_MINUTES} د أو أقل)`,
  absence: 'غياب',
  minutes: 'تأخير أو انصراف بدري',
  other: 'أوف من غير جدول ومن غير بصمة',
};
// The same groups on the one-at-a-time card, where a rule did not cover the day.
const QUICK_ASK_GROUPS: Record<QuickGroup, string> = {
  stopped: 'موظف مش شغال',
  forgot: 'نسيان بصمة',
  shift: 'شيفت غير الجدول',
  small: 'دقايق بسيطة',
  absence: 'غياب',
  minutes: 'تأخير أو انصراف بدري',
  other: 'محتاج مراجعة',
};

const overtimeHours = (hours: number) => minutesLabel(Math.round(Number(hours || 0) * 60));

const VERDICT_TONE: Record<OvertimeVerdictTone, string> = {
  ok: 'text-emerald-700 dark:text-emerald-300',
  look: 'text-amber-700 dark:text-amber-300',
  doubt: 'text-rose-700 dark:text-rose-300',
};

const salesLine = (window?: { invoice_count: number | null; invoice_value: number | null }) =>
  window && window.invoice_count != null
    ? `${Number(window.invoice_count).toLocaleString('ar-EG')} فاتورة · ${Math.round(
        Number(window.invoice_value || 0)
      ).toLocaleString('ar-EG')} ج`
    : 'مش متاح';

// Who was inside and what was sold during the overtime, in as few lines as a decision needs.
function OvertimeEvidencePanel({
  evidence,
  openNames,
}: {
  evidence: OvertimeDecisionEvidenceV3;
  openNames: string[];
}) {
  if (!evidence.evidence_available)
    return (
      <p className={MUTED}>
        {evidence.warnings?.join(' · ') || evidence.reason || 'مفيش بيانات كفاية.'}
      </p>
    );
  const others = (evidence.staffing?.people || []).filter((person) => !person.is_current_employee);
  const sales = evidence.sales;
  return (
    <div className="space-y-1 rounded-lg border border-gray-200 p-2 dark:border-slate-700">
      <div>
        <b>مين كان معاه من فئته: </b>
        {others.length
          ? others
              .map(
                (person) =>
                  `${person.name} (${person.covers_full_window ? 'طول الوقت' : minutesLabel(person.overlap_minutes)})`
              )
              .join('، ')
          : 'محدش'}
      </div>
      {openNames.length ? (
        <div className={VERDICT_TONE.look}>
          <b>يومهم لسه مش معتمد: </b>
          {openNames.join('، ')}
        </div>
      ) : null}
      <div>
        <b>الفرع وقت الأوفر تايم: </b>
        {salesLine(sales?.branch_overtime)}
      </div>
      {sales?.employee_attribution_available ? (
        <div>
          <b>فواتيره: </b>
          وقت الأوفر تايم {salesLine(sales.employee_overtime)} · الساعة اللي قبلها{' '}
          {salesLine(sales.employee_last_hour)}
        </div>
      ) : (
        <div className={MUTED}>فواتير الموظف نفسه مش متاحة لفئته.</div>
      )}
      {evidence.warnings?.length ? (
        <div className={MUTED}>{evidence.warnings.join(' · ')}</div>
      ) : null}
    </div>
  );
}

const OVERTIME_ROWS_STEP = 5;

// The pending overtime of this pay cycle. Only what the evidence backs goes with the group; the rest one by one with why.
function OvertimeQuick({
  only,
  days,
  cycleStart,
  cycleEnd,
  employees,
}: {
  /** The employees the search found; null shows everyone. */
  only: ReadonlySet<string> | null;
  days: DrWaelDay[];
  cycleStart: string;
  cycleEnd: string;
  employees: ReadonlyMap<string, DrWaelEmployee>;
}) {
  const [rows, setRows] = useState<PendingOvertimeRow[] | null>(null);
  const [failedToLoad, setFailedToLoad] = useState(false);
  const [gone, setGone] = useState<Record<string, true>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [evidence, setEvidence] = useState<Record<string, OvertimeDecisionEvidenceV3>>({});
  const [evidenceFailed, setEvidenceFailed] = useState<Record<string, true>>({});
  const [open, setOpen] = useState<Record<string, true>>({});
  const [handled, setHandled] = useState(0);
  const [shown, setShown] = useState(OVERTIME_ROWS_STEP);
  // The days the manager asked someone to stay; null until loaded, nothing runs before.
  const [requests, setRequests] = useState<DrWaelOvertimeRequest[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [askForm, setAskForm] = useState({ staffId: '', from: '', to: '', note: '' });
  const [askError, setAskError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    listPendingOvertime(null)
      .then((next) => {
        if (alive) setRows(next);
      })
      .catch(() => {
        if (alive) setFailedToLoad(true);
      });
    fetchOvertimeRequests(addDays(cycleStart, -62), addDays(cycleEnd, 62))
      .then((next) => {
        if (alive) setRequests(next);
      })
      .catch(() => {
        // Without the list nothing is decided on its own: a requested day must never be rejected.
        if (alive) setFailedToLoad(true);
      });
    return () => {
      alive = false;
    };
  }, [cycleStart, cycleEnd]);
  const plan = useMemo(
    () =>
      overtimePlan(
        (rows || []).filter((row) => !only || only.has(row.staff_id)),
        days,
        cycleStart,
        cycleEnd
      ).filter((i) => !gone[i.row.id]),
    [rows, only, days, cycleStart, cycleEnd, gone]
  );
  const dayByKey = useMemo(
    () => new Map(days.map((day) => [`${day.staff_id}-${day.date}`, day])),
    [days]
  );
  const decide = useCallback(
    async (
      row: PendingOvertimeRow,
      decision: 'approved' | 'rejected',
      note?: string,
      minutes?: number
    ) => {
      setErrors((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
      try {
        const text =
          note || (decision === 'rejected' ? 'قرار سريع: مش بطلب مننا' : 'قرار سريع من البصمات');
        if (decision === 'approved') {
          const date = String(row.attendance_date).slice(0, 10);
          const facts = overtimeDayFacts(dayByKey.get(`${row.staff_id}-${date}`));
          if (!facts.cameAt || facts.afterMinutes == null || facts.afterMinutes <= 0) {
            throw new Error('راجع بصمات الدخول والخروج ونهاية الشيفت قبل اعتماد الإضافي.');
          }
          const cappedMinutes = Math.min(
            facts.afterMinutes,
            minutes ?? facts.afterMinutes,
            Math.round(Number(row.overtime_hours) * 60)
          );
          if (!Number.isFinite(cappedMinutes) || cappedMinutes <= 0) {
            throw new Error('مدة الإضافي غير صالحة للاعتماد.');
          }
          await decideOvertimeApprovalCapped(row.id, cappedMinutes, text);
        } else {
          await decideOvertimeApproval(row.id, decision, text);
        }
        setGone((current) => ({ ...current, [row.id]: true }));
        setHandled((n) => n + 1);
        return true;
      } catch (e) {
        setErrors((current) => ({ ...current, [row.id]: overtimeDecisionErrorText(e) }));
        return false;
      }
    },
    [dayByKey]
  );
  if (failedToLoad)
    return (
      <p
        role="alert"
        className="mx-auto max-w-2xl text-xs font-bold text-rose-700 dark:text-rose-300"
      >
        تعذر تحميل الأوفر تايم.
      </p>
    );
  if (!rows || (!plan.length && !handled)) return null;
  const openOf = (id: string) => overtimeOpenColleagues(days, evidence[id], employees);
  const dayFacts = (row: PendingOvertimeRow) =>
    overtimeDayFacts(dayByKey.get(`${row.staff_id}-${String(row.attendance_date).slice(0, 10)}`));
  const choiceOf = (row: PendingOvertimeRow) =>
    evidence[row.id] && requests
      ? overtimeAutoDecision(
          row,
          evidence[row.id],
          openOf(row.id),
          overtimeRequested(requests, row.staff_id, row.attendance_date)
        )
      : null;
  const askedFor = async (row: PendingOvertimeRow) => {
    const date = String(row.attendance_date).slice(0, 10);
    try {
      await setOvertimeRequest({ staffId: row.staff_id, from: date, to: date, note: null });
      await decide(row, 'approved', 'انت اللي طلبت منه يقعد');
    } catch (e) {
      setErrors((current) => ({ ...current, [row.id]: overtimeDecisionErrorText(e) }));
    }
  };
  const saveAsk = async () => {
    setAskError(null);
    const from = askForm.from || today;
    const to = askForm.to || from;
    if (!askForm.staffId) return setAskError('اختار الموظف');
    try {
      const id = await setOvertimeRequest({ staffId: askForm.staffId, from, to, note: askForm.note });
      setRequests((current) => [
        { id, staff_id: askForm.staffId, from_date: from, to_date: to, note: askForm.note || null },
        ...(current || []),
      ]);
      setAskForm({ staffId: '', from: '', to: '', note: '' });
      setAsking(false);
    } catch (e) {
      setAskError(e instanceof Error ? e.message : 'ما اتحفظش');
    }
  };
  const dropAsk = async (id: string) => {
    try {
      await cancelOvertimeRequest(id);
      setRequests((current) => (current || []).filter((r) => r.id !== id));
    } catch (e) {
      setAskError(e instanceof Error ? e.message : 'ما اتلغاش');
    }
  };
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const activeAsks = (requests || []).filter((r) => r.to_date >= today);
  const ask = plan
    .filter((item) => item.bucket !== 'day_first')
    .map((item) => ({ ...item, choice: choiceOf(item.row) }))
    .sort((a, b) => {
      const rank = (c: OvertimeAutoDecision | null) =>
        !c ? 3 : c.action === 'reject' ? 0 : c.action === 'approve' ? 1 : 2;
      return rank(a.choice) - rank(b.choice);
    });
  const waiting = plan.filter((item) => item.bucket === 'day_first');
  const older = rows.filter((row) => String(row.attendance_date).slice(0, 10) < cycleStart).length;
  const when = (date: string) =>
    `${weekday(date.slice(0, 10))} ${date.slice(8, 10)}/${date.slice(5, 7)}`;
  const factsLine = (row: PendingOvertimeRow) => {
    const facts = dayFacts(row);
    return [
      facts.shift ? `شيفته ${facts.shift}` : 'من غير شيفت محدد',
      facts.cameAt ? `دخل ${facts.cameAt}` : 'دخول ناقص',
      facts.leftAt ? `خرج ${facts.leftAt}` : null,
      facts.afterMinutes != null ? `قعد بعده ${minutesLabel(facts.afterMinutes)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  };
  const loadEvidence = async (id: string) => {
    if (evidence[id]) return;
    setEvidenceFailed((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    try {
      const result = await getOvertimeDecisionEvidenceV3(id);
      setEvidence((current) => ({ ...current, [id]: result }));
    } catch {
      setEvidenceFailed((current) => ({ ...current, [id]: true }));
    }
  };
  const toggleDetails = (id: string) => {
    if (open[id]) {
      setOpen((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }
    setOpen((current) => ({ ...current, [id]: true }));
    void loadEvidence(id);
  };
  return (
    <section className={`${CARD} mx-auto max-w-2xl space-y-3 border-r-4 border-r-amber-400 p-4`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-black text-gray-900 dark:text-slate-100">
          أوفر تايم مستني · {ask.length + waiting.length}
        </h2>
        {handled ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            <Check size={14} /> خلّصت {handled}
          </span>
        ) : null}
      </div>
      <div className={`${SOFT} space-y-2 p-3 text-xs`}>
        <div className="flex items-center justify-between gap-2">
          <b>طالب من حد يقعد بعد شيفته؟</b>
          <button
            type="button"
            onClick={() => setAsking((v) => !v)}
            className="font-bold text-emerald-700 underline underline-offset-2 dark:text-emerald-300"
          >
            {asking ? 'اقفل' : 'سجّل'}
          </button>
        </div>
        <p className={MUTED}>
          افتح دليل الحالة لمراجعة البصمات والتوصية. القرار بيتحفظ لما تختار الاعتماد أو الرفض.
        </p>
        {asking ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              aria-label="الموظف"
              value={askForm.staffId}
              onChange={(e) => setAskForm((f) => ({ ...f, staffId: e.target.value }))}
              className="min-h-[40px] rounded-lg border border-gray-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-900 sm:col-span-2"
            >
              <option value="">اختار الموظف</option>
              {[...employees.values()]
                .filter((e) => e.active)
                .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
                .map((e) => (
                  <option key={e.staff_id} value={e.staff_id}>
                    {e.name}
                  </option>
                ))}
            </select>
            <label className="flex items-center gap-1">
              من
              <input
                type="date"
                value={askForm.from || today}
                onChange={(e) => setAskForm((f) => ({ ...f, from: e.target.value }))}
                className="min-h-[40px] flex-1 rounded-lg border border-gray-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-900"
              />
            </label>
            <label className="flex items-center gap-1">
              لحد
              <input
                type="date"
                value={askForm.to || askForm.from || today}
                onChange={(e) => setAskForm((f) => ({ ...f, to: e.target.value }))}
                className="min-h-[40px] flex-1 rounded-lg border border-gray-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-900"
              />
            </label>
            <input
              type="text"
              placeholder="ليه؟ (اختياري) — جرد، زحمة، غياب حد…"
              value={askForm.note}
              onChange={(e) => setAskForm((f) => ({ ...f, note: e.target.value }))}
              className="min-h-[40px] rounded-lg border border-gray-200 bg-white px-2 dark:border-slate-700 dark:bg-slate-900 sm:col-span-2"
            />
            <button
              type="button"
              onClick={() => void saveAsk()}
              className={`min-h-[40px] rounded-xl px-3 text-sm font-bold sm:col-span-2 ${BUTTON_TONE.primary}`}
            >
              سجّل إني طالب منه
            </button>
          </div>
        ) : null}
        {activeAsks.length ? (
          <ul className="space-y-1">
            {activeAsks.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2">
                <span>
                  <b>{employees.get(r.staff_id)?.name || 'موظف'}</b> ·{' '}
                  {r.from_date === r.to_date ? when(r.from_date) : `${when(r.from_date)} → ${when(r.to_date)}`}
                  {r.note ? ` · ${r.note}` : ''}
                </span>
                <button
                  type="button"
                  aria-label="الغي الطلب"
                  onClick={() => void dropAsk(r.id)}
                  className="rounded p-1 text-gray-500 hover:text-rose-600"
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {askError ? (
          <p role="alert" className="font-bold text-rose-700 dark:text-rose-300">
            {askError}
          </p>
        ) : null}
      </div>
      {ask.slice(0, shown).map(({ row, why, choice }) => {
        const suggestReject = choice?.action === 'reject';
        const isOpen = Boolean(open[row.id]);
        const reason = choice?.why || why;
        const actualMinutes = dayFacts(row).afterMinutes;
        const approvalMinutes = Math.min(
          actualMinutes ?? 0,
          choice?.action === 'approve' ? choice.minutes ?? Infinity : Infinity,
          Math.round(Number(row.overtime_hours) * 60)
        );
        return (
          <div key={row.id} className={`${SOFT} space-y-1.5 p-2 text-xs`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <b>{row.staff_name}</b> · {when(row.attendance_date)} ·{' '}
                {overtimeHours(row.overtime_hours)}
                {row.overtime_amount != null ? ` · ${row.overtime_amount} ج` : ''}
              </span>
              <span className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void decide(
                    row,
                    'approved',
                    choice?.action === 'approve' ? choice.why : undefined,
                    choice?.action === 'approve' ? choice.minutes : undefined
                  )}
                  className={`rounded-lg px-3 py-1 font-bold ${suggestReject ? BUTTON_TONE.neutral : BUTTON_TONE.primary}`}
                >
                  {approvalMinutes > 0 ? `اعتمد ${minutesLabel(approvalMinutes)}` : 'راجع البصمات'}
                </button>
                <button
                  type="button"
                  onClick={() => void decide(row, 'rejected')}
                  className={`rounded-lg px-3 py-1 font-bold ${suggestReject ? BUTTON_TONE.primary : BUTTON_TONE.neutral}`}
                >
                  ارفض
                </button>
                <button
                  type="button"
                  onClick={() => void askedFor(row)}
                  className={`rounded-lg px-3 py-1 font-bold ${BUTTON_TONE.neutral}`}
                >
                  أنا اللي طلبت منه
                </button>
              </span>
            </div>
            <div className={MUTED}>{factsLine(row)}</div>
            {reason ? (
              <div
                className={`font-bold ${suggestReject ? 'text-rose-700 dark:text-rose-300' : 'text-amber-700 dark:text-amber-300'}`}
              >
                {reason}
              </div>
            ) : null}
            {errors[row.id] ? (
              <div role="alert" className="font-bold text-rose-700 dark:text-rose-300">
                {errors[row.id]}
              </div>
            ) : null}
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => toggleDetails(row.id)}
              className="font-bold text-emerald-700 underline underline-offset-2 dark:text-emerald-300"
            >
              {isOpen ? 'اخفي التفاصيل' : 'راجع الدليل والتوصية'}
            </button>
            {isOpen ? (
              evidence[row.id] ? (
                <OvertimeEvidencePanel
                  evidence={evidence[row.id]}
                  openNames={openOf(row.id).map(
                    (day) => employees.get(day.staff_id)?.name || 'موظف'
                  )}
                />
              ) : evidenceFailed[row.id] ? (
                <button
                  type="button"
                  onClick={() => void loadEvidence(row.id)}
                  className="font-bold text-rose-700 underline dark:text-rose-300"
                >
                  تعذر التحميل، جرّب تاني
                </button>
              ) : (
                <p className={MUTED}>بيحمل…</p>
              )
            ) : null}
          </div>
        );
      })}
      {ask.length > shown ? (
        <button
          type="button"
          onClick={() => setShown((n) => n + OVERTIME_ROWS_STEP)}
          className={`min-h-[36px] w-full rounded-xl px-3 text-xs font-bold ${BUTTON_TONE.neutral}`}
        >
          هات اللي بعدهم ({ask.length - shown})
        </button>
      ) : null}
      {waiting.length || older ? (
        <p className={`text-xs ${MUTED}`}>
          {waiting.length ? `${waiting.length} مستنيين اعتماد اليوم نفسه الأول. ` : ''}
          {older ? `${older} من فترات قديمة، بيظهروا لما تفتح الفترة بتاعتهم.` : ''}
        </p>
      ) : null}
    </section>
  );
}

// Change his shift from the decision card: the hours the punches show are filled in, any hours can be typed, and
// it lands on the day, a period, or from now on (ShiftScopePicker asks who asked for it, like every shift change).
// The employee picked from the dashboard or the search: what is left of his permissions and leave, so a decision
// about a missing hour or a day off is taken knowing it.
function FocusHeader({
  employee,
  today,
  cycleStart,
  cycleEnd,
  onClear,
}: {
  employee: DrWaelEmployee;
  today: string;
  cycleStart: string;
  cycleEnd: string;
  onClear: () => void;
}) {
  const [allowances, setAllowances] = useState<StaffAllowances | null>(null);
  useEffect(() => {
    let alive = true;
    setAllowances(null);
    fetchStaffAllowances(employee.staff_id, today, cycleStart, cycleEnd)
      .then((next) => {
        if (alive) setAllowances(next);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [employee.staff_id, today, cycleStart, cycleEnd]);
  const permissions = allowances?.permissions;
  const leave = allowances?.leave;
  return (
    <section className={`${CARD} space-y-2 border-r-4 border-r-indigo-400 p-4`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-lg font-black text-gray-900 dark:text-slate-100">
            {employee.name}
          </div>
          <div className={`text-xs ${MUTED}`}>
            {employee.branch} · {roleTag(employee).label} · كل قراراته المعلقة تحت واحد واحد
          </div>
        </div>
        <button
          type="button"
          onClick={onClear}
          className={`shrink-0 rounded-lg px-3 py-1 text-[11px] font-bold ${IDLE}`}
        >
          كل الموظفين
        </button>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        <span className={`${SOFT} px-2 py-1`}>
          الأذونات:{' '}
          {permissions
            ? `${permissions.used} من ${permissions.allowance} · ${minutesLabel(permissions.minutes)} من ${minutesLabel(permissions.minutesLimit)}`
            : '…'}
        </span>
        <span className={`${SOFT} px-2 py-1`}>
          الإجازة السنوية:{' '}
          {leave
            ? `فاضل ${leave.balance ?? '—'}${leave.entitlement ? ` من ${leave.entitlement}` : ''} يوم · الشهر ده ${leave.monthUsed} من ${leave.monthCap}`
            : '…'}
        </span>
      </div>
    </section>
  );
}

function QuickShiftChange({
  staffId,
  date,
  drift,
  scheduled,
  onApplied,
}: {
  staffId: string;
  date: string;
  drift: ShiftDrift | null;
  scheduled: { start: string; end: string } | null;
  onApplied: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(drift?.start || scheduled?.start || '');
  const [end, setEnd] = useState(drift?.end || scheduled?.end || '');
  const input = `rounded-lg px-2 py-1 text-xs ${IDLE}`;
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex min-h-[40px] w-full items-center justify-center gap-1 rounded-xl px-3 text-xs font-bold ${IDLE}`}
      >
        <Clock size={13} /> غيّر شيفته
        {drift ? (
          <span className="font-normal" dir="ltr">
            · البصمة بتقول {drift.start}–{drift.end}
          </span>
        ) : null}
      </button>
    );
  return (
    <div className={`${SOFT} space-y-2 p-3 text-xs`}>
      {drift ? (
        <p>
          آخر 4 أسابيع: <b>{drift.days} يوم من {drift.of}</b> ماشي على{' '}
          <b dir="ltr">
            {drift.start}–{drift.end}
          </b>{' '}
          والجدول {drift.scheduledStart}–{drift.scheduledEnd}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {drift || scheduled ? (
          <>
            {[drift ? { start: drift.start, end: drift.end } : null, scheduled]
              .filter((shift): shift is { start: string; end: string } => Boolean(shift))
              .map((shift) => (
                <button
                  key={`${shift.start}-${shift.end}`}
                  type="button"
                  dir="ltr"
                  aria-pressed={start === shift.start && end === shift.end}
                  onClick={() => {
                    setStart(shift.start);
                    setEnd(shift.end);
                  }}
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold ${start === shift.start && end === shift.end ? ACTIVE : IDLE}`}
                >
                  {shift.start}–{shift.end}
                </button>
              ))}
          </>
        ) : null}
        <label className="flex items-center gap-1">
          من
          <input
            type="time"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className={input}
          />
        </label>
        <label className="flex items-center gap-1">
          لحد
          <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={input} />
        </label>
      </div>
      {start && end ? (
        <ShiftScopePicker
          staffId={staffId}
          start={start}
          end={end}
          date={date}
          firstDate={drift && drift.start === start && drift.end === end ? drift.from : undefined}
          label={`كمّل بـ ${start}–${end}`}
          note="تغيير سريع للشيفت من صندوق القرارات"
          onApplied={(text) => {
            setOpen(false);
            onApplied(text);
          }}
        />
      ) : null}
      <button type="button" onClick={() => setOpen(false)} className={`text-[11px] underline ${MUTED}`}>
        قفل
      </button>
    </div>
  );
}

function DevicePunchCorrection({ day, onSaved }: {
  day: DrWaelDay;
  onSaved: () => void;
}) {
  const [punches, setPunches] = useState<Array<DrWaelPunch & { attendance_log_type?: string | null }> | null>(null);
  const [selected, setSelected] = useState('');
  const [reason, setReason] = useState('');
  const [replaceManual, setReplaceManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const punch = punches?.find((row) => row.event_id === selected);
  const isCheckout = (value?: string | null) => value === 'check_out' || value === 'out';
  const correctedType = isCheckout(punch?.attendance_log_type) ? 'check_in' : 'check_out';

  const open = async () => {
    setBusy(true);
    setError('');
    try {
      const rows: Array<DrWaelPunch & { attendance_log_type?: string | null }> =
        await fetchDrWaelDayPunches(day.date);
      setPunches(rows.filter((row) => row.staff_id === day.staff_id && row.event_id &&
        ['accepted', 'manual_review'].includes(row.interpretation_status || '') &&
        ['check_in', 'check_out'].includes(row.attendance_log_type || '')));
    } catch {
      setError('تعذّر تحميل بصمات الجهاز. جرّب تاني.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!punch?.event_id || !reason.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const { error: writeError } = await supabase.rpc('dr_wael_correct_device_punch_v1', {
        p_staff_id: day.staff_id,
        p_date: day.date,
        p_event_id: punch.event_id,
        p_new_type: correctedType,
        p_replace_manual: replaceManual,
        p_reason: reason.trim(),
      });
      if (writeError) {
        const message = writeError.message;
        const label = message.includes('punch_correction_manual_confirmation')
          ? 'فيه تسجيل يدوي من نفس النوع. راجعه واختار الاستبدال لو كان بديل للبصمة دي.'
          : message.includes('punch_correction_credit_needs_review') || message.includes('punch_correction_manual_not_unique')
            ? 'التسجيل اليدوي محتاج مراجعة قبل الاستبدال.'
            : message.includes('cycle_locked')
              ? 'دورة المرتبات مقفولة.'
              : 'التصحيح ما اتحفظش. حدّث اليوم وراجع الحالة والصلاحيات.';
        setError(label);
        return;
      }
      setPunches(null);
      setSelected('');
      setReason('');
      setReplaceManual(false);
      onSaved();
    } catch {
      setError('تعذّر التحقق من الحفظ. حدّث اليوم قبل إعادة المحاولة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${SOFT} space-y-2 p-3 text-xs`}>
      {punches === null ? (
        <button type="button" disabled={busy} className="min-h-[36px] font-bold underline"
          onClick={() => void open()}>
          {busy ? 'جارٍ تحميل البصمات…' : 'صحّح اتجاه بصمة الجهاز'}
        </button>
      ) : punches.length ? (
        <>
          <label className="block">
            بصمة الجهاز
            <select value={selected} disabled={busy} onChange={(event) => {
              setSelected(event.target.value);
              setReplaceManual(false);
            }} className={`ms-2 max-w-full rounded-lg p-2 ${IDLE}`}>
              <option value="">اختار البصمة</option>
              {punches.map((row) => (
                <option key={row.event_id} value={row.event_id}>
                  {cairoTime(row.punch_time)} · {isCheckout(row.attendance_log_type) ? 'انصراف' : 'حضور'}
                </option>
              ))}
            </select>
          </label>
          {punch ? (
            <>
              <p>التصحيح: {cairoTime(punch.punch_time)} · <b>{correctedType === 'check_in' ? 'حضور' : 'انصراف'}</b></p>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={replaceManual} disabled={busy}
                  onChange={(event) => setReplaceManual(event.target.checked)} />
                استبدل البصمة اليدوية البديلة من نفس النوع واسترجع رصيدها
              </label>
              <input aria-label="سبب تصحيح البصمة" placeholder="سبب التصحيح" value={reason} disabled={busy}
                onChange={(event) => setReason(event.target.value)} className={`w-full rounded-lg p-2 ${IDLE}`} />
              <button type="button" disabled={busy || !reason.trim()} onClick={() => void save()}
                className={`min-h-[36px] rounded-lg px-3 font-bold disabled:opacity-50 ${BUTTON_TONE.primary}`}>
                {busy ? 'جارٍ الحفظ…' : 'احفظ تصحيح البصمة'}
              </button>
            </>
          ) : null}
        </>
      ) : <p>مفيش بصمة جهاز قابلة للتصحيح في اليوم ده.</p>}
      {error ? <p role="alert" className={TONES.red}>{error}</p> : null}
    </div>
  );
}

function QuickDecisions({
  days,
  focus,
  preferredDate,
  cycleStart,
  cycleEnd,
  onClearFocus,
  today,
  readings,
  profiles,
  names,
  credit,
  missingLimit,
  evidenceReady,
  olderCount,
  onOlder,
  onReload,
}: {
  days: DrWaelDay[];
  /** One employee picked: all his open days, the clear ones too, come one by one. */
  focus: DrWaelEmployee | null;
  preferredDate?: string;
  cycleStart: string;
  cycleEnd: string;
  onClearFocus: () => void;
  today: string;
  readings: Map<string, PunchReading>;
  profiles: Map<string, ShiftProfile>;
  names: Map<string, DrWaelEmployee>;
  credit: Map<string, DrWaelCreditRow>;
  missingLimit: number;
  evidenceReady: boolean;
  olderCount: number;
  onOlder: (() => void) | null;
  onReload: () => void;
}) {
  const [done, setDone] = useState<Record<string, true>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [bulk, setBulk] = useState<{ at: number; total: number } | null>(null);
  const [handled, setHandled] = useState(0);
  const [origins, setOrigins] = useState<Record<string, ShiftOrigin>>({});
  const [shiftChanged, setShiftChanged] = useState<string | null>(null);
  const inFlight = useRef(new Set<string>());
  const bulkRunning = useRef(false);
  const refreshTimer = useRef<number | null>(null);
  const key = (day: DrWaelDay) => `${day.staff_id}-${day.date}`;
  // Days the automatic decider left with a reason; read again only when the set of open days changes (the
  // days array is rebuilt on every render of the page, its content is not).
  const [holds, setHolds] = useState<Map<string, DrWaelAutoHold>>(new Map());
  const [holdsFor, setHoldsFor] = useState<string | null>(null);
  const [holdsFailed, setHoldsFailed] = useState(false);
  const [holdsRetry, setHoldsRetry] = useState(0);
  const openDays = useMemo(() => quickReviewEvidenceKey(days, today), [days, today]);
  useEffect(() => {
    let live = true;
    setHoldsFor(null);
    setHoldsFailed(false);
    fetchDrWaelAutoHolds()
      .then((rows) => {
        if (live) {
          setHolds(new Map(rows.filter((row) => row.kind === 'day').map((row) => [`${row.staff_id}-${row.date}`, row])));
          setHoldsFor(openDays);
        }
      })
      .catch(() => {
        if (live) setHoldsFailed(true);
      });
    return () => {
      live = false;
    };
  }, [openDays, holdsRetry, evidenceReady]);
  const bulkReady = evidenceReady && holdsFor === openDays && !holdsFailed;

  // Fresh data has the final word, except for what is still saving.
  useEffect(() => {
    setDone((current) =>
      Object.fromEntries(
        Object.keys(current)
          .filter((k) => inFlight.current.has(k))
          .map((k) => [k, true as const])
      )
    );
  }, [days]);
  useEffect(
    () => () => {
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    },
    []
  );

  const flexible = useMemo(
    () => new Set([...names.values()].filter((e) => e.work_mode).map((e) => e.staff_id)),
    [names]
  );
  const stopped = useMemo(
    () =>
      new Set(
        [...names.values()]
          .filter((e) => !e.active || String(e.status || '').trim() === 'موقوف')
          .map((e) => e.staff_id)
      ),
    [names]
  );
  const plan = useMemo(
    () =>
      applyAutoHolds(
        quickPlan(
          days,
          today,
          readings,
          flexible,
          (staffId) => {
            const row = credit.get(staffId);
            return row ? missingLimit - row.missing_used : 0;
          },
          stopped
        ),
        holds
      ),
    [days, today, readings, flexible, credit, missingLimit, stopped, holds]
  );
  // Prioritize conflicting evidence and unresolved holds; otherwise oldest cases first.
  // This changes queue order only, never the underlying attendance/payroll decision.
  const planClear = focus ? [] : plan.clear;
  const planAsk = focus
    ? [...plan.clear, ...plan.ask].sort((a, b) => a.day.date.localeCompare(b.day.date))
    : orderQuickReview(plan.ask, new Set(holds.keys()));
  const clear = planClear.filter((item) => !done[key(item.day)]);
  const askAll = planAsk.filter((item) => !done[key(item.day)]);
  const ask = [
    ...askAll.filter((item) => !skipped.includes(key(item.day))),
    ...skipped.flatMap((k) => askAll.filter((item) => key(item.day) === k)),
  ];
  const current = ask.find((item) =>
    item.day.date === preferredDate && !skipped.includes(key(item.day))
  ) ?? ask[0];
  const left = clear.length + ask.length;
  const total = left + handled;

  const run = async (item: QuickItem, action: QuickAction, refresh = true) => {
    const k = key(item.day);
    if (inFlight.current.has(k) || (refresh && bulkRunning.current)) return false;
    inFlight.current.add(k);
    setDone((d) => ({ ...d, [k]: true }));
    setFailed((f) => {
      const next = { ...f };
      delete next[k];
      return next;
    });
    try {
      if (action.type === 'shift') {
        await applyDrWaelShiftChange({
          staffId: item.day.staff_id,
          start: action.start,
          end: action.end,
          mode: 'day',
          from: item.day.date,
          note: 'قرار سريع: اليوم على شيفت الموظف حسب البصمة',
          origin: origins[k] || null,
        });
      } else {
        await decideQuickDay(item.day.staff_id, item.day.date, action.decision);
      }
      setHandled((n) => n + 1);
      if (refresh) {
        if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
        refreshTimer.current = window.setTimeout(onReload, 2500);
      }
      return true;
    } catch (e) {
      setDone((d) => {
        const next = { ...d };
        delete next[k];
        return next;
      });
      setFailed((f) => ({ ...f, [k]: e instanceof Error ? e.message : 'تعذّر حفظ القرار' }));
      return false;
    } finally {
      inFlight.current.delete(k);
    }
  };

  const runClear = async () => {
    if (!bulkReady || bulkRunning.current || inFlight.current.size || clear.some((item) => item.primary?.type === 'shift' && !origins[key(item.day)])) return;
    bulkRunning.current = true;
    if (refreshTimer.current) {
      window.clearTimeout(refreshTimer.current);
      refreshTimer.current = null;
    }
    setConfirming(false);
    const items = clear;
    setBulk({ at: 0, total: items.length });
    let at = 0;
    try {
      for (const item of items) {
        if (item.primary) await run(item, item.primary, false);
        at += 1;
        setBulk({ at, total: items.length });
      }
    } finally {
      bulkRunning.current = false;
      setBulk(null);
      onReload();
    }
  };

  const groups = (Object.keys(QUICK_GROUPS) as QuickGroup[])
    .map((group) => ({ group, count: clear.filter((item) => item.group === group).length }))
    .filter((row) => row.count);
  const failures = planClear.filter((item) => failed[key(item.day)]);
  // A shift decision never runs in bulk without the answer: it decides له or عليه.
  const clearShifts = clear.filter((item) => item.primary?.type === 'shift');
  const unanswered = clearShifts.filter((item) => !origins[key(item.day)]).length;
  const answerAll = (origin: ShiftOrigin) =>
    setOrigins((current) => ({
      ...current,
      ...Object.fromEntries(clearShifts.map((item) => [key(item.day), origin])),
    }));
  const actionText = (action: QuickAction | null) => action?.label || '';
  const when = (date: string) => `${weekday(date)} ${date.slice(8, 10)}/${date.slice(5, 7)}`;

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      {focus ? (
        <FocusHeader
          employee={focus}
          today={today}
          cycleStart={cycleStart}
          cycleEnd={cycleEnd}
          onClear={onClearFocus}
        />
      ) : null}
      <div className={`${CARD} space-y-2 p-4`}>
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-gray-900 dark:text-slate-100">{left}</span>
            <span className={`text-sm font-bold ${MUTED}`}>قرار مستني منك</span>
          </div>
          {handled ? (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <Check size={14} /> خلّصت {handled}
            </span>
          ) : null}
        </div>
        {total ? (
          <div className="h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${Math.round((handled / total) * 100)}%` }}
            />
          </div>
        ) : null}
      </div>

      {!bulkReady && !bulk && left > 0 ? (
        <div role="status" className={`rounded-xl p-3 text-xs font-bold ${TONES.amber}`}>
          {holdsFailed ? 'تعذر قراءة أسباب إيقاف القرارات التلقائية. الاعتماد المجمع متوقف احتياطياً.'
            : 'أدلة البصمات والكريديت غير مكتملة. انتظر اكتمال التحميل أو حدّث الصفحة قبل الاعتماد المجمع.'}
          {holdsFailed ? <button type="button" className="ms-2 underline" onClick={() => setHoldsRetry((n) => n + 1)}>إعادة المحاولة</button> : null}
        </div>
      ) : null}
      {clear.length || bulk ? (
        <section className={`${CARD} space-y-3 border-r-4 border-r-emerald-400 p-4`}>
          <div>
            <h2 className="text-base font-black text-gray-900 dark:text-slate-100">
              {bulk ? `بينفّذ ${bulk.at} من ${bulk.total}…` : `${clear.length} قرار واضح`}
            </h2>
            {!bulk ? (
              <ul className={`mt-1 space-y-0.5 text-xs ${MUTED}`}>
                {groups.map((row) => (
                  <li key={row.group}>
                    {row.count} · {QUICK_GROUPS[row.group]}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {confirming && clearShifts.length > 1 ? (
            <div className={`${SOFT} space-y-1 px-2 py-2 text-xs`}>
              <b>{clearShifts.length} تغيير شيفت، كلهم:</b>
              <OriginChips value={null} onChange={answerAll} hideLabel />
            </div>
          ) : null}
          {confirming ? (
            <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
              {clear.map((item) => (
                <li key={key(item.day)} className={`${SOFT} space-y-1 px-2 py-1.5`}>
                  <div>
                    <b>{names.get(item.day.staff_id)?.name || '—'}</b> · {when(item.day.date)}:{' '}
                    {actionText(item.primary)}
                  </div>
                  <p className={MUTED}>{dayStory(item.day)}</p>
                  {item.why ? <p className={`text-xs font-bold ${TONES.amber}`}>{item.why}</p> : null}
                  {item.primary?.type === 'shift' ? (
                    <OriginChips
                      value={origins[key(item.day)] || null}
                      onChange={(origin) =>
                        setOrigins((current) => ({ ...current, [key(item.day)]: origin }))
                      }
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {!bulk ? (
            <div className="flex flex-wrap items-center gap-2">
              {confirming ? (
                <>
                  <button
                    type="button"
                    disabled={unanswered > 0 || !bulkReady || inFlight.current.size > 0}
                    onClick={() => void runClear()}
                    className={`min-h-[44px] flex-1 rounded-xl px-4 text-sm font-bold disabled:opacity-50 ${BUTTON_TONE.primary}`}
                  >
                    {unanswered > 0
                      ? `حدد مين طلب التغيير (فاضل ${unanswered})`
                      : `تمام، نفّذ الـ ${clear.length}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className={`min-h-[44px] rounded-xl px-4 text-sm font-bold ${BUTTON_TONE.neutral}`}
                  >
                    رجوع
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  disabled={!bulkReady || inFlight.current.size > 0}
                  className={`min-h-[44px] flex-1 rounded-xl px-4 text-sm font-bold disabled:opacity-50 ${BUTTON_TONE.primary}`}
                >
                  شوف ونفّذ
                </button>
              )}
            </div>
          ) : null}
          {failures.length ? (
            <ul className="space-y-1 text-[11px] font-bold text-rose-700 dark:text-rose-300">
              {failures.map((item) => (
                <li key={key(item.day)}>
                  {names.get(item.day.staff_id)?.name || '—'} · {when(item.day.date)}: ما اتحفظش (
                  {failed[key(item.day)]})
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {shiftChanged ? (
        <div role="status" className={`rounded-xl px-3 py-2 text-xs font-bold ${TONES.green}`}>
          {shiftChanged}
        </div>
      ) : null}
      {current && !bulk ? (
        <section className={`${CARD} space-y-3 border-r-4 border-r-violet-400 p-4`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-violet-700 dark:text-violet-300">
              {focus ? `قراراته واحد واحد · ${ask.length}` : `محتاج رأيك · ${ask.length}`}
            </h2>
            <span className={`text-xs ${MUTED}`}>{QUICK_ASK_GROUPS[current.group]}</span>
          </div>
          <div>
            <div className="text-lg font-black text-gray-900 dark:text-slate-100">
              {names.get(current.day.staff_id)?.name || '—'}
            </div>
            <div className={`text-xs ${MUTED}`}>
              {when(current.day.date)} · {current.day.branch.replace('فرع ', '')}
              {current.day.scheduled_start
                ? ` · جدوله ${cairoTime(current.day.scheduled_start)}–${cairoTime(current.day.scheduled_end)}`
                : ''}
            </div>
          </div>
          <p className="text-sm text-gray-800 dark:text-slate-200">{dayStory(current.day)}</p>
          {current.why ? (
            <p className="flex items-start gap-1 rounded-lg bg-violet-50 px-2 py-1.5 text-xs font-bold text-violet-900 dark:bg-violet-500/10 dark:text-violet-200">
              <Sparkles size={13} className="mt-0.5 shrink-0" /> {current.why}
            </p>
          ) : null}
          {failed[key(current.day)] ? (
            <p
              role="alert"
              className="rounded-lg bg-rose-50 px-2 py-1 text-xs font-bold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
            >
              ما اتحفظش: {failed[key(current.day)]}
            </p>
          ) : null}
          {current.primary?.type === 'shift' ? (
            <OriginChips
              value={origins[key(current.day)] || null}
              onChange={(origin) => setOrigins((all) => ({ ...all, [key(current.day)]: origin }))}
            />
          ) : null}
          {current.primary ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={!bulkReady || (current.primary.type === 'shift' && !origins[key(current.day)])}
              onClick={() => current.primary && void run(current, current.primary)}
              className={`min-h-[48px] rounded-xl px-4 text-sm font-bold disabled:opacity-50 ${current.secondary ? '' : 'sm:col-span-2'} ${BUTTON_TONE[current.primary.type === 'decide' ? current.primary.tone : 'primary']}`}
            >
              {actionText(current.primary)}
            </button>
            {current.secondary ? (
              <button
                type="button"
                disabled={!bulkReady}
                onClick={() => void run(current, current.secondary as QuickAction)}
                className={`min-h-[48px] rounded-xl px-4 text-sm font-bold disabled:opacity-50 ${BUTTON_TONE.neutral}`}
              >
                {actionText(current.secondary)}
              </button>
            ) : null}
          </div>
          ) : null}
          <DevicePunchCorrection key={`device:${key(current.day)}`} day={current.day} onSaved={() => {
            setShiftChanged('اتحفظ تصحيح البصمة. راجع النتيجة بعد التحديث.');
            onReload();
          }} />
          <QuickShiftChange
            key={`shift:${key(current.day)}`}
            staffId={current.day.staff_id}
            date={current.day.date}
            drift={profiles.get(current.day.staff_id)?.drift || null}
            scheduled={
              current.day.scheduled_start && current.day.scheduled_end
                ? {
                    start: cairoTime(current.day.scheduled_start),
                    end: cairoTime(current.day.scheduled_end),
                  }
                : null
            }
            onApplied={(text) => {
              setShiftChanged(`${names.get(current.day.staff_id)?.name || 'الموظف'}: ${text}`);
              onReload();
            }}
          />
          <button
            type="button"
            disabled={ask.length < 2}
            onClick={() =>
              setSkipped((list) => [
                ...list.filter((k) => k !== key(current.day)),
                key(current.day),
              ])
            }
            className={`w-full text-center text-xs font-bold underline disabled:opacity-40 ${MUTED}`}
          >
            بعدين، هات اللي بعده
          </button>
        </section>
      ) : null}

      {!left && !bulk ? (
        <div className={`${CARD} flex flex-col items-center gap-1 p-8 text-center`}>
          <Check className="text-emerald-500" size={32} />
          <p className="text-base font-black text-emerald-600 dark:text-emerald-400">
            خلصت كل القرارات
          </p>
        </div>
      ) : null}

      {olderCount && onOlder ? (
        <button
          type="button"
          onClick={onOlder}
          className={`w-full rounded-xl px-3 py-2 text-xs font-bold ${IDLE}`}
        >
          فيه {olderCount} قرار من الفترة اللي فاتت، افتحهم
        </button>
      ) : null}
    </div>
  );
}

function WorkDayTab({
  data,
  branch,
  names,
  onlyStaff,
  onDecisionSaved,
}: {
  data: Data;
  branch: string;
  names: Map<string, DrWaelEmployee>;
  onlyStaff: ReadonlySet<string> | null;
  onDecisionSaved: () => void;
}) {
  const canReview = useDayReviewAccess();
  const [date, setDate] = useState(data.today);
  const [review, setReview] = useState<DayReview | null>(null);
  const [punches, setPunches] = useState<DrWaelPunch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);
  useEffect(() => {
    const id = ++request.current;
    setPunches(null);
    setError(null);
    fetchDrWaelDayPunches(date)
      .then((rows) => {
        if (id === request.current) setPunches(rows);
      })
      .catch(() => {
        if (id === request.current) setError('تعذر تحميل بصمات اليوم');
      });
  }, [date, attempt]);
  const days = new Map(
    data.days.filter((day) => day.date === date).map((day) => [day.staff_id, day])
  );
  const rawRows = workDayRows(punches || []);
  const rawStaffIds = new Set(rawRows.map((row) => row.staffId));
  const resolvedOnly = [...days.values()]
    .filter((day) => !rawStaffIds.has(day.staff_id) && (day.first_in || day.last_out || day.review))
    .map((day) => ({
      key: day.staff_id,
      staffId: day.staff_id,
      name: names.get(day.staff_id)?.name || 'موظف',
      branch: day.branch,
      punches: [],
      events: [],
    }));
  const rows = [...rawRows, ...resolvedOnly]
    .filter(
      (row) =>
        matches(branch, row.branch) &&
        (!onlyStaff || (row.staffId ? onlyStaff.has(row.staffId) : false))
    )
    .sort(
      (a, b) => (Date.parse(a.punches[0]) || Infinity) - (Date.parse(b.punches[0]) || Infinity)
    );
  const quick = [
    [data.today, 'النهارده'],
    [addDays(data.today, -1), 'أمس'],
    [addDays(data.today, -2), 'أول أمس'],
  ] as const;
  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-2 p-2`}>
        <Chips
          label="اليوم"
          value={quick.some(([d]) => d === date) ? date : ''}
          onChange={setDate}
          options={quick}
        />
        <input
          type="date"
          className={`rounded-lg px-2 py-1 text-xs ${IDLE}`}
          value={date}
          max={data.today}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          aria-label="يوم محدد"
        />
      </div>
      <div className="flex items-center justify-between text-xs">
        <span className={`font-bold ${PAGE_HEADING}`}>
          {weekday(date)}، {date}
        </span>
        <span className={PAGE_MUTED}>البصمات حسب يوم الشيفت · البصمات غير المصنفة حسب تاريخها</span>
      </div>
      {error ? (
        <EmptyState label={error} error onRetry={() => setAttempt((n) => n + 1)} />
      ) : !punches ? (
        <Spinner label="جارٍ تحميل البصمات" />
      ) : !rows.length ? (
        <Empty label="مفيش سجلات حضور أو بصمات في اليوم ده" />
      ) : (
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => {
            const employee = row.staffId ? names.get(row.staffId) : undefined;
            const tag = roleTag(employee);
            const day = row.staffId ? days.get(row.staffId) : undefined;
            return (
              <div key={row.key} className={`${CARD} p-3`}>
                <div className="flex items-center justify-between">
                  <Pill tone={tag.tone}>
                    {tag.tone === 'green' ? <Bike size={11} /> : null}
                    {row.staffId ? tag.label : 'كود مش متربط'}
                  </Pill>
                  <span className={`text-[11px] ${MUTED}`}>{row.branch || '—'}</span>
                </div>
                <div className="mt-1.5 font-bold text-gray-900 dark:text-slate-100">{row.name}</div>
                <div className={`${SOFT} mt-2 flex justify-between px-3 py-1.5 text-xs`}>
                  <span>
                    <span className={MUTED}>الحضور: </span>
                    <b>{cairoTime(day?.first_in)}</b>
                  </span>
                  <span>
                    <span className={MUTED}>الانصراف: </span>
                    <b>{cairoTime(day?.last_out)}</b>
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <div className={MUTED}>ساعات الحضور المسجلة</div>
                    <b className="text-sm">
                      {day?.hours == null ? '—' : minutesLabel(Math.round(day.hours * 60))}
                    </b>
                  </div>
                  <div>
                    <div className={MUTED}>التأخير عن الموعد</div>
                    <b className="text-sm">{day ? `${day.late_minutes} دقيقة` : '—'}</b>
                  </div>
                </div>
                <div className={`mt-2 flex flex-wrap items-center gap-2 text-xs ${MUTED}`}>
                  <span>
                    الجدول: {cairoTime(day?.scheduled_start)} — {cairoTime(day?.scheduled_end)}
                  </span>
                  {day?.status === 'approved' ? (
                    <Pill tone="green">معتمد</Pill>
                  ) : day ? (
                    <Pill tone={day.review ? 'amber' : 'blue'}>
                      {DAY_KIND_LABELS[dayKind(day)]}
                    </Pill>
                  ) : (
                    <Pill tone="amber">لا يوجد سجل حضور في عرض الدورة</Pill>
                  )}
                </div>
                {row.punches.length > 0 ? (
                  <details className={`mt-2 text-[11px] ${MUTED}`}>
                    <summary className="cursor-pointer">
                      بصمات الجهاز ({row.punches.length})
                    </summary>
                    <ul className="mt-1 space-y-1">
                      {row.events.map((event, index) => (
                        <li key={event.event_id ?? index}>
                          <bdi>
                            {cairoDayOf(event.punch_time)} {cairoTime(event.punch_time)}
                          </bdi>
                          {' · '}
                          {event.interpretation_status === 'rejected'
                            ? 'مستبعدة من الاحتساب'
                            : event.interpreted_type === 'check_in'
                              ? 'دخول'
                              : event.interpreted_type === 'check_out'
                                ? 'خروج'
                                : 'تحتاج تفسير'}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                {canReview && row.staffId && day?.review ? (
                  <button
                    type="button"
                    className="btn-secondary mt-2 text-xs"
                    onClick={() =>
                      row.staffId && setReview({ staffId: row.staffId, name: row.name, date })
                    }
                  >
                    تعديل أو اعتماد اليوم
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      <DayReviewSheet
        review={canReview ? review : null}
        onClose={() => setReview(null)}
        onDecisionSaved={() => {
          onDecisionSaved();
          setAttempt((current) => current + 1);
        }}
      />
    </div>
  );
}

function EmployeesTab({
  employees,
  insights,
  onSmart,
}: {
  employees: DrWaelEmployee[];
  insights: Map<string, DrWaelInsight>;
  onSmart: (employee: DrWaelEmployee) => void;
}) {
  if (!employees.length) return <Empty label="مفيش موظفين" />;
  return (
    <Section title="الموظفين" subtitle={`${employees.length} موظف · جدول آخر 7 أيام لحد النهارده`}>
      <DataTable head={['الموظف', 'الفرع', 'النوع', 'آخر 7 أيام', 'الحالة']}>
        {employees.map((employee) => {
          const tag = roleTag(employee);
          return (
            <tr key={employee.staff_id}>
              <Td>
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${TONES.violet}`}
                  >
                    {employee.name.trim().charAt(0)}
                  </span>
                  <div>
                    <button
                      type="button"
                      onClick={() => onSmart(employee)}
                      className="font-bold text-gray-900 hover:text-indigo-600 dark:text-slate-100"
                    >
                      {employee.name}
                    </button>
                    <div className={`text-[11px] ${MUTED}`}>{tag.label}</div>
                    <button
                      type="button"
                      onClick={() => onSmart(employee)}
                      className="text-[11px] font-bold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      عدّل الشيفت والبيانات
                    </button>
                    {insightFlags(insights.get(employee.staff_id))}
                  </div>
                </div>
              </Td>
              <Td>{employee.branch}</Td>
              <Td>
                <Pill tone={employee.delivery ? 'green' : 'gray'}>
                  {employee.delivery ? 'توصيل' : 'عادي'}
                </Pill>
              </Td>
              <td className="px-3 py-2">
                <div className="flex flex-wrap gap-1">
                  {employee.week.map((d) => (
                    <span
                      key={d.date}
                      title={`${weekday(d.date)} ${d.date}`}
                      className={`rounded-md px-1.5 py-0.5 text-[10px] leading-4 ${d.off || !d.scheduled ? TONES.gray : TONES.blue}`}
                    >
                      <b>{weekday(d.date).replace('ال', '').slice(0, 3)}</b>{' '}
                      {!d.scheduled ? '—' : d.off ? 'راحة' : `${hhmm(d.start)}–${hhmm(d.end)}`}
                    </span>
                  ))}
                </div>
              </td>
              <Td>
                <Pill tone={employee.active ? 'green' : 'gray'}>
                  {employee.active ? 'نشط' : 'غير نشط'}
                </Pill>
              </Td>
            </tr>
          );
        })}
      </DataTable>
    </Section>
  );
}

function AdjustmentsTab({
  data,
  employees,
  names,
}: {
  data: Data;
  employees: DrWaelEmployee[];
  names: Map<string, DrWaelEmployee>;
}) {
  const [view, setView] = useState<'incentives' | 'deductions' | 'movements'>('incentives');
  const ids = new Set(employees.map((e) => e.staff_id));
  const totals = employees.map((e) => ({ employee: e, money: employeeMoney(e.staff_id, data) }));
  const manual = data.manual_entries.filter((row) => ids.has(row.staff_id));
  const movements = data.movements.filter((row) => ids.has(row.staff_id));
  const total = (pick: (m: ReturnType<typeof employeeMoney>) => number) =>
    money(totals.reduce((sum, row) => sum + pick(row.money), 0));
  return (
    <div className="space-y-3">
      <Chips<'incentives' | 'deductions' | 'movements'>
        label="القسم"
        value={view}
        onChange={setView}
        options={[
          ['incentives', 'الحوافز'],
          ['deductions', 'السلف والخصومات'],
          ['movements', 'حركات الحوافز والجزاءات'],
        ]}
      />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Kpi label="الحوافز الآلية" value={total((m) => m.automatedIncentives)} tone="green" />
        <Kpi label="مكافآت بمبلغ" value={total((m) => m.rewards)} tone="green" />
        <Kpi label="جزاءات بمبلغ" value={total((m) => m.penalties)} tone="red" />
        <Kpi label="سلف وخصومات يدوية" value={total((m) => m.manualDeductions)} tone="red" />
      </div>
      {view === 'incentives' ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {totals.map(({ employee, money: m }) => (
            <div key={employee.staff_id} className={`${CARD} p-3`}>
              <div className="flex items-center justify-between">
                <span className="font-bold text-gray-900 dark:text-slate-100">{employee.name}</span>
                <Pill tone={m.automatedIncentives ? 'violet' : 'gray'}>
                  {m.automatedIncentives ? money(m.automatedIncentives) : 'بدون حافز'}
                </Pill>
              </div>
              <div className={`text-[11px] ${MUTED}`}>{employee.branch}</div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px]">
                {(
                  [
                    ['الأداء', m.performanceIncentive],
                    ['التارجت', m.targetBonus],
                    ['مكافآت', m.rewards],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className={`${SOFT} px-2 py-1`}>
                    <div className={MUTED}>{label}</div>
                    <b>{money(value)}</b>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : view === 'deductions' ? (
        manual.length ? (
          <DataTable head={['الموظف', 'النوع', 'البند', 'المبلغ', 'السبب', 'التاريخ']}>
            {manual.map((row) => (
              <tr key={row.id}>
                <Td className="font-bold">{names.get(row.staff_id)?.name || '—'}</Td>
                <Td>
                  <Pill tone={row.kind === 'earning' ? 'green' : 'red'}>
                    {row.kind === 'earning'
                      ? 'إضافة'
                      : row.kind === 'deduction'
                        ? 'خصم / سلفة'
                        : 'تسوية'}
                    {row.reversal_of ? ' (عكس قيد)' : ''}
                  </Pill>
                </Td>
                <Td>{row.category}</Td>
                <Td
                  className={`font-bold ${row.signed_amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}
                >
                  {money(row.signed_amount)}
                </Td>
                <Td>{row.reason || '—'}</Td>
                <Td>{row.created_at.slice(0, 10)}</Td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <Empty label="مفيش سلف أو خصومات يدوية على مرتب الفترة دي" />
        )
      ) : movements.length ? (
        <DataTable head={['التاريخ', 'الموظف', 'النوع', 'السبب', 'المبلغ']}>
          {movements.map((row) => (
            <tr key={row.id}>
              <Td>{row.date}</Td>
              <Td className="font-bold">{names.get(row.staff_id)?.name || '—'}</Td>
              <Td>
                <Pill tone={row.type === 'reward' ? 'green' : 'red'}>
                  {row.type === 'reward' ? 'حافز' : 'جزاء'}
                </Pill>
              </Td>
              <td className="max-w-[260px] truncate px-3 py-2" title={row.reason || ''}>
                {row.reason || row.category || '—'}
              </td>
              <Td className="font-bold">{money(row.amount)}</Td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <Empty label="مفيش حركات بمبلغ في الفترة دي" />
      )}
    </div>
  );
}

function LeavesTab({ data, employees }: { data: Data; employees: DrWaelEmployee[] }) {
  const cards = employees
    .map((employee) => ({
      employee,
      rows: data.time_off.filter((row) => row.staff_id === employee.staff_id),
    }))
    .filter((card) => card.rows.length);
  if (!cards.length) return <Empty label="مفيش إجازات أو أذونات في الفترة دي" />;
  const days = (start: string, end: string) =>
    Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1;
  return (
    <Section title="الإجازات والأذونات" subtitle="الطلبات اللي بتلمس الفترة (من غير الملغية)">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(({ employee, rows }) => {
          const approved = rows.filter((row) => row.status === 'approved');
          return (
            <div key={employee.staff_id} className={`${CARD} p-3`}>
              <div className="font-bold text-gray-900 dark:text-slate-100">{employee.name}</div>
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                <div className={`${SOFT} px-2 py-1`}>
                  <div className={MUTED}>أيام معتمدة</div>
                  <b className="text-sm">
                    {approved
                      .filter((row) => !row.minutes)
                      .reduce(
                        (sum, row) =>
                          sum +
                          days(
                            row.start_date < data.cycle_start ? data.cycle_start : row.start_date,
                            row.end_date > data.cycle_end ? data.cycle_end : row.end_date
                          ),
                        0
                      )}
                  </b>
                </div>
                <div className={`${SOFT} px-2 py-1`}>
                  <div className={MUTED}>في الانتظار</div>
                  <b className="text-sm">{rows.length - approved.length}</b>
                </div>
              </div>
              <ul className="mt-2 space-y-1 text-[11px]">
                {rows.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center gap-1">
                    <Pill tone={row.status === 'approved' ? 'green' : 'amber'}>
                      {row.label || TIME_OFF_KINDS[row.kind] || row.kind}
                    </Pill>
                    <span>
                      {row.start_date === row.end_date
                        ? row.start_date
                        : isOpenEnded(row.end_date)
                          ? `من ${row.start_date} (مفتوحة لحد ما يرجع)`
                          : `${row.start_date} ← ${row.end_date}`}
                      {row.minutes ? ` · ${minutesLabel(row.minutes)}` : ''}
                    </span>
                    {row.status === 'approved' ? null : (
                      <span className={MUTED}>· في الانتظار</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

function ReportsTab({ data, employees }: { data: Data; employees: DrWaelEmployee[] }) {
  if (!employees.length) return <Empty label="مفيش موظفين" />;
  return (
    <Section title="تقارير الموظفين" subtitle={`ملخص كل موظف في ${cycleLabel(data.month_cycle)}`}>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {employees.map((employee) => {
          const s = summarizeEmployee(employee.staff_id, data.days);
          const stats: Array<[string, string, Tone]> = [
            ['أيام شغل', String(s.workedDays), 'gray'],
            ['الساعات', hoursText(s.hours), 'gray'],
            ['ساعات المرتب', hoursText(s.payableHours), 'green'],
            ['تأخير', `${s.lateDays} يوم · ${minutesLabel(s.lateMinutes)}`, 'amber'],
            ['غياب', String(s.absentDays), 'red'],
            ['مراجعة', `${s.reviewDays} · بصمة واحدة ${s.singlePunchDays}`, 'violet'],
          ];
          return (
            <div key={employee.staff_id} className={`${CARD} p-3`}>
              <div className="flex items-center justify-between">
                <span className="font-bold text-gray-900 dark:text-slate-100">{employee.name}</span>
                <span className={`text-[11px] ${MUTED}`}>{employee.branch}</span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px]">
                {stats.map(([label, value, tone]) => (
                  <div key={label} className={`${SOFT} px-2 py-1`}>
                    <div className={MUTED}>{label}</div>
                    <b className={VALUE_TONES[tone]}>{value}</b>
                  </div>
                ))}
              </div>
              <div className={`mt-1.5 text-[11px] ${MUTED}`}>
                راحة {s.offDays} · إجازة / إذن {s.timeOffDays} · انصراف مبكر{' '}
                {minutesLabel(s.earlyLeaveMinutes)}
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

type PayrollRow = {
  staffId: string;
  row: EmployeePayrollFinancialCompositionV2 | null;
  error: string | null;
  /** When the numbers shown were computed (the stored result, or this visit). */
  computedAt?: string | null;
  /** Shown from the stored result while a newer one is computed, or kept after a refresh failed. */
  stale?: boolean;
};

type PayrollPreview = {
  cycle: string;
  employees: DrWaelEmployee[];
  staff: DrWaelPayrollStaff[];
  rows: PayrollRow[];
  completedAt: number;
  durationMs: number;
};

const PAYROLL_PREVIEW_MAX_AGE_MS = 60_000;
const PAYROLL_CONCURRENCY = 3;
const PAYROLL_PAGE_SIZE = 12;
const PAYROLL_FILTERS = [
  ['all', 'الكل'],
  ['calculated', 'تم الحساب'],
  ['blocked', 'موانع الإقفال'],
  ['failed', 'تعذر الحساب'],
] as const;

const payrollMoney = (row: EmployeePayrollFinancialCompositionV2, value: number) =>
  cyclePayDisplay(row).settlement
    ? Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج'
    : money(value);
const rowDebts = (row: EmployeePayrollFinancialCompositionV2) => staffDebtTotals(row.manual_ledger?.entries);
/** The deductions that are not an advance, installment, savings circle or debt (those have their own columns). */
const otherDeductions = (row: EmployeePayrollFinancialCompositionV2) =>
  Math.round((Number(row.adjustments.deductions_total || 0) - staffDebtSum(rowDebts(row))) * 100) / 100;

function payrollErrorLabel(error: string | null) {
  if (error?.includes('not_authorized') || error?.includes('permission denied')) {
    return 'مفيش صلاحية مرتبات على الموظف ده';
  }
  if (error && /timeout|timed out|deadline/i.test(error)) return 'الحساب تجاوز المهلة';
  return 'تعذر تحميل النتيجة من محرك المرتبات';
}

function payrollBlockerLabel(blocker: Record<string, unknown>) {
  if (typeof blocker.label === 'string' && blocker.label.trim()) return blocker.label;
  const labels: Record<string, string> = {
    cycle_not_closed: 'الدورة لسه مفتوحة',
    delivery_attendance_pending: 'فيه أيام حضور دليفري بانتظار الاعتماد',
    delivery_overtime_pending: 'فيه أوفر تايم دليفري بانتظار الاعتماد',
    delivery_overtime_multiplier_missing: 'معامل حساب الأوفر تايم ناقص',
    delivery_activity_without_attendance_evidence: 'فيه أوردرات أو مشاوير بدون إثبات حضور',
  };
  return typeof blocker.code === 'string'
    ? labels[blocker.code] ?? blocker.code
    : 'مانع إقفال يحتاج مراجعة';
}

function SalariesTab({
  cycle,
  employees,
  cycleEmployees,
  owedStaff,
  payrollExcluded,
  attendanceDays,
  today,
  search,
  preview,
  onOpenDecision,
}: {
  cycle: string;
  employees: DrWaelEmployee[];
  cycleEmployees: DrWaelEmployee[];
  attendanceDays: DrWaelDay[];
  owedStaff: ReadonlySet<string>;
  payrollExcluded: ReadonlySet<string>;
  today: string;
  search: string;
  preview: { current: PayrollPreview | null };
  onOpenDecision: (staffId: string, date?: string) => void;
}) {
  const canReviewDay = useDayReviewAccess();
  const [allRows, setRows] = useState<PayrollRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportTotal, setExportTotal] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportRunning = useRef(false);
  const [loadError, setLoadError] = useState(false);
  const [completed, setCompleted] = useState<PayrollPreview | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [staff, setStaff] = useState<DrWaelPayrollStaff[]>([]);
  const [filter, setFilter] = useState<(typeof PAYROLL_FILTERS)[number][0]>('all');
  const [page, setPage] = useState(0);
  const [pending, setPending] = useState(0);
  // Whether this visit opened on stored numbers (then the run refreshes changes) or computes the cycle first time.
  const [fromStored, setFromStored] = useState(false);
  const [blockerFilter, setBlockerFilter] = useState<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  // False once the stored-results RPC turns out to be missing: then every employee goes to the engine directly.
  const cacheReady = useRef(true);
  const worked = useMemo(
    () => new Set([...staffWithPunches(attendanceDays), ...owedStaff]),
    [attendanceDays, owedStaff]
  );

  // Stored results show at once; only the missing or changed employees go to the engine again, a few at a time.
  const calculate = useCallback(async (
    roster: DrWaelPayrollStaff[],
    target: DrWaelPayrollStaff[],
    previous: PayrollRow[],
    controller: AbortController,
    startedAt: number,
  ) => {
    const { signal } = controller;
    const results = new Map(previous.map((row) => [row.staffId, row]));
    setPending(target.length);
    await mapWithConcurrency(target, PAYROLL_CONCURRENCY, async ({ staff_id: staffId }) => {
      if (signal.aborted) return;
      let result: PayrollRow;
      try {
        let row: EmployeePayrollFinancialCompositionV2;
        if (cacheReady.current) {
          try {
            row = await withPayrollRetry(() => refreshDrWaelPayrollRow(staffId, cycle, signal), { signal });
          } catch (err) {
            const missing = err instanceof Error
              && /PGRST202|Could not find the function|dr_wael_payroll_preview_refresh_v1/i.test(err.message);
            if (!missing) throw err;
            cacheReady.current = false;
            row = await getEmployeePayrollFinancialComposition(staffId, cycle, signal);
          }
        } else {
          row = await withPayrollRetry(() => getEmployeePayrollFinancialComposition(staffId, cycle, signal), { signal });
        }
        result = { staffId, row, error: null, computedAt: new Date().toISOString(), stale: false };
      } catch (err) {
        const error = err instanceof Error ? err.message : null;
        const kept = results.get(staffId);
        result = kept?.row ? { ...kept, stale: true, error } : { staffId, row: null, error };
      }
      if (!signal.aborted) {
        results.set(staffId, result);
        setRows([...results.values()]);
        setPending((left) => Math.max(0, left - 1));
      }
    });
    if (signal.aborted) return;
    const completedAt = Date.now();
    const snapshot = {
      cycle, employees, staff: roster, rows: [...results.values()], completedAt,
      durationMs: completedAt - startedAt,
    };
    preview.current = snapshot.rows.every(({ row }) => row !== null) ? snapshot : null;
    setCompleted(snapshot);
    setPending(0);
    setLoading(false);
  }, [cycle, employees, preview]);

  const load = useCallback(async (force = false) => {
    activeRequest.current?.abort();
    const controller = new AbortController();
    activeRequest.current = controller;
    const startedAt = Date.now();
    preview.current = null;
    setLoading(true);
    setCompleted(null);
    setLoadError(false);
    setStaff([]);
    setRows(null);
    setSelected(null);
    setPage(0);
    try {
      const [extra, stored] = await Promise.all([
        fetchDrWaelPayrollExtra(controller.signal),
        cacheReady.current
          ? fetchDrWaelPayrollCache(cycle, controller.signal).catch(() => [] as CachedPayrollRow[])
          : Promise.resolve([] as CachedPayrollRow[]),
      ]);
      if (controller.signal.aborted) return;
      const roster = payrollStaff(employees, extra, worked, payrollExcluded);
      const known = new Map(stored.map((row) => [row.staff_id, row]));
      const shown: PayrollRow[] = roster.flatMap(({ staff_id }) => {
        const hit = known.get(staff_id);
        return hit
          ? [{ staffId: staff_id, row: hit.payload, error: null, computedAt: hit.computed_at, stale: force || hit.stale }]
          : [];
      });
      setStaff(roster);
      setRows(shown);
      setFromStored(shown.some((row) => row.row));
      const fresh = new Set(shown.filter((row) => !row.stale).map((row) => row.staffId));
      await calculate(
        roster,
        roster.filter((employee) => !fresh.has(employee.staff_id)),
        shown,
        controller,
        startedAt
      );
    } catch {
      if (controller.signal.aborted) return;
      setLoadError(true);
      setLoading(false);
    }
  }, [cycle, employees, worked, payrollExcluded, calculate, preview]);

  useEffect(() => {
    const cached = preview.current;
    if (cached && cached.cycle === cycle && cached.employees === employees
      && Date.now() - cached.completedAt < PAYROLL_PREVIEW_MAX_AGE_MS) {
      setStaff(cached.staff);
      setRows(cached.rows);
      setCompleted(cached);
      setLoadError(false);
      setLoading(false);
    } else {
      void load();
    }
    return () => activeRequest.current?.abort();
  }, [cycle, employees, load, preview]);

  useEffect(() => setPage(0), [search]);

  function retryFailed() {
    if (loading || !allRows) return;
    const failedIds = new Set(allRows.filter((row) => !row.row).map((row) => row.staffId));
    const target = staff.filter((employee) => failedIds.has(employee.staff_id));
    if (!target.length) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    const previous = allRows.filter((row) => !failedIds.has(row.staffId));
    setRows(previous);
    setLoading(true);
    void calculate(staff, target, previous, controller, Date.now());
  }

  /** After a deduction is added or cancelled: compute that one employee again, keep everyone else as shown. */
  function refreshEmployee(staffId: string) {
    if (!allRows) return;
    const target = staff.filter((employee) => employee.staff_id === staffId);
    if (!target.length) return;
    if (loading) {
      // A full run is going: it may already be past this employee, so mark it and let the next visit pick it up.
      preview.current = null;
      return;
    }
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    void calculate(staff, target, allRows, controller, Date.now());
  }

  async function exportPayroll(staffId?: string) {
    if (exportRunning.current) return;
    exportRunning.current = true;
    setExportProgress(0);
    setExportError(null);
    try {
      if (staffId) {
        const { buildEmployeePayrollStatementPdf } = await import('@/lib/payroll/employeePayrollStatementPdf');
        const { pdf, fileName } = await buildEmployeePayrollStatementPdf(staffId, cycle);
        pdf.save(fileName);
      } else {
        const { downloadPayrollStatementArchive } = await import('@/lib/payroll/payrollStatementArchive');
        const extra = await fetchDrWaelPayrollExtra();
        const roster = payrollStaff(cycleEmployees, extra, worked, payrollExcluded);
        if (!roster.length) throw new Error('payroll_export_empty_roster');
        setExportTotal(roster.length);
        const failures = await downloadPayrollStatementArchive(roster, cycle, setExportProgress);
        if (failures.length === roster.length) {
          setExportError('السيرفر مشغول ومقدرناش نجهز الكشوف دلوقتي. جرّب تاني بعد شوية.');
        } else if (failures.length) {
          setExportError(`نزل الملف من غير كشوف: ${failures.join('، ')} (السيرفر كان مشغول). اضغط تاني عشان تنزّلهم.`);
        }
      }
    } catch {
      setExportError('تعذر تصدير كشوف الرواتب.');
    } finally {
      exportRunning.current = false;
      setExportProgress(null);
    }
  }

  /** One Excel sheet for the accountant: every branch with its employees, from the numbers shown here. */
  async function exportAccountantSheet() {
    if (exportRunning.current || !allRows) return;
    const computed = new Map(allRows.flatMap((r) => (r.row ? [[r.staffId, r.row] as const] : [])));
    const missing = staff.filter((employee) => !computed.has(employee.staff_id));
    if (missing.length) {
      setExportError(`لسه مفيش أرقام لـ: ${missing.map((e) => e.name).join('، ')}. استنى الحساب يخلص أو أعد المحاولة.`);
      return;
    }
    exportRunning.current = true;
    setExportError(null);
    try {
      const { accountantSheetSections, downloadAccountantSheet } = await import('@/lib/payroll/payrollAccountantSheet');
      await downloadAccountantSheet(accountantSheetSections(staff, computed), cycle);
    } catch {
      setExportError('تعذر تجهيز ملف الإكسيل.');
    } finally {
      exportRunning.current = false;
    }
  }

  const pendingDaysByStaff = useMemo(() => {
    const result = new Map<string, DrWaelDay[]>();
    for (const day of attendanceDays) {
      // The inline decision queue handles completed shifts awaiting review.
      if (day.date >= today || day.status === 'approved' || !day.review) continue;
      const days = result.get(day.staff_id) ?? [];
      days.push(day);
      result.set(day.staff_id, days);
    }
    for (const days of result.values()) days.sort((a, b) => a.date.localeCompare(b.date));
    return result;
  }, [attendanceDays, today]);
  const byId = new Map(staff.map((employee) => [employee.staff_id, employee]));
  const resultsById = new Map(allRows?.map((row) => [row.staffId, row]));
  const rows = allRows && staff.flatMap(({ staff_id, name }) => {
    const result = resultsById.get(staff_id);
    return result && matchesEmployeeSearch(name, search) ? [result] : [];
  });
  const blockerGroups = payrollBlockerGroups(rows ?? [], payrollBlockerLabel);
  const blockerStaff = blockerFilter
    ? new Set(blockerGroups.find((group) => group.label === blockerFilter)?.staffIds ?? [])
    : null;
  const filtered = (rows ?? []).filter(({ staffId, row }) => {
    if (blockerStaff) return blockerStaff.has(staffId);
    if (filter === 'failed') return !row;
    if (filter === 'blocked') return row && !row.frozen && row.blockers.length > 0;
    if (filter === 'calculated') return row && (row.frozen || row.blockers.length === 0);
    return true;
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAYROLL_PAGE_SIZE));
  const shownPage = Math.min(page, pageCount - 1);
  const visibleRows = filtered.slice(shownPage * PAYROLL_PAGE_SIZE, (shownPage + 1) * PAYROLL_PAGE_SIZE);
  const ok = (rows || []).flatMap((r) => (r.row ? [r.row] : []));
  const sum = (pick: (row: EmployeePayrollFinancialCompositionV2) => number) =>
    money(ok.reduce((total, row) => total + Number(pick(row) || 0), 0));
  const incentives = (row: EmployeePayrollFinancialCompositionV2) =>
    row.earnings.automated_incentives_total + row.earnings.list_incentive;
  const additions = (row: EmployeePayrollFinancialCompositionV2) =>
    row.earnings.manual_other_incentives + cyclePayDisplay(row).adjustments;
  const failed = (rows || []).filter((r) => !r.row).length;
  const blocked = ok.filter((row) => !row.frozen && row.blockers.length).length;
  const picked = rows?.find((r) => r.staffId === selected)?.row || null;
  const oldest = (rows || []).reduce<string | null>(
    (min, r) => (r.row && r.computedAt && (!min || r.computedAt < min) ? r.computedAt : min),
    null
  );
  const cairoClock = (value: string | number) =>
    new Date(value).toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' });
  const done = Math.max(0, staff.length - pending);
  // Every branch, whatever the branch filter shows: a cycle is saved and closed whole.
  const loadCycleStaff = async () => payrollStaff(cycleEmployees, await fetchDrWaelPayrollExtra(), worked, payrollExcluded);
  return (
    <div className="space-y-3">
      <Suspense fallback={null}>
        <PayrollCycleReviewPanel key={cycle} monthCycle={cycle} hideWhenEmpty loadStaff={loadCycleStaff} onClosed={() => void load(true)} />
        <PendingCompensationRequests names={new Map(cycleEmployees.map((e) => [e.staff_id, e.name]))} onChanged={refreshEmployee} />
      </Suspense>
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-2 p-3`}>
        <div className="flex items-center gap-2">
          <span className={`rounded-xl p-2 ${TONES.violet}`}>
            <Wallet size={18} />
          </span>
          <div>
            <h2 className="font-bold text-gray-900 dark:text-slate-100">كشف الرواتب</h2>
            <p className={`text-[11px] ${MUTED}`}>
              {cycleLabel(cycle)} · من محرك المرتبات المعتمد (معاينة لحد ما الفترة تتقفل)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void exportAccountantSheet()}
          disabled={loading || !allRows?.length || exportProgress !== null}
          title="ملف إكسيل واحد فيه كل فرع وموظفينه، تبعته للمحاسب يصرف منه"
          className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${TONES.green}`}
        >
          <FileSpreadsheet size={13} /> كشف المحاسب (Excel)
        </button>
        <button
          type="button"
          onClick={() => void exportPayroll()}
          disabled={exportProgress !== null}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold ${IDLE}`}
        >
          تنزيل كشوف كل الموظفين (ZIP)
        </button>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading}
          title="يحسب كل الموظفين من جديد حتى اللي ماتغيرش حاجة عندهم"
          className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold ${IDLE}`}
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> إعادة حساب الكل
        </button>
      </div>
      {exportProgress !== null ? (
        <p role="status" className={MUTED}>
          جارٍ تجهيز كشوف PDF · {exportProgress}{exportTotal ? ` من ${exportTotal}` : ''}
        </p>
      ) : null}
      {exportError ? <p role="alert" className={TONES.red}>{exportError}</p> : null}
      {loading && rows && pending > 0 ? (
        <div role="status" className={`${SOFT} space-y-1.5 px-3 py-2 text-xs ${MUTED}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {fromStored
                ? `بيحدّث ${pending} موظف اتغيرت بياناتهم · الباقي من آخر حساب`
                : `بيحسب ${pending} موظف لأول مرة في الدورة دي`}
            </span>
            <span className="font-bold tabular-nums">{done} / {staff.length}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-gray-200 dark:bg-slate-700" aria-hidden>
            <div
              className="h-full rounded-full bg-gradient-to-l from-indigo-500 to-violet-500 transition-[width] duration-300"
              style={{ width: `${staff.length ? Math.round((done / staff.length) * 100) : 0}%` }}
            />
          </div>
        </div>
      ) : completed ? (
        <p role="status" className={`text-xs ${MUTED}`}>
          الأرقام محدثة · آخر حساب {cairoClock(oldest ?? completed.completedAt)}
          {completed.durationMs > 1500 ? ` · التحديث خد ${Math.ceil(completed.durationMs / 1000)} ث` : ''}
          {' · '}{completed.rows.filter(({ row }) => row).length} من {completed.staff.length} موظف
        </p>
      ) : null}
      {!loading && allRows?.some((row) => !row.row) ? (
        <button type="button" className={`rounded-lg px-3 py-1.5 text-xs font-bold ${IDLE}`} onClick={retryFailed}>
          أعد حساب المتعذر فقط
        </button>
      ) : null}
      {loadError ? (
        <p role="alert" className={TONES.red}>تعذر تحميل قائمة موظفي المرتبات. أعد حساب الدورة للمحاولة مرة تانية.</p>
      ) : !rows ? (
        <Spinner label="جارٍ تحميل قائمة موظفي المرتبات…" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="إجمالي الأساسي" value={sum((r) => cyclePayDisplay(r).base)} />
            <Kpi label="الحوافز" value={sum(incentives)} tone="green" />
            <Kpi label="الأوفر تايم" value={sum((r) => r.earnings.approved_overtime)} tone="blue" />
            <Kpi label="إضافات وتسويات" value={sum(additions)} tone="blue" />
            <Kpi label="الخصومات" value={sum((r) => r.adjustments.deductions_total)} tone="red" />
            <Kpi label={loading || failed ? "صافي النتائج الظاهرة" : "صافي الإجمالي"} value={sum((r) => r.display_net_salary)} tone="violet" />
          </div>
          <PayrollCycleSummary
            rows={(rows || []).flatMap((r) => (r.row ? [{ name: byId.get(r.staffId)?.name || '', row: r.row }] : []))}
            partial={loading || failed > 0}
          />
          {failed || blocked ? (
            <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold ${TONES.amber}`}>
              <span>
                {blocked ? `${blocked} موظف لسه عنده حاجات بتمنع قفل المرتب. ` : ''}
                {failed ? `${failed} موظف تعذر حساب مرتبه. الإجماليات بتشمل الموظفين اللي اتحسبوا فقط.` : ''}
              </span>
              {blocked && filter !== 'blocked' ? (
                <button
                  type="button"
                  className="underline"
                  onClick={() => { setFilter('blocked'); setPage(0); }}
                >
                  عرض موانع الإقفال
                </button>
              ) : null}
            </div>
          ) : null}
          {blockerGroups.length ? (
            <section className={`${SOFT} space-y-2 p-3`} aria-label="ايه اللي مانع قفل المرتبات">
              <p className="text-xs font-bold text-gray-900 dark:text-slate-100">
                ايه اللي مانع القفل؟ اضغط على أي سبب يظهرلك الموظفين بتوعه
              </p>
              <div className="flex flex-wrap gap-1.5">
                {blockerGroups.map((group) => (
                  <button
                    key={group.label}
                    type="button"
                    aria-pressed={blockerFilter === group.label}
                    onClick={() => {
                      setBlockerFilter((current) => (current === group.label ? null : group.label));
                      setPage(0);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold ${blockerFilter === group.label ? TONES.violet : IDLE}`}
                  >
                    {group.label} · {group.staffIds.length}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          <div className="flex flex-wrap gap-2" role="group" aria-label="حالة حساب المرتبات">
            {PAYROLL_FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key && !blockerFilter}
                onClick={() => { setFilter(key); setBlockerFilter(null); setPage(0); }}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${filter === key && !blockerFilter ? TONES.violet : IDLE}`}
              >
                {label}
              </button>
            ))}
          </div>
          {visibleRows.length ? (
            <DataTable
              head={[
                'الموظف',
                'الفرع',
                'الأساسي',
                'الحوافز',
                'أوفر تايم',
                'إضافات',
                ...STAFF_DEBT_CATEGORIES.map((key) => STAFF_DEBT_LABELS[key]),
                'خصومات تانية',
                'الصافي',
                'ملاحظات',
              ]}
            >
              {visibleRows.map(({ staffId, row, error, stale }) => (
                <tr
                  key={staffId}
                  className="cursor-pointer hover:bg-gray-50 dark:hover:bg-slate-800/60"
                  onClick={() => row && setSelected(staffId)}
                >
                  <Td className="font-bold text-indigo-600 dark:text-indigo-400">
                    {row ? (
                      <button type="button" className="text-right hover:underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          if (canReviewDay && pendingDaysByStaff.has(staffId)) onOpenDecision(staffId);
                          else setSelected(staffId);
                        }}>
                        {byId.get(staffId)?.name}
                      </button>
                    ) : byId.get(staffId)?.name}
                    {row && canReviewDay && pendingDaysByStaff.has(staffId) ? (
                      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs">
                        <button type="button" className="font-bold underline"
                          onClick={(event) => { event.stopPropagation(); onOpenDecision(staffId); }}>
                          اعتماد المعلّقات ({pendingDaysByStaff.get(staffId)?.length})
                        </button>
                        <button type="button" className={MUTED}
                          onClick={(event) => { event.stopPropagation(); setSelected(staffId); }}>
                          كشف المرتب
                        </button>
                      </div>
                    ) : null}
                    {byId.get(staffId)?.active === false ? (
                      <span className="ms-1 align-middle"><Pill tone="gray">ساب الشغل</Pill></span>
                    ) : null}
                    {row && stale ? (
                      <span className={`block text-[10px] font-normal ${MUTED}`}>
                        {error ? 'آخر رقم محفوظ · التحديث اتعذر' : 'بيتحدّث…'}
                      </span>
                    ) : null}
                  </Td>
                  <Td className={MUTED}>{byId.get(staffId)?.branch}</Td>
                  {row ? (
                    <>
                      <Td className="font-bold">{payrollMoney(row, cyclePayDisplay(row).base)}</Td>
                      <Td className="text-emerald-600">{payrollMoney(row, incentives(row))}</Td>
                      <Td>{payrollMoney(row, row.earnings.approved_overtime)}</Td>
                      <Td>{payrollMoney(row, additions(row))}</Td>
                      {STAFF_DEBT_CATEGORIES.map((key) => {
                        const value = rowDebts(row)[key];
                        return (
                          <Td key={key} className="text-rose-600">
                            {value ? `-${money(value)}` : '—'}
                          </Td>
                        );
                      })}
                      <Td className="text-rose-600">
                        {otherDeductions(row) ? `-${money(otherDeductions(row))}` : '—'}
                      </Td>
                      <Td className="font-bold text-violet-600 dark:text-violet-400">
                        {payrollMoney(row, row.display_net_salary)}
                      </Td>
                      <Td>
                        <Pill tone={row.frozen ? 'green' : row.blockers?.length ? 'red' : 'gray'}>
                          {row.frozen
                            ? 'مقفول'
                            : row.blockers?.length
                              ? `${row.blockers.length} ناقص`
                              : 'معاينة'}
                        </Pill>
                        {!row.frozen && row.blockers.length ? (
                          <ul className="mt-1 max-w-64 list-inside list-disc text-xs">
                            {row.blockers.map((blocker, index) => {
                              if (blocker.code !== 'delivery_attendance_pending') {
                                return <li key={index}>{payrollBlockerLabel(blocker)}</li>;
                              }
                              const days = pendingDaysByStaff.get(staffId) ?? [];
                              const expected = Number(blocker.count);
                              const name = byId.get(staffId)?.name || 'الموظف';
                              return (
                                <li key={index}>
                                  {payrollBlockerLabel(blocker)}
                                  <ul className="mt-1 space-y-1">
                                    {days.map((day) => (
                                      <li key={day.date}>
                                        {canReviewDay ? (
                                          <button
                                            type="button"
                                            className="font-bold text-indigo-600 underline dark:text-indigo-300"
                                            aria-label={`راجع حضور ${name} يوم ${day.date}`}
                                            onClick={(event) => {
                                              event.stopPropagation();
                                              onOpenDecision(staffId, day.date);
                                            }}
                                          >
                                            راجع <bdi>{day.date}</bdi>
                                          </button>
                                        ) : <bdi>{day.date}</bdi>}
                                        <span className={`block ${MUTED}`}>{dayStory(day)}</span>
                                      </li>
                                    ))}
                                  </ul>
                                  {Number.isFinite(expected) && expected !== days.length ? (
                                    <span className={`block ${MUTED}`}>
                                      محرك المرتبات سجّل {expected} يوم، والمتاح في سجل البصمات {days.length}.
                                    </span>
                                  ) : null}
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </Td>
                    </>
                  ) : (
                    <td colSpan={12} className="px-3 py-2 text-xs font-bold text-rose-600">
                      {payrollErrorLabel(error)}
                    </td>
                  )}
                </tr>
              ))}
            </DataTable>
          ) : loading ? null : (
            <Empty label={staff.length ? 'مفيش موظفين مطابقين للبحث أو الحالة' : 'مفيش موظفين نشطين'} />
          )}
          {pageCount > 1 ? (
            <div className="flex items-center justify-center gap-3 text-xs">
              <button type="button" onClick={() => setPage(shownPage - 1)} disabled={shownPage === 0}>السابق</button>
              <span>صفحة {shownPage + 1} من {pageCount}</span>
              <button type="button" onClick={() => setPage(shownPage + 1)} disabled={shownPage === pageCount - 1}>التالي</button>
            </div>
          ) : null}
        </>
      )}
      <Sheet open={Boolean(picked)} onOpenChange={(next) => !next && setSelected(null)}>
        <SheetContent
          side="left"
          className="w-full overflow-y-auto bg-white text-gray-800 dark:bg-slate-950 dark:text-slate-200 sm:max-w-3xl"
          dir="rtl"
        >
          {picked && selected ? (
            <div className="space-y-4">
              <Payslip name={byId.get(selected)?.name || ''} cycle={cycle} row={picked} />
              {picked.frozen ? null : (
                <StaffDebtForm
                  key={selected}
                  staffId={selected}
                  cycle={cycle}
                  row={picked}
                  onChanged={() => refreshEmployee(selected)}
                />
              )}
              <Suspense fallback={null}>
                <PayrollEmployeeTools
                  key={`tools:${selected}`}
                  staffId={selected}
                  staffName={byId.get(selected)?.name || ''}
                  branch={byId.get(selected)?.branch || ''}
                  monthCycle={cycle}
                  locked={Boolean(picked.frozen)}
                  onChanged={() => refreshEmployee(selected)}
                />
              </Suspense>
              <button
                type="button"
                disabled={exportProgress !== null}
                onClick={() => void exportPayroll(selected)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${IDLE}`}
              >
                تنزيل كشف الموظف PDF
              </button>
              <button
                type="button"
                disabled={exportProgress !== null}
                onClick={() => void exportPayroll()}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${IDLE}`}
              >
                تنزيل كشوف كل الموظفين (ZIP)
              </button>
              {exportProgress !== null ? (
        <p role="status" className={MUTED}>
          جارٍ تجهيز كشوف PDF · {exportProgress}{exportTotal ? ` من ${exportTotal}` : ''}
        </p>
      ) : null}
              {exportError ? <p role="alert" className={TONES.red}>{exportError}</p> : null}
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-slate-100">
                  الكشف الكامل من تطبيق الإدارة
                </h3>
                <p className={`mb-2 text-[11px] ${MUTED}`}>
                  سعر الساعة والأوفر تايم، رصيد الإجازة السنوية، رصيد البصمة المنسية، الأذونات،
                  وللدليفري: دقايق الانضباط والأوردرات والمشاوير.
                </p>
                <PayrollTransparencyPanel staffId={selected} monthCycle={cycle} />
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** Take an advance, an installment, the savings circle or a debt off this cycle's salary, or cancel one. */
function StaffDebtForm({
  staffId,
  cycle,
  row,
  onChanged,
}: {
  staffId: string;
  cycle: string;
  row: EmployeePayrollFinancialCompositionV2;
  onChanged: () => void;
}) {
  const [category, setCategory] = useState<StaffDebtCategory>('cash_advance');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const entries = (row.manual_ledger?.entries ?? []) as Array<Record<string, unknown>>;
  const reversed = new Set(entries.map((entry) => entry.reversal_of).filter(Boolean) as string[]);
  const taken = entries.filter(
    (entry) =>
      entry.entry_kind === 'deduction' &&
      isStaffDebtCategory(entry.category) &&
      !reversed.has(String(entry.id))
  );
  const input = `rounded-lg px-2 py-1 text-xs ${IDLE}`;

  const save = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setMessage({ tone: 'red', text: 'اكتب المبلغ الأول' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await createPayrollManualEntry({
        staffId,
        monthCycle: cycle,
        kind: 'deduction',
        category,
        amount: value,
        reason: note.trim().length >= 3 ? `${STAFF_DEBT_LABELS[category]}: ${note.trim()}` : STAFF_DEBT_LABELS[category],
      });
      setAmount('');
      setNote('');
      setMessage({ tone: 'green', text: `اتخصم ${money(value)} ${STAFF_DEBT_LABELS[category]} · المرتب بيتحسب تاني` });
      onChanged();
    } catch (error) {
      setMessage({ tone: 'red', text: error instanceof Error ? error.message : 'الخصم ماتسجلش' });
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await reversePayrollManualEntry(id, 'اتلغى من كشف الرواتب');
      setMessage({ tone: 'green', text: 'الخصم اتلغى · المرتب بيتحسب تاني' });
      onChanged();
    } catch (error) {
      setMessage({ tone: 'red', text: error instanceof Error ? error.message : 'الإلغاء ماتسجلش' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`${SOFT} space-y-2 p-3`}>
      <h3 className="text-sm font-bold text-gray-900 dark:text-slate-100">سلف وأقساط وجمعية وديون</h3>
      <Chips<StaffDebtCategory>
        label="النوع"
        value={category}
        onChange={setCategory}
        options={STAFF_DEBT_CATEGORIES.map((key) => [key, STAFF_DEBT_LABELS[key]] as [StaffDebtCategory, string])}
      />
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="number"
          min={0}
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="المبلغ"
          aria-label="مبلغ الخصم"
          className={`w-28 ${input}`}
        />
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="ملاحظة (اختياري) · مثلًا: فاضل 3000"
          aria-label="ملاحظة الخصم"
          className={`min-w-0 flex-1 ${input}`}
        />
        <button
          type="button"
          disabled={busy || !amount}
          onClick={() => void save()}
          className={`rounded-lg px-4 py-1.5 text-xs font-bold disabled:opacity-50 ${ACTIVE}`}
        >
          {busy ? 'جارٍ الحفظ…' : 'اخصم من المرتب'}
        </button>
      </div>
      {message ? (
        <p role={message.tone === 'red' ? 'alert' : 'status'} className={`rounded-lg px-2 py-1 text-xs font-bold ${TONES[message.tone]}`}>
          {message.text}
        </p>
      ) : null}
      {taken.length ? (
        <ul className="space-y-1 text-xs">
          {taken.map((entry) => (
            <li key={String(entry.id)} className="flex items-center justify-between gap-2">
              <span>
                <b>{STAFF_DEBT_LABELS[entry.category as StaffDebtCategory]}</b> · {money(Math.abs(Number(entry.signed_amount) || 0))}
                {entry.reason ? <span className={`ms-1 ${MUTED}`}>({String(entry.reason)})</span> : null}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void cancel(String(entry.id))}
                className={`text-[11px] underline ${MUTED}`}
              >
                إلغاء
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Payslip({
  name,
  cycle,
  row,
}: {
  name: string;
  cycle: string;
  row: EmployeePayrollFinancialCompositionV2;
}) {
  const shown = cyclePayDisplay(row);
  const debts = rowDebts(row);
  const lines: Array<[string, number]> = [
    ['الراتب الأساسي', shown.base],
    ['حافز الأداء', row.earnings.performance_incentive_included_in_automated_total],
    ['حافز التارجت', row.earnings.target_bonus_included_in_automated_total],
    [
      'حوافز آلية أخرى',
      row.earnings.automated_incentives_total -
        row.earnings.performance_incentive_included_in_automated_total -
        row.earnings.target_bonus_included_in_automated_total,
    ],
    ['حافز اللستة والرواكد', row.earnings.list_incentive],
    ['الأوفر تايم المعتمد', row.earnings.approved_overtime],
    ['حوافز يدوية', row.earnings.manual_other_incentives],
    ['تسويات', shown.adjustments],
    ['خصم عجز / صلاحية', -row.adjustments.expiry_shortage_deduction],
    ['خصم عام على الفرع', -row.adjustments.branch_general_deduction],
    ['خصم فردي', -row.adjustments.individual_deduction],
    ...STAFF_DEBT_CATEGORIES.map((key) => [STAFF_DEBT_LABELS[key], -debts[key]] as [string, number]),
    ['خصومات أخرى', -Math.round((Number(row.adjustments.other_deduction || 0) - staffDebtSum(debts)) * 100) / 100],
  ];
  return (
    <div className="space-y-3 text-sm">
      <SheetTitle className="text-lg font-bold text-gray-900 dark:text-slate-100">
        قسيمة مرتب · {name}
      </SheetTitle>
      <p className={`flex items-center gap-1 text-xs ${MUTED}`}>
        <CalendarDays size={13} /> {cycleLabel(cycle)}
      </p>
      {shown.settlement && (
        <p className={`rounded-lg p-2 text-xs ${SOFT}`}>
          سعر الساعة الشهرية لهذه الدورة {money(shown.settlement.rate)} · الأساسي يشمل فرق السعر {payrollMoney(row, shown.settlement.amount)}
        </p>
      )}
      <dl className="space-y-1.5">
        {lines
          .filter(([, value]) => Number(value || 0) !== 0)
          .map(([label, value]) => (
            <div key={label} className={`${SOFT} flex justify-between px-3 py-2 text-xs`}>
              <dt className="font-bold">{label}</dt>
              <dd className={`font-bold ${value < 0 ? 'text-rose-600' : ''}`}>{payrollMoney(row, value)}</dd>
            </div>
          ))}
      </dl>
      <div
        className={`flex justify-between rounded-xl px-3 py-3 text-base font-bold ${TONES.violet}`}
      >
        <span>الصافي {row.frozen ? '(مقفول)' : '(معاينة)'}</span>
        <span>{payrollMoney(row, row.display_net_salary)}</span>
      </div>
      {shown.settlement && (
        <p className={`text-xs ${MUTED}`}>الصرف بعد استبعاد الكسور {money(Math.trunc(Math.round(row.display_net_salary * 100) / 100))}</p>
      )}
      {row.blockers?.length ? (
        <p className={`flex items-center gap-1 text-xs ${MUTED}`}>
          <Clock size={13} /> فيه {row.blockers.length} حاجة لسه بتمنع قفل المرتب (راجعها في صفحة
          المرتبات).
        </p>
      ) : null}
    </div>
  );
}
