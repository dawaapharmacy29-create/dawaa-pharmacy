import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, FileSpreadsheet, Loader2, RefreshCw, Save, Upload } from 'lucide-react';
import { toast } from 'sonner';
import {
  EmptyState,
  MiniBox,
  Panel,
  SectionTitle,
} from '@/components/dashboard/DashboardPrimitives';
import { cairoToday } from '@/lib/evaluationLab/reviewSamples';
import {
  applyDailyCap,
  buildTodayTasks,
  listTasks,
  refreshTaskPurchasesForExport,
  loadSheetContext,
  loadOverview,
  loadTaskSettings,
  reassignTask,
  saveLeadSettings,
  saveTaskSettings,
  submitSheet,
  type DailyTask,
  type Overview,
  type TaskMember,
  type TaskSettings,
} from '@/lib/customerServiceTasks/api';
import { isOutdatedInactivityTask } from '@/lib/customerServiceTasks/purchaseRecency';
import { loadMyProgress } from '@/lib/customerServiceTasks/focus';
import {
  OUTCOME_CHOICES,
  REASON_CHOICES,
  SOURCE_LABELS,
  choiceLabel,
  sourceLabel,
  type DoctorCase,
  type SheetProblem,
  type TaskUpdate,
} from '@/lib/customerServiceTasks/tasks';
import { buildTaskWorkbook, readTaskWorkbook } from '@/lib/customerServiceTasks/sheet';
import CsCompetitionTab from '@/components/customerService/CsCompetitionTab';
import MorningChecklist from '@/components/customerService/MorningChecklist';
import MorningFilesTab from '@/components/customerService/MorningFilesTab';
import MorningPurchasesTab from '@/components/customerService/MorningPurchasesTab';
import GroupsTab from '@/components/customerService/GroupsTab';
import MorningSteps, { morningSteps } from '@/components/customerService/MorningSteps';
import {
  loadOnboarding,
  submitOnboarding,
  type OnboardingUpdate,
} from '@/lib/customerServiceTasks/onboarding';
import MorningTransfersTab from '@/components/customerService/MorningTransfersTab';
import ReturnsFollowTab from '@/components/customerService/ReturnsFollowTab';
import DoctorEntryErrorsTab from '@/components/customerService/DoctorEntryErrorsTab';
import CsLeadChecklist from '@/components/customerService/CsLeadChecklist';
import { loadQuality, type QualityTeamRow } from '@/lib/customerServiceTasks/quality';
import CsHint, { CsFold } from '@/components/customerService/CsHint';
import { buildUncodedNoteTasks } from '@/lib/customerServiceTasks/morning';
import { useAuth } from '@/hooks/useAuth';
import { normalizeRole } from '@/lib/core/permissionSystem';

// شيت مهام خدمة العملاء اليومي: كل واحد في الفريق بيحمّل مهامه الصبح، يشتغل على الإكسيل، ويرفعه آخر اليوم.
// اللي يفتح الصفحة لأي حد تاني هو مفتاح customer_service_daily_tasks من صلاحيات الحسابات، والإدارة بمفتاح _manage.

// تبويبات المسئولة بس بتتحمّل لما تتفتح، عشان الصفحة تفضل خفيفة على الفريق (وحد حجم الصفحة ١٠٠ ك.ب).
const IncubationTab = lazy(() => import('@/components/customerService/IncubationTab'));
const HeldInvoicesTab = lazy(() => import('@/components/customerService/HeldInvoicesTab'));
const QualityTab = lazy(() => import('@/components/customerService/QualityTab'));
const RoutingTab = lazy(() => import('@/components/customerService/RoutingTab'));
const LeadDashboardTab = lazy(() => import('@/components/customerService/LeadDashboardTab'));
const FocusTab = lazy(() => import('@/components/customerService/FocusTab'));
const LeadCustomersTab = lazy(() => import('@/components/customerService/LeadCustomersTab'));
const LeadReportsTab = lazy(() => import('@/components/customerService/LeadReportsTab'));
const MyResultsTab = lazy(() => import('@/components/customerService/MyResultsTab'));
const CustomerFileDrawer = lazy(() => import('@/components/customerService/CustomerFileDrawer'));
const tabFallback = (
  <div className="flex justify-center p-10">
    <Loader2 className="animate-spin" />
  </div>
);

type PageTab =
  | 'focus'
  | 'mine'
  | 'lead'
  | 'files'
  | 'purchases'
  | 'transfers'
  | 'returns'
  | 'groups'
  | 'team'
  | 'competition'
  | 'errors'
  | 'held'
  | 'conversations'
  | 'incubation'
  | 'quality'
  | 'route'
  | 'board'
  | 'customers'
  | 'reports'
  | 'results';
const PAGE_TABS: PageTab[] = [
  'focus',
  'mine',
  'lead',
  'files',
  'purchases',
  'transfers',
  'returns',
  'groups',
  'team',
  'competition',
  'errors',
  'held',
  'conversations',
  'incubation',
  'quality',
  'route',
  'board',
  'customers',
  'reports',
  'results',
];

function cycleStart(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const start = d >= 26 ? new Date(Date.UTC(y, m - 1, 26)) : new Date(Date.UTC(y, m - 2, 26));
  return start.toISOString().slice(0, 10);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// EmptyState بيخفي نص الخطأ؛ هنا بنعرض السبب الحقيقي (مثلاً «مهام خدمة العملاء غير مسموحة لهذا الحساب»).
function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-[var(--dawaa-status-danger-border)] p-6 text-center text-[var(--dawaa-status-danger-text)]">
      <span className="text-sm font-black">تعذر تحميل البيانات</span>
      <span className="text-xs font-bold">{message}</span>
      <button type="button" className="btn-secondary mt-1" onClick={onRetry}>
        إعادة المحاولة
      </button>
    </div>
  );
}

type Pending = {
  updates: TaskUpdate[];
  onboarding: OnboardingUpdate[];
  cases: DoctorCase[];
  problems: SheetProblem[];
  fileName: string;
};

export default function CustomerServiceTasks() {
  const today = cairoToday();
  const { user, checkPermission } = useAuth();
  // تقرير أخطاء التسجيل للمدير العام والتنفيذي بس؛ الداتابيز بترفض أي حد تاني كمان.
  const isTopManager = ['general_manager', 'executive_manager'].includes(normalizeRole(user?.role));
  // دكتورة مسئولة عن خدمة العملاء (د علياء): مالهاش علاقة بالمشتريات، فملفات الصبح والفواتير والتحويلات مابتظهرلهاش،
  // وبتفتح على التشيك ليست بتاعتها.
  const csOnly = ['pharmacist', 'shift_supervisor_morning', 'shift_supervisor_evening'].includes(
    normalizeRole(user?.role)
  );
  const purchaseTabs: PageTab[] = ['files', 'purchases', 'transfers', 'returns'];
  const [settings, setSettings] = useState<TaskSettings | null>(null);
  const [loadError, setLoadError] = useState('');
  // التبويب في الرابط (?tab=competition) عشان «المسابقة» في القايمة الجانبية تفتح عليه على طول.
  const [searchParams, setSearchParams] = useSearchParams();
  const branchParam = searchParams.get('reviewBranch');
  const reviewBranch =
    branchParam === 'فرع شكري' || branchParam === 'فرع الشامي' ? branchParam : null;
  const dayParam = searchParams.get('reviewDay') ?? '';
  const reviewDay = /^\d{4}-\d{2}-\d{2}$/.test(dayParam) ? dayParam : '';
  // رقم فاتورة يتكتب في البحث على طول (جاي من صفحة مشاكل المشتريات).
  const reviewSearch = (searchParams.get('reviewSearch') ?? '').slice(0, 40);
  const askedTab = searchParams.get('tab') as PageTab;
  // الفريق شغله على الشيت (تحميل، ملء، رفع)، فالصفحة بتفتح عليه. «شغلي النهارده» متخفية من القايمة (الملف باقي).
  const isMember = !!settings?.members.some((m) => m.staff_account_id === settings.me);
  const homeTab: PageTab = csOnly ? 'lead' : 'mine';
  const tab: PageTab =
    PAGE_TABS.includes(askedTab) &&
    !(csOnly && purchaseTabs.includes(askedTab)) &&
    !(askedTab === 'focus' && !isMember)
      ? askedTab
      : homeTab;
  const setTab = (next: PageTab) =>
    setSearchParams(next === homeTab ? {} : { tab: next }, { replace: true });

  const reloadSettings = useCallback(async () => {
    try {
      setLoadError('');
      setSettings(await loadTaskSettings());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void reloadSettings();
  }, [reloadSettings]);

  if (loadError)
    return (
      <div className="p-4">
        <LoadError message={loadError} onRetry={() => void reloadSettings()} />
      </div>
    );
  if (!settings)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="animate-spin" />
      </div>
    );

  // مسئولة خدمة العملاء (د علياء): ٣ أقسام (صاحب الصيدلية 2026-12-10 «بذكاء مش كمية»): النهارده (شغلها بالترتيب)،
  // العملاء، والفريق (الأرقام كلها في مكان واحد، وصفحات الفريق في سطر صغير تحته). الباقي مستخبي مش ممسوح.
  const leadTeamTabs: Array<{ key: PageTab; label: string }> = [
    { key: 'reports', label: 'الأرقام' },
    { key: 'results', label: 'النتيجة' },
    { key: 'route', label: 'الجروبات' },
    { key: 'quality', label: 'العينة' },
    { key: 'mine', label: 'الشيتات' },
    { key: 'board', label: 'يوم بيوم' },
  ];
  const inLeadTeam = leadTeamTabs.some((t) => t.key === tab);
  const leadTabs: Array<{ key: string; label: string; href?: string; active?: boolean }> = [
    { key: 'lead', label: 'النهارده' },
    { key: 'customers', label: 'العملاء' },
    { key: 'reports', label: 'الفريق', active: inLeadTeam },
  ];
  // مراجعة الصبح (صاحب الصيدلية 2026-12-10): ملفات الصبح والجروبات وفواتير امبارح والتحويلات والمحادثات خطوات تحت زرار
  // واحد. الدكاترة (csOnly) مالهمش دعوة بالمشتريات، فالجروبات والمحادثات بيفضلوا عندهم زراير لوحدهم.
  const canConversations = checkPermission('view_reviews');
  const morningKeys: string[] = csOnly ? [] : morningSteps(canConversations).map((s) => s.key);
  const inMorning = morningKeys.includes(tab);
  // الأهم الأول: الشيت ومراجعة الصبح ونتيجتي، والباقي بعدهم في نفس السطر.
  const allTabs: Array<{ key: string; label: string; href?: string; active?: boolean }> = [
    ...(settings.can_manage
      ? [
          { key: 'lead', label: 'التشيك ليست' },
          { key: 'customers', label: 'عملاء المسئولة' },
          { key: 'reports', label: 'تقارير المتابعات' },
          { key: 'board', label: 'لوحة الفريق' },
          { key: 'quality', label: 'مراجعة الجودة' },
          { key: 'route', label: 'توجيه الجروبات' },
        ]
      : []),
    { key: 'mine', label: csOnly && settings.can_manage ? 'شيت المهام' : 'الشيت' },
    ...(csOnly ? [] : [{ key: 'files', label: 'مراجعة الصبح', active: inMorning }]),
    ...(csOnly ? [] : [{ key: 'held', label: 'الفواتير المعلقة' }]),
    { key: 'results', label: settings.can_manage ? 'نتيجة الفريق' : 'نتيجتي' },
    ...(csOnly ? [{ key: 'groups', label: 'الجروبات' }] : []),
    ...(settings.can_manage
      ? [
          { key: 'team', label: 'الفريق والمتابعة' },
          { key: 'incubation', label: 'الحضانة' },
        ]
      : []),
    ...(csOnly && canConversations ? [{ key: 'conversations', label: 'محادثات العملاء' }] : []),
    { key: 'competition', label: 'المسابقة والكريديت' },
    ...(isTopManager ? [{ key: 'errors', label: 'أخطاء التسجيل' }] : []),
    ...(settings.can_manage
      ? [{ key: 'report', label: 'تقرير خدمة العملاء', href: '/customer-service-report' }]
      : []),
  ];
  const pageTabs = csOnly && settings.can_manage ? leadTabs : allTabs;
  const restrictedBranch = !settings.can_manage && isMember && (user?.branch === 'فرع الشامي' || user?.branch === 'فرع شكري') ? user.branch : null;

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <div className="space-y-2">
        {/* المسئولة: العنوان فوق في الشريط كفاية، والأزرار هي اللي بتقول هي فين. */}
        {csOnly && settings.can_manage ? null : (
          <h1 className="text-lg font-black">مهام خدمة العملاء اليومية</h1>
        )}
        {/* سطر واحد بيتسحب بالصباع بدل ٣ سطور زراير */}
        <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {pageTabs.map((t) =>
            t.href ? (
              <Link
                key={t.key}
                to={t.href}
                className="btn-secondary shrink-0 whitespace-nowrap rounded-full px-4 py-1.5"
              >
                {t.label}
              </Link>
            ) : (
              <button
                key={t.key}
                className={`${(t.active ?? tab === t.key) ? 'btn-primary' : 'btn-secondary'} shrink-0 whitespace-nowrap rounded-full px-4 py-1.5`}
                onClick={() => setTab(t.key as PageTab)}
              >
                {t.label}
              </button>
            )
          )}
        </nav>
        {inMorning ? (
          <MorningSteps
            tab={tab}
            onStep={(key) => setTab(key)}
            canReviewConversations={canConversations}
          />
        ) : null}
        {csOnly && settings.can_manage && inLeadTeam ? (
          <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {leadTeamTabs.map((t) => (
              <button
                key={t.key}
                type="button"
                className={`${tab === t.key ? 'btn-primary' : 'btn-secondary'} shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </nav>
        ) : null}
      </div>
      {tab === 'focus' && isMember ? (
        <Suspense fallback={tabFallback}>
          <FocusTab today={today} me={settings.me} />
        </Suspense>
      ) : tab === 'lead' && settings.can_manage ? (
        <CsLeadChecklist today={today} settings={settings} />
      ) : tab === 'customers' && settings.can_manage ? (
        <Suspense fallback={tabFallback}>
          <LeadCustomersTab today={today} startOnDue={searchParams.get('view') === 'due'} />
        </Suspense>
      ) : tab === 'reports' && settings.can_manage ? (
        <Suspense fallback={tabFallback}>
          <LeadReportsTab today={today} />
        </Suspense>
      ) : tab === 'results' ? (
        <Suspense fallback={tabFallback}>
          <MyResultsTab onCompetition={() => setTab('competition')} />
        </Suspense>
      ) : tab === 'held' && !csOnly ? (
        <Suspense fallback={tabFallback}>
          <HeldInvoicesTab key={restrictedBranch ?? 'all'} today={today} restrictedBranch={restrictedBranch} />
        </Suspense>
      ) : tab === 'competition' ? (
        <CsCompetitionTab />
      ) : tab === 'files' ? (
        <MorningFilesTab key={restrictedBranch ?? 'all'} today={today} restrictedBranch={restrictedBranch} />
      ) : tab === 'purchases' ? (
        <MorningPurchasesTab
          key={`${reviewBranch}:${reviewDay}:${reviewSearch}`}
          initialBranch={reviewBranch}
          initialDay={reviewDay}
          initialSearch={reviewSearch}
        />
      ) : tab === 'transfers' ? (
        <MorningTransfersTab
          key={`${reviewBranch}:${reviewDay}:${reviewSearch}`}
          initialBranch={reviewBranch}
          initialDay={reviewDay}
          initialSearch={reviewSearch}
        />
      ) : tab === 'returns' ? (
        <ReturnsFollowTab />
      ) : tab === 'groups' ? (
        <GroupsTab key={restrictedBranch ?? 'all'} restrictedBranch={restrictedBranch} />
      ) : tab === 'conversations' && checkPermission('view_reviews') ? (
        <CustomerConversationsTab />
      ) : tab === 'errors' && isTopManager ? (
        <DoctorEntryErrorsTab today={today} />
      ) : tab === 'board' && settings.can_manage ? (
        <Suspense fallback={tabFallback}>
          <LeadDashboardTab />
        </Suspense>
      ) : tab === 'route' && settings.can_manage ? (
        <Suspense fallback={tabFallback}>
          <RoutingTab />
        </Suspense>
      ) : tab === 'quality' && settings.can_manage ? (
        <Suspense fallback={tabFallback}>
          <QualityTab today={today} />
        </Suspense>
      ) : tab === 'incubation' && settings.can_manage ? (
        <Suspense fallback={tabFallback}>
          <IncubationTab />
        </Suspense>
      ) : tab === 'team' && settings.can_manage ? (
        <TeamTab today={today} settings={settings} onSaved={reloadSettings} />
      ) : (
        <SheetTab
          today={today}
          settings={settings}
          canReviewConversations={checkPermission('view_reviews')}
          csOnly={csOnly}
          restrictedBranch={restrictedBranch}
        />
      )}
    </div>
  );
}

function CustomerConversationsTab() {
  return (
    <Panel>
      <SectionTitle
        title="تصدير وتحليل محادثات العملاء"
        subtitle="صدّري محادثات العملاء الفردية من واتساب من غير وسائط. اربطي فولدر التصدير من Chrome أو Edge على الكمبيوتر، وبعدها اضغطي «فحص الآن» عشان التحليل يتسجّل في التطبيق."
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to="/whatsapp-smart-folder-watcher" className="btn-primary">
          ربط فولدر التصدير وفحص الملفات
        </Link>
        <Link to="/reviews" className="btn-secondary">
          عرض المحادثات والتقييمات
        </Link>
      </div>
    </Panel>
  );
}

function otherBranch(branch: string | null | undefined): string | null {
  if (branch === 'فرع شكري') return 'فرع الشامي';
  if (branch === 'فرع الشامي') return 'فرع شكري';
  return null;
}

function SheetTab({
  today,
  settings,
  canReviewConversations,
  csOnly,
  restrictedBranch,
}: {
  today: string;
  settings: TaskSettings;
  canReviewConversations: boolean;
  csOnly: boolean;
  restrictedBranch?: string | null;
}) {
  const members = settings.members.filter((m) => m.staff_account_id);
  // ملف العميل بيتفتح من اسمه في الجدول.
  const [fileOf, setFileOf] = useState<{ branch: string; code: string } | null>(null);
  const isMember = members.some((m) => m.staff_account_id === settings.me);
  // المسئولة مش من الفريق بس ليها مهام بتاعتها (أهم العملاء اللي بيقلّوا والشكاوى المتأجلة).
  const leadId = settings.lead_staff_account_id ?? null;
  const isLead = !!leadId && leadId === settings.me;
  // المسئولة بتفتح على الفريق كله: مهامها هي في «عملاءك المهمين» في تبويب النهارده، والشيت بتاعها فاضي.
  const [who, setWho] = useState<string>(isMember || !settings.can_manage ? settings.me : 'all');
  // اللي ممكن تتنقل له مهمة مفتوحة: الفريق الشغال والمسئولة.
  const assignees = [
    ...(leadId ? [{ id: leadId, name: settings.lead_name ?? 'المسئولة' }] : []),
    ...members
      .filter((m) => m.has_permission !== false && m.staff_account_id !== leadId)
      .map((m) => ({ id: m.staff_account_id, name: m.name ?? m.staff_account_id })),
  ];
  const [moving, setMoving] = useState('');
  const move = async (task: DailyTask, to: string) => {
    if (!to || to === task.assigned_staff_id) return;
    setMoving(task.id);
    try {
      await reassignTask(task.id, to);
      toast.success('اتنقلت');
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setMoving('');
    }
  };
  const [tasks, setTasks] = useState<DailyTask[] | null>(null);
  const [busy, setBusy] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const all = who === 'all';
  const whoName = all
    ? 'الفريق كله'
    : who === leadId && !isLead
      ? (settings.lead_name ?? 'المسئولة')
      : (members.find((m) => m.staff_account_id === who)?.name ?? 'أنا');

  const refresh = useCallback(async () => {
    try {
      const data = await listTasks(today, all ? { all: true } : { staffAccountId: who });
      setTasks(restrictedBranch ? data.filter((t) => t.branch === restrictedBranch) : data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      setTasks([]);
    }
  }, [today, who, all, restrictedBranch]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const counts = useMemo(() => {
    const out: Record<string, { n: number; done: number }> = {};
    for (const t of tasks ?? []) {
      const c = (out[t.source] ??= { n: 0, done: 0 });
      c.n += 1;
      if (t.result) c.done += 1;
    }
    return out;
  }, [tasks]);
  const doneCount = (tasks ?? []).filter((t) => t.result).length;
  // في «الفريق كله»: كل واحدة خلّصت كام من شيتها، عشان تعرف مين محتاج مساعدة من غير ما تفتح التفاصيل.
  const byPerson = useMemo(() => {
    if (!all) return [];
    const out = new Map<string, { n: number; done: number }>();
    for (const t of tasks ?? []) {
      const c = out.get(t.assigned_staff_id ?? '') ?? { n: 0, done: 0 };
      c.n += 1;
      if (t.result) c.done += 1;
      out.set(t.assigned_staff_id ?? '', c);
    }
    return [...out].map(([id, c]) => ({
      id,
      name:
        id === leadId
          ? (settings.lead_name ?? 'المسئولة')
          : (members.find((m) => m.staff_account_id === id)?.name ?? 'من غير مسئول'),
      ...c,
    }));
  }, [all, tasks, leadId, members, settings.lead_name]);

  async function build() {
    setBusy('build');
    try {
      const r = await buildTodayTasks();
      // العملاء اللي اتكتبوا في ملاحظات فواتير امبارح من غير كود (أغلبهم الشامي) بيدخلوا الشيت بعد البناء.
      const uncoded = await buildUncodedNoteTasks().catch((e) => {
        toast.warning(e instanceof Error ? e.message : String(e));
        return null;
      });
      // أقصى عدد مهام لكل واحدة في اليوم، بالأهم الأول (بعد العملاء اللي مش متكودين كمان).
      await applyDailyCap().catch(() => null);
      if (uncoded) {
        const parts = [
          uncoded.added ? `${uncoded.added} عميل مش متكود من ملاحظات الفواتير` : '',
          uncoded.carried ? `${uncoded.carried} عميل جديد لسه ناقصه خطوة من امبارح` : '',
          uncoded.dropped ? `${uncoded.dropped} اتشالوا عشان اترحب بيهم قبل كده` : '',
        ].filter(Boolean);
        if (parts.length) toast.success(parts.join(' · '));
      }
      const added = Object.values(r.counts ?? {}).reduce((s, n) => s + Number(n || 0), 0);
      if (!r.yesterday_invoices)
        toast.warning('فواتير امبارح لسه مترفعتش، اتجهز اللي ينفع بس. جرّب تاني بعد رفع المبيعات.');
      toast.success(added ? `اتضاف ${added} مهمة لنهارده` : 'مهام النهارده متجهزة خلاص، مفيش جديد');
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  }

  async function download() {
    if (!tasks?.length) {
      toast.error('مفيش مهام للنهارده لسه. دوس «جهّز مهام النهارده» الأول.');
      return;
    }
    setBusy('download');
    try {
      // The visible tasks can be older than invoices imported after the page opened.
      const fresh = await listTasks(today, all ? { all: true } : { staffAccountId: who });
      const verified = await refreshTaskPurchasesForExport(restrictedBranch ? fresh.filter((t) => t.branch === restrictedBranch) : fresh);
      const exportTasks = verified.filter(t => !isOutdatedInactivityTask(t, today));
      setTasks(verified);
      if (exportTasks.length < verified.length) toast.info(`استُبعد ${verified.length - exportTasks.length} من مهام الانقطاع القديمة: العملاء اشتروا بالفعل.`);
      const onboarding = await loadOnboarding(
        today,
        all ? { all: true } : { staffAccountId: who }
      ).catch((e) => {
        toast.warning(`شيت العملاء الجداد ماتحملش: ${e instanceof Error ? e.message : String(e)}`);
        return [];
      });
      const [context, progress] = await Promise.all([
        loadSheetContext(exportTasks.map((t) => t.id)).catch((e) => {
          toast.warning(`تفاصيل العملاء ماتحملتش: ${e instanceof Error ? e.message : String(e)}`);
          return {};
        }),
        all ? Promise.resolve(null) : loadMyProgress(who).catch(() => null),
      ]);
      const progressLine = progress?.week_contacted
        ? `الأسبوع ده كلمتي ${progress.week_contacted} عميل · ${progress.week_returned} منهم رجعوا اشتروا`
        : '';
      const blob = await buildTaskWorkbook(
        exportTasks,
        today,
        whoName,
        restrictedBranch ? onboarding.filter((t) => t.branch === restrictedBranch) : onboarding,
        context,
        progressLine
      );
      downloadBlob(blob, `مهام خدمة العملاء - ${whoName} - ${today}.xlsx`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  }

  async function pickFile(file: File | undefined) {
    if (!file) return;
    setBusy('read');
    try {
      const parsed = await readTaskWorkbook(await file.arrayBuffer(), today);
      setPending({ ...parsed, fileName: file.name });
    } catch (e) {
      toast.error(`الملف ده مش مقروء: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function confirmUpload() {
    if (!pending) return;
    setBusy('submit');
    try {
      if (pending.onboarding.length) {
        const o = await submitOnboarding(pending.onboarding);
        toast.success(
          `العملاء الجداد: ${o.done} خلصوا${o.partial ? ` و${o.partial} ناقصهم خطوة وهيرجعوا بكرة` : ''}`
        );
        // تنبيه الكود اللي طلع لعميل تاني بيفضل ظاهر لحد ما تقفله، عشان يتصلح على بي كونكت.
        for (const w of o.warnings ?? [])
          toast.warning(`${w.name ? `${w.name}: ` : ''}${w.why}`, { duration: Infinity });
        if (o.skipped?.length)
          toast.warning(
            `${o.skipped.length} عميل جديد اتساب: ${o.skipped
              .slice(0, 3)
              .map((s) => `${s.name ? `${s.name} ` : ''}(${s.why})`)
              .join('، ')}`
          );
      }
      if (pending.updates.length || pending.cases.length) {
        const r = await submitSheet(pending.updates, pending.cases);
        toast.success(
          `اتسجل ${r.updated} نتيجة و${r.added} حالة دكتور${r.coupons ? ` و${r.coupons} كوبون (اعمله على كود العميل في برنامج البيع)` : ''}`
        );
        if (r.skipped?.length)
          toast.warning(
            `${r.skipped.length} صف اتساب: ${r.skipped
              .slice(0, 3)
              .map((s) => s.why)
              .join('، ')}`
          );
      }
      setPending(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="space-y-4">
      {/* مسئولة خدمة العملاء مابتكودش ولا بتبعت ترحيب ولا بتصدّر محادثات (صاحب الصيدلية 2026-12-05): ده شغل الفريق. */}
      {who === settings.me && !csOnly ? (
        <MorningChecklist tasks={tasks} canReviewConversations={canReviewConversations} />
      ) : null}
      <Panel>
        <SectionTitle
          icon={<FileSpreadsheet size={18} />}
          title={`شيت ${today}`}
          subtitle="الصبح: جهّز وحمّل · آخر اليوم: ارفع الشيت بعد ما تكتب النتايج"
        />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {settings.can_manage ? (
            <select
              className="input-field w-auto"
              value={who}
              onChange={(e) => setWho(e.target.value)}
            >
              {isMember || isLead ? <option value={settings.me}>مهامي</option> : null}
              {leadId && !isLead ? (
                <option value={leadId}>{settings.lead_name ?? 'المسئولة'} (المسئولة)</option>
              ) : null}
              {members
                .filter((m) => m.staff_account_id !== settings.me && m.staff_account_id !== leadId)
                .map((m) => (
                  <option key={m.staff_account_id} value={m.staff_account_id}>
                    {m.name ?? m.staff_account_id}
                    {m.branch ? ` · ${m.branch}` : ''}
                    {m.on_leave ? ' (إجازة)' : ''}
                  </option>
                ))}
              <option value="all">الفريق كله</option>
            </select>
          ) : null}
          <button
            className="btn-secondary inline-flex items-center gap-1"
            disabled={!!busy}
            onClick={() => void build()}
          >
            {busy === 'build' ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <RefreshCw size={16} />
            )}{' '}
            جهّز مهام النهارده
          </button>
          <button
            className="btn-primary inline-flex items-center gap-1"
            disabled={!!busy}
            onClick={() => void download()}
          >
            {busy === 'download' ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Download size={16} />
            )}{' '}
            حمّل الشيت
          </button>
          <button
            className="btn-secondary inline-flex items-center gap-1"
            disabled={!!busy}
            onClick={() => fileRef.current?.click()}
          >
            {busy === 'read' ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Upload size={16} />
            )}{' '}
            ارفع الشيت بعد الشغل
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => void pickFile(e.target.files?.[0])}
          />
        </div>
        <CsHint className="mt-2">
          الحد الحالي للاطمئنان بعد الفاتورة:{' '}
          {Number(settings.big_invoice_min).toLocaleString('ar-EG')} ج · أقصى مهام للواحد في اليوم:{' '}
          {settings.daily_cap}. فواتير امبارح بتترفع حوالي الضهر، فلو دوست «جهّز» بدري ممكن تدوس
          تاني بعد الرفع ويزوّد الجديد بس.
        </CsHint>
      </Panel>

      {pending ? (
        <Panel>
          <SectionTitle title={`مراجعة قبل الرفع: ${pending.fileName}`} />
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <MiniBox
              label="عملاء جداد اتشغل عليهم"
              value={String(pending.onboarding.length)}
              tone="green"
            />
            <MiniBox label="نتايج مكالمات" value={String(pending.updates.length)} tone="green" />
            <MiniBox label="حالات دكاترة" value={String(pending.cases.length)} tone="blue" />
            <MiniBox
              label="ملاحظات على الشيت"
              value={String(pending.problems.length)}
              tone={pending.problems.length ? 'amber' : 'cyan'}
            />
          </div>
          {pending.problems.length ? (
            <ul className="mt-2 list-disc space-y-1 pr-5 text-sm">
              {pending.problems.slice(0, 20).map((p, i) => (
                <li key={i}>
                  {p.sheet} · صف {p.row}: {p.problem}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3 flex gap-2">
            <button
              className="btn-primary inline-flex items-center gap-1"
              disabled={
                !!busy ||
                (!pending.updates.length && !pending.cases.length && !pending.onboarding.length)
              }
              onClick={() => void confirmUpload()}
            >
              {busy === 'submit' ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Save size={16} />
              )}{' '}
              سجّل
            </button>
            <button className="btn-secondary" disabled={!!busy} onClick={() => setPending(null)}>
              إلغاء
            </button>
          </div>
        </Panel>
      ) : null}

      <Panel>
        <SectionTitle
          title={`مهام ${whoName} النهارده`}
          subtitle={tasks ? `${doneCount} من ${tasks.length} اتعملوا` : undefined}
        />
        {tasks == null ? (
          <div className="flex justify-center p-6">
            <Loader2 className="animate-spin" />
          </div>
        ) : tasks.length === 0 ? (
          <EmptyState label="مفيش مهام لسه. دوس «جهّز مهام النهارده»." />
        ) : (
          <>
            {byPerson.length ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {byPerson.map((p) => (
                  <MiniBox
                    key={p.id}
                    label={p.name}
                    value={`${p.done} من ${p.n}`}
                    tone={p.done === p.n ? 'green' : p.done === 0 ? 'amber' : 'cyan'}
                  />
                ))}
              </div>
            ) : null}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(Object.keys(SOURCE_LABELS) as Array<keyof typeof SOURCE_LABELS>)
                .filter((s) => counts[s])
                .map((s) => (
                  <MiniBox
                    key={s}
                    label={SOURCE_LABELS[s]}
                    value={`${counts[s].done} / ${counts[s].n}`}
                    tone={counts[s].done === counts[s].n ? 'green' : 'cyan'}
                  />
                ))}
            </div>
            <details className="group mt-3 rounded-lg border border-[var(--dawaa-theme-border)]">
              <summary className="cursor-pointer p-3 font-semibold">
                <span className="group-open:hidden">عرض</span>
                <span className="hidden group-open:inline">إخفاء</span> تفاصيل مهام اليوم (
                {tasks.length})
              </summary>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-right opacity-70">
                      <th className="p-2">النوع</th>
                      <th className="p-2">الفرع</th>
                      <th className="p-2">العميل</th>
                      <th className="p-2">السبب</th>
                      {all ? <th className="p-2">مع</th> : null}
                      <th className="p-2">النتيجة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.slice(0, 200).map((t) => (
                      <tr key={t.id} className="border-t border-[var(--dawaa-theme-border)]">
                        <td className="p-2 whitespace-nowrap">{sourceLabel(t.source)}</td>
                        <td className="p-2 whitespace-nowrap">{t.branch.replace('فرع ', '')}</td>
                        <td className="p-2">
                          {t.customer_code ? (
                            <button
                              type="button"
                              className="font-bold text-[var(--dawaa-theme-primary)] underline-offset-2 hover:underline"
                              onClick={() =>
                                setFileOf({ branch: t.branch, code: t.customer_code ?? '' })
                              }
                            >
                              {t.customer_name}
                            </button>
                          ) : (
                            t.customer_name
                          )}
                          <span className="block text-xs opacity-60">
                            {t.customer_code} · {t.customer_phone ?? 'من غير رقم'}
                          </span>
                        </td>
                        <td className="p-2 text-xs">{t.reason}</td>
                        {all ? (
                          <td className="p-2 whitespace-nowrap text-xs">
                            {settings.can_manage && !t.result && assignees.length > 1 ? (
                              <select
                                className="input-field w-auto py-1 text-xs"
                                value={t.assigned_staff_id ?? ''}
                                disabled={moving === t.id}
                                aria-label="انقل المهمة"
                                onChange={(e) => void move(t, e.target.value)}
                              >
                                {t.assigned_staff_id &&
                                !assignees.some((a) => a.id === t.assigned_staff_id) ? (
                                  <option value={t.assigned_staff_id}>
                                    {t.assigned_name ?? '—'}
                                  </option>
                                ) : null}
                                {!t.assigned_staff_id ? <option value="">—</option> : null}
                                {assignees.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              (t.assigned_name ?? '—')
                            )}
                          </td>
                        ) : null}
                        <td className="p-2 whitespace-nowrap text-xs">{t.result_label ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </Panel>
      {fileOf ? (
        <Suspense fallback={null}>
          <CustomerFileDrawer
            branch={fileOf.branch}
            code={fileOf.code}
            onClose={() => setFileOf(null)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}

function TeamTab({
  today,
  settings,
  onSaved,
}: {
  today: string;
  settings: TaskSettings;
  onSaved: () => Promise<void>;
}) {
  const [minInvoice, setMinInvoice] = useState(String(settings.big_invoice_min));
  const [cap, setCap] = useState(String(settings.daily_cap));
  const [members, setMembers] = useState<TaskMember[]>(settings.members);
  const [adding, setAdding] = useState('');
  const [saving, setSaving] = useState(false);
  const [from, setFrom] = useState(cycleStart(today));
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewError, setOverviewError] = useState('');
  // درجة الجودة من مراجعة العينة اليومية، جنب أرقام كل واحدة (لو فشلت الأرقام التانية تفضل ظاهرة).
  const [quality, setQuality] = useState<Map<string, QualityTeamRow>>(new Map());

  const loadOv = useCallback(async () => {
    loadQuality(null, from)
      .then((q) => setQuality(new Map(q.team.map((t) => [t.staff_account_id ?? '', t]))))
      .catch(() => setQuality(new Map()));
    try {
      setOverviewError('');
      setOverview(await loadOverview(from, today));
    } catch (e) {
      setOverviewError(e instanceof Error ? e.message : String(e));
    }
  }, [from, today]);
  useEffect(() => {
    void loadOv();
  }, [loadOv]);

  const candidates = (settings.candidates ?? []).filter(
    (c) => !members.some((m) => m.staff_account_id === String(c.staff_account_id))
  );

  const [leadId, setLeadId] = useState(settings.lead_staff_account_id ?? '');
  const [leadCap, setLeadCap] = useState(String(settings.lead_daily_cap ?? 10));
  const [savingLead, setSavingLead] = useState(false);
  // المسئولة مش من الفريق: لو اتضافت للفريق هتاخد مهام الفريق كمان.
  const leadOptions = [
    ...(settings.lead_staff_account_id
      ? [{ id: settings.lead_staff_account_id, name: settings.lead_name ?? 'المسئولة' }]
      : []),
    ...(settings.candidates ?? [])
      .filter((c) => String(c.staff_account_id) !== settings.lead_staff_account_id)
      .map((c) => ({ id: String(c.staff_account_id), name: c.name })),
  ].filter((o) => !members.some((m) => m.staff_account_id === o.id));

  async function saveLead() {
    const capN = Number(leadCap);
    if (!(capN >= 0 && capN <= 60)) {
      toast.error('مهام المسئولة بين ٠ و ٦٠');
      return;
    }
    setSavingLead(true);
    try {
      await saveLeadSettings(leadId || null, Math.round(capN));
      toast.success('اتحفظ');
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingLead(false);
    }
  }

  async function save() {
    const min = Number(minInvoice);
    const capN = Number(cap);
    if (!(min >= 100) || !(capN >= 10 && capN <= 150)) {
      toast.error('الحد لازم ١٠٠ ج أو أكتر، والمهام بين ١٠ و ١٥٠');
      return;
    }
    setSaving(true);
    try {
      await saveTaskSettings(min, Math.round(capN), members);
      toast.success('اتحفظ');
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <SectionTitle title="الشغل اتعمل إزاي" subtitle={`من ${from} لحد النهارده`} />
          <input
            className="input-field mr-auto w-auto"
            type="date"
            value={from}
            max={today}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        {overviewError ? (
          <LoadError message={overviewError} onRetry={() => void loadOv()} />
        ) : !overview ? (
          <div className="flex justify-center p-6">
            <Loader2 className="animate-spin" />
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            <details className="group mt-3 rounded-lg border border-[var(--dawaa-theme-border)]">
              <summary className="cursor-pointer p-3 font-semibold">
                <span className="group-open:hidden">عرض</span>
                <span className="hidden group-open:inline">إخفاء</span> تفاصيل أداء الفريق (
                {overview.members.length})
              </summary>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-right opacity-70">
                      <th className="p-2">الاسم</th>
                      <th className="p-2">مهام</th>
                      <th className="p-2">اتعملت</th>
                      <th className="p-2">رد</th>
                      <th className="p-2">مردش</th>
                      <th className="p-2">هيشتري / أوردر</th>
                      <th className="p-2">شكاوى</th>
                      <th className="p-2">اشترى خلال أسبوع</th>
                      <th className="p-2">الجودة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.members.map((m) => (
                      <tr
                        key={m.staff_account_id ?? m.name}
                        className="border-t border-[var(--dawaa-theme-border)]"
                      >
                        <td className="p-2 font-bold">{m.name}</td>
                        <td className="p-2">{m.tasks}</td>
                        <td className="p-2">
                          {m.done} {m.tasks ? `(${Math.round((m.done / m.tasks) * 100)}%)` : ''}
                        </td>
                        <td className="p-2">
                          {m.reached ?? 0}{' '}
                          {m.done ? `(${Math.round(((m.reached ?? 0) / m.done) * 100)}%)` : ''}
                        </td>
                        <td className="p-2">{m.no_answer}</td>
                        <td className="p-2">{m.will_buy ?? 0}</td>
                        <td className="p-2">{m.complaints}</td>
                        <td className="p-2">{m.bought_after}</td>
                        <td className="p-2">
                          {(() => {
                            const q = quality.get(m.staff_account_id ?? '');
                            return q?.score != null ? `${q.score} (${q.reviewed})` : '—';
                          })()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {overview.by_source.map((s) => (
                <SourceStat
                  key={s.source}
                  label={sourceLabel(s.source)}
                  tasks={s.tasks}
                  done={s.done}
                  reached={s.reached}
                />
              ))}
            </div>
            {overview.outcomes?.length || overview.reasons?.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 font-bold">العملا قالوا إيه</div>
                  {(overview.outcomes ?? []).map((o) => (
                    <div key={o.outcome} className="flex justify-between text-sm">
                      <span>{choiceLabel(OUTCOME_CHOICES, o.outcome) ?? o.outcome}</span>
                      <b>{o.n}</b>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="mb-1 font-bold">الأسباب (حسب نوع المكالمة)</div>
                  {(overview.reasons ?? []).map((x) => (
                    <div
                      key={`${x.reason_code}-${x.source}`}
                      className="flex justify-between text-sm"
                    >
                      <span>
                        {choiceLabel(REASON_CHOICES, x.reason_code) ?? x.reason_code} ·{' '}
                        <span className="opacity-70">{sourceLabel(x.source)}</span>
                      </span>
                      <b>{x.n}</b>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            {overview.complaints.length ? (
              <div>
                <div className="mb-1 font-bold">الشكاوى</div>
                <ul className="space-y-1 text-sm">
                  {overview.complaints.map((c, i) => (
                    <li key={i}>
                      {c.queue_date} · {c.branch.replace('فرع ', '')} · {c.customer_name} (
                      {c.customer_code}) — {choiceLabel(REASON_CHOICES, c.reason_code) ?? ''}{' '}
                      {c.result_note ?? (c.reason_code ? '' : 'من غير ملاحظة')} · {c.by_name}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 font-bold">المتابعات الجاية (٧ أيام)</div>
                {overview.upcoming.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {overview.upcoming.map((u) => (
                      <span
                        key={u.day}
                        className="rounded-full bg-[var(--dawaa-theme-surface-2)] px-2.5 py-1 text-xs font-bold"
                      >
                        {u.day.slice(5).split('-').reverse().join('/')}: <b>{u.n}</b>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-sm opacity-60">مفيش</div>
                )}
              </div>
              <div>
                <div className="mb-1 font-bold">تصدير المحادثات (آخر ٧ أيام)</div>
                {overview.chat_exports.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {overview.chat_exports.map((c) => (
                      <span
                        key={`${c.day}-${c.branch}`}
                        className="rounded-full bg-[var(--dawaa-theme-surface-2)] px-2.5 py-1 text-xs font-bold"
                      >
                        {c.day.slice(5).split('-').reverse().join('/')} ·{' '}
                        {c.branch.replace('فرع ', '')}: <b>{c.n}</b>
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="text-sm text-[var(--dawaa-status-warning-text)]">
                    مفيش أي تصدير اترفع
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Panel>

      <CsFold
        title="الفريق والإعدادات"
        meta={members
          .map(
            (m) =>
              `${m.name ?? ''} · ${(m.branch ?? 'الفرعين').replace('فرع ', '')}${m.on_leave ? ' (إجازة)' : ''}`
          )
          .join('، ')}
      >
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            أقل فاتورة للاطمئنان (ج)
            <input
              className="input-field mt-1"
              type="number"
              min={100}
              step={50}
              value={minInvoice}
              onChange={(e) => setMinInvoice(e.target.value)}
            />
          </label>
          <label className="text-sm">
            أقصى مهام للواحد في اليوم
            <input
              className="input-field mt-1"
              type="number"
              min={10}
              max={150}
              value={cap}
              onChange={(e) => setCap(e.target.value)}
            />
          </label>
        </div>
        <div className="mt-3 space-y-2">
          {members.map((m) => (
            <div
              key={m.staff_account_id}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--dawaa-theme-border)] p-2 text-sm"
            >
              <span className="font-bold">{m.name ?? m.staff_account_id}</span>
              {m.has_permission === false ? (
                <span className="rounded px-2 text-xs bg-[var(--dawaa-status-warning-bg)] text-[var(--dawaa-status-warning-text)]">
                  مش معاه صلاحية الصفحة — افتحها من{' '}
                  <Link to="/roles-permissions" className="underline">
                    صلاحيات الحسابات
                  </Link>
                </span>
              ) : null}
              <label className="inline-flex items-center gap-1">
                فرع الشهر ده
                <select
                  className="input-field w-auto py-1"
                  value={m.branch ?? ''}
                  onChange={(e) =>
                    setMembers(
                      members.map((x) =>
                        x === m
                          ? {
                              ...x,
                              branch: e.target.value || null,
                              next_month_branch: otherBranch(e.target.value),
                            }
                          : x
                      )
                    )
                  }
                >
                  <option value="">الفرعين (بتساعد)</option>
                  <option value="فرع شكري">فرع شكري</option>
                  <option value="فرع الشامي">فرع الشامي</option>
                </select>
              </label>
              {m.branch ? (
                <span className="text-xs opacity-70">الشهر الجاي: {otherBranch(m.branch)}</span>
              ) : null}
              <label className="mr-auto inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={m.on_leave}
                  onChange={(e) =>
                    setMembers(
                      members.map((x) => (x === m ? { ...x, on_leave: e.target.checked } : x))
                    )
                  }
                />{' '}
                إجازة
              </label>
              <button
                className="text-xs text-[var(--dawaa-status-danger-text)]"
                onClick={() => setMembers(members.filter((x) => x !== m))}
              >
                شيل من الفريق
              </button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <select
              className="input-field w-auto"
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
            >
              <option value="">ضيف حد للفريق…</option>
              {candidates.map((c) => (
                <option key={c.staff_account_id} value={String(c.staff_account_id)}>
                  {c.name}
                  {c.branch ? ` · ${c.branch}` : ''}
                </option>
              ))}
            </select>
            <button
              className="btn-secondary"
              disabled={!adding}
              onClick={() => {
                const c = candidates.find((x) => String(x.staff_account_id) === adding);
                if (c)
                  setMembers([
                    ...members,
                    { staff_account_id: String(c.staff_account_id), name: c.name, on_leave: false },
                  ]);
                setAdding('');
              }}
            >
              ضيف
            </button>
          </div>
          <CsHint>
            كل فرع بياخد مهامه للي شغالين عليه. لو فرع مالوش حد النهارده (إجازة)، الموجودين بيتقسم
            عليهم الفرعين لحد ما ترجع. اللي بتضيفه هنا بياخد مهام. عشان يفتح الصفحة لازم يكون معاه
            «مهام خدمة العملاء اليومية» من{' '}
            <Link to="/roles-permissions" className="underline">
              صلاحيات الحسابات
            </Link>
            ، و«إدارة مهام خدمة العملاء» لو هيشوف الفريق كله.
          </CsHint>
        </div>
        <button
          className="btn-primary mt-3 inline-flex items-center gap-1"
          disabled={saving}
          onClick={() => void save()}
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} احفظ
        </button>
      </CsFold>

      <CsFold
        title="مسئولة خدمة العملاء"
        meta={`${settings.lead_name ?? 'مفيش'} · لحد ${settings.lead_daily_cap ?? 10} مهمة في اليوم`}
      >
        <CsHint className="mb-2">
          بتاخد كل يوم أهم العملاء (أعلى ١٠٪ صرف) اللي بدأوا يقلّوا أو بطّلوا، والشكاوى اللي اتأجلت.
          مهامها مش من حصة الفريق.
        </CsHint>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            المسئولة
            <select
              className="input-field mt-1"
              value={leadId}
              onChange={(e) => setLeadId(e.target.value)}
            >
              <option value="">مفيش (كله على الفريق)</option>
              {leadOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            أقصى مهام ليها في اليوم
            <input
              className="input-field mt-1"
              type="number"
              min={0}
              max={60}
              value={leadCap}
              onChange={(e) => setLeadCap(e.target.value)}
            />
          </label>
        </div>
        <p className="mt-2 text-xs opacity-70">
          من «شيت المهام» ← «الفريق كله» تقدر تنقل أي مهمة مفتوحة بينها وبين الفريق.
        </p>
        <button
          className="btn-primary mt-3 inline-flex items-center gap-1"
          disabled={savingLead}
          onClick={() => void saveLead()}
        >
          {savingLead ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} احفظ
        </button>
      </CsFold>
    </div>
  );
}

/** نوع مكالمة واحد: كام مهمة، اتعمل منها كام، وكام رد. */
function SourceStat({
  label,
  tasks,
  done,
  reached,
}: {
  label: string;
  tasks: number;
  done: number;
  reached?: number | null;
}) {
  const ratio = tasks ? Math.min(1, done / tasks) : 0;
  return (
    <div className="rounded-xl border border-[var(--dawaa-theme-border)] p-3">
      <div className="flex items-baseline gap-2">
        <span className="text-sm font-black">{label}</span>
        <span className="mr-auto text-xs font-bold text-[var(--dawaa-theme-muted)]">
          {Math.round(ratio * 100).toLocaleString('ar-EG')}٪
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--dawaa-theme-surface-2)]">
        <div
          className="h-full rounded-full bg-[var(--dawaa-theme-primary)]"
          style={{ width: `${Math.round(ratio * 100)}%` }}
        />
      </div>
      <div className="mt-1 text-xs font-bold">
        اتعمل {done.toLocaleString('ar-EG')} من {tasks.toLocaleString('ar-EG')}
        {reached != null ? ` · رد ${reached.toLocaleString('ar-EG')}` : ''}
      </div>
    </div>
  );
}
