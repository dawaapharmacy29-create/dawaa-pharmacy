import { ownerCommand } from '@/lib/youssefOwnerAdvisor';
import LiveReply from '@/components/youssef/LiveReply';
import { askClaude, claudeControl, continues, discussionFollowup, hideStaff, keepLocal, needsThinking, savedTurns, turnText, type ClaudeTurn } from '@/lib/youssefClaude';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUp,
  AudioLines,
  BarChart3,
  CalendarDays,
  ClipboardList,
  Fingerprint,
  ListPlus,
  MessagesSquare,
  Mic,
  PackageSearch,
  Paperclip,
  Pencil,
  Plus,
  Settings2,
  ShoppingCart,
  Sparkles,
  Square,
  Users,
  WalletCards,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { createPayrollManualEntry, listPayrollManualEntries } from '@/lib/payroll/payrollManualLedgerService';
import { formatCycleDate, getCycleForDate } from '@/lib/pharmacy-cycle';
import { useAuth } from '@/hooks/useAuth';
import { canAccessAccountRoute, normalizeRole } from '@/lib/core/permissionSystem';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import { answerYoussefReadRequest, type Explanation } from '@/lib/youssefReadTools';
import { authorizationCacheScopeKey } from '@/lib/auth/authorizationCacheScope';
import { parsePayrollAmount, parseRewardAmount } from '@/lib/youssefAmounts';
import { planAssistant, sections, type Choice, type Step } from '@/lib/youssefIntent';
import { namedStaff, rewardedStaff, withStaffName } from '@/lib/youssefIdentity';
import { attendanceAsk, readAttendance, type LastAttendance } from '@/lib/youssefAttendance';
import { isPunchCommand, planPunch, punchDate, validPunch, type PunchDraft } from '@/lib/youssefPunch';
import { lookupStock, type Outcome } from '@/lib/youssefLookup';
import { cairoToday, action, clarification, clean, creative, conversationReviewRequest, describe, forget, mentionedBranch, planQuestion, lookupTopics, purchaseTopics, referenceCode, recall, subjects, uneven, type Branch, type Clarification, type Question } from '@/lib/youssefConversation';
import { activeMemory, readMemory, saveMemory, type Memory } from '@/lib/youssefMemory';
import { advisorSupport, startAdvisor, type Advisor, type Support } from '@/lib/youssefLocalAdvisor';

import { policy,readSuggestion,reviewLocalText } from '@/lib/youssefProvider';
import ReplyTools, { button } from '@/components/youssef/ReplyTools';
import RichText from '@/components/youssef/RichText';
import Welcome, { starters } from '@/components/youssef/Welcome';
import { SettingsCard, UsageCard } from '@/components/youssef/Settings';
import { useSavedChat } from '@/components/youssef/useSavedChat';
import { ItemForm, emptyItem } from '@/components/youssef/WorkItems';
import { fromSaved, listItems, listThreads, openThread, type ItemDraft, type ThreadSummary, type WorkItem } from '@/lib/youssefWorkspaceStore';
import type { FollowTab } from '@/lib/youssefFollow';
import { followRequest, managementRequest, asksForMorning, dueText, itemNames } from '@/lib/youssefItems';
import type { FullReview } from '@/lib/youssefFullReview';
const OwnerFollow=lazy(()=>import('@/components/youssef/OwnerFollow'));
const MorningApprovals=lazy(()=>import('@/components/youssef/MorningApprovals'));
const SavedChats=lazy(()=>import('@/components/youssef/SavedChats'));
const TeamChats=lazy(()=>import('@/components/youssef/TeamChats'));
const WorkItems=lazy(()=>import('@/components/youssef/WorkItems'));
const FullReviewCard=lazy(()=>import('@/components/youssef/FullReviewCard'));
const Attachment=lazy(()=>import('@/components/youssef/Attachment'));

type RecognitionResultLike = {
  readonly length: number;
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string };
};

type RecognitionEventLike = Event & {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: RecognitionResultLike;
  };
};

type RecognitionLike = {
  processLocally?:boolean;
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: Event) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type SpeechWindow = Window & {
  SpeechRecognition?: new () => RecognitionLike;
  webkitSpeechRecognition?: new () => RecognitionLike;
};

type ChatLine = Partial<Outcome> & {
  busy?: boolean;
  /** كلام Claude وهو بيتكتب. مابيتحفظش. */
  partial?: string;
  suggestion?:string;
  /** رد من Claude: بيتحفظ معلّم عشان يفتكره لما المحادثة تتفتح تاني. */
  ai?: boolean;
  /** أسئلة متابعة من Claude. بتظهر تحت آخر رد بس ومابتتحفظش. */
  followups?: string[];
  /** بيتعرض بأزراره في المحادثة المفتوحة بس. المحفوظ هو النص. */
  review?: FullReview;
  id: number;
  role: 'owner' | 'youssef';
  text: string;
  href?: string;
  linkLabel?: string;
  savedAt?: string;
};

type PayrollDraft = {
  kind: 'deduction' | 'earning';
  staffId: string;
  staffName: string;
  branch: string;
  amount: number;
  monthCycle: string;
  reason: string;
  referenceNote: string;
};

type QuickLink = {
  label: string;
  detail: string;
  href: string;
  permission?: string;
  icon: LucideIcon;
};

const QUICK_LINKS: QuickLink[] = [
  { label: 'مبيعات وتقارير', detail: 'افتح تقارير الفروع والمبيعات', href: '/reports', permission: 'view_sales_reports', icon: BarChart3 },
  { label: 'الحضور والبصمات', detail: 'مركز الحضور ومراجعة السجلات', href: '/attendance-report', permission: 'view_attendance_leaves', icon: Fingerprint },
  { label: 'المهام', detail: 'مهام الفريق ومتابعتها', href: '/employee-operating-system', permission: 'employee_operating_system_view', icon: ClipboardList },
  { label: 'الموظفون', detail: 'دليل الموظفين وملفاتهم', href: '/team', permission: 'view_team', icon: Users },
  { label: 'الإجازات', detail: 'طلبات الإجازة ورصيدها', href: '/time-off', permission: 'view_attendance_leaves', icon: CalendarDays },
  { label: 'الخصومات والمكافآت', detail: 'سجل النقاط والجزاءات والمكافآت', href: '/penalty-incentive', permission: 'view_penalty_management', icon: WalletCards },
  { label: 'المشتريات', detail: 'مراجعة دورات وفواتير المشتريات', href: '/purchase-cycle-report', permission: 'view_purchases', icon: ShoppingCart },
  { label: 'الدليفري', detail: 'متابعة التوصيل', href: '/delivery', permission: 'view_delivery', icon: PackageSearch },
  { label: 'الرواكد والإكسبير', permission: 'view_purchases', detail: 'تحرير المخزون ومراجعة الأصناف', href: '/stock-liberation', icon: PackageSearch },
  { label: 'الاستوريز والعروض', permission: 'manage_operations', detail: 'خطة محتوى الاستوريز والعروض', href: '/stories', icon: PackageSearch },
];

function normalizeArabic(value: string) {
  return value
    .toLocaleLowerCase('ar-EG')
    .replace(/[ًٌٍَُِّْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parsePayrollReason(text: string) {
  const match = text.match(/(?:بسبب|عشان|علشان)\s+([\s\S]+)$/i);
  return match?.[1]?.trim() || '';
}

function payrollWriteErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (/finalized_payroll_cycle_is_immutable/.test(message)) return 'دورة الراتب مقفولة أو معتمدة، فالنظام رفض تعديلها.';
  if (/not_authorized|permission|42501/i.test(message)) return 'حسابك غير مصرح له بالتسجيل للموظف ده أو الدورة دي.';
  if (/invalid_payroll_manual_entry|reason_required/i.test(message)) return 'راجع المبلغ والسبب ودورة الراتب.';
  return 'ماقدرتش أتأكد من التسجيل. اضغط تأكيد تاني، وهراجع السجل الأول عشان مايتسجلش مرتين.';
}

function chooseRoute(text: string) {
  const value = clean(text);
  if (/بصم|حضور|انصراف/.test(value)) {
    return { href: '/attendance-report?tab=daily', label: 'مركز الحضور', note: 'افتح سجل الحضور واختر الإجراء المناسب.' };
  }
  if (/اجازه|اجازات|غياب/.test(value)) {
    return { href: '/time-off', label: 'الإجازات', note: 'افتح طلبات الإجازة ورصيد الموظف.' };
  }
  if (/خصم|مكافا|حافز|جزاء/.test(value)) {
    return { href: '/penalty-incentive', label: 'الخصومات والمكافآت', note: 'افتح سجل الجزاءات والمكافآت.' };
  }
  if (/مهمه|مهام|تابع|متابعه/.test(value)) {
    return { href: '/employee-operating-system', label: 'مهام الفريق', note: 'افتح مهام الفريق ومتابعتها.' };
  }
  if (/مبيعات|تقرير|تحليل|ارقام|مقارنه/.test(value)) {
    return { href: '/consolidated-reports', label: 'التقارير المجمعة', note: 'افتح تقارير الإدارة المتاحة لحسابك.' };
  }
  if (/راكد|رواكد|اكسبير|صلاحيه|انتهاء/.test(value)) {
    return { href: '/stock-liberation', label: 'الرواكد والإكسبير', note: 'افتح تحرير المخزون لمراجعة الأصناف.' };
  }
  if (/مشتريات|مورد|مخزون/.test(value)) {
    return { href: '/purchase-cycle-report', label: 'المشتريات', note: 'افتح تقرير دورة المشتريات.' };
  }
  if (/استوري|عروض|تسويق|فيس|سوشيال|صفحه/.test(value)) {
    return { href: '/stories', label: 'الاستوريز والعروض', note: 'افتح خطة الاستوريز والعروض.' };
  }
  if (/دليفري|توصيل/.test(value)) {
    return { href: '/delivery', label: 'إدارة التوصيل', note: 'افتح متابعة التوصيل.' };
  }
  return null;
}

function guidance(text: string, q?: Question) {
  if (/تسويق|عروض|استوري|ستوري|بوست/.test(text) || (q?.topic === 'stories' && !/مبيعات|عملاء/.test(text))) return 'اختار عرض واحد متوفر في الفرعين، وثبّت وقت النشر. جرّب رسالتين مختلفتين وسجّل الاستفسارات والطلبات لكل فرع قبل تقييم النتيجة.';
  if (/مبيعات/.test(text) || (!/عملاء/.test(text) && (q?.topic === 'sales' || q?.topic === 'buyers'))) return 'ابدأ بمقارنة عدد الفواتير ومتوسطها. لو العدد أقل راجع الطلبات غير المكتملة، ولو المتوسط أقل راجع النواقص ومزيج الأصناف. اكتب «قارن بالفترة السابقة» بعد سؤال المبيعات.';
  if (/عملاء/.test(text) || q?.topic === 'customers') return 'راجع المتابعات المتأخرة أولًا، ثم اختار مجموعة صغيرة من العملاء المعرّضين للتوقف. قارن عدد اللي رجعوا للشراء بعد أسبوع.';
  if (q?.topic === 'expiry' || q?.topic === 'dead' || q?.topic === 'stock') return 'ابدأ بأعلى قيمة معرضة للخسارة. طابق الرصيد الفعلي وموعد قبول المرتجع قبل طلب تحويل بين الفرعين أو مراجعة المورد.';
  if (q?.topic === 'delivery') return 'راجع وقت المزامنة، ثم الطلبات العالقة، وتأكّد من حالة التسليم قبل إسناد أي طلب مرة تانية.';
  return 'ابدأ بـ«مراجعتي اليومية» عشان تشوف أولويات التشغيل. لو محتاج اقتراح محدد جرّب «اقترح خطة للمبيعات» أو «اقترح خطة للعروض».';
}

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    hour12: false,
    timeZone: 'Africa/Cairo',
  }).format(new Date()));
  if (hour < 12) return 'صباح الخير';
  if (hour < 17) return 'مساء الخير';
  return 'مساء الخير';
}

export default function YoussefWorkspace({pagePrompt}:{pagePrompt?:string}={}) {
  const auth = useAuth();
  if (!auth.user?.id) return null;
  return <Workspace key={authorizationCacheScopeKey(auth.user) || 'signed-out'} auth={auth} pagePrompt={pagePrompt} />;
}

function Workspace({ auth,pagePrompt }: { auth: ReturnType<typeof useAuth>;pagePrompt?:string }) {
  const { user, checkPermission } = auth;
  const memoryKey = user?.id ? 'dawaa.youssef.v1:' + user.id : '';
  const { data: staff = [], isLoading: staffLoading, isError: staffError } = useStaffDirectory();
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState('');
  const [payrollDraft, setPayrollDraft] = useState<PayrollDraft | null>(null);
  const [payrollSaving, setPayrollSaving] = useState(false);
  const [payrollNotice, setPayrollNotice] = useState('');
  const [punchDraft, setPunchDraft] = useState<PunchDraft | null>(null);
  const [punchSaving, setPunchSaving] = useState(false);
  const punchLock = useRef(false);
  const [lines, setLines] = useState<ChatLine[]>([
    {
      id: 1,
      role: 'youssef',
      text: 'اسألني عن أي حاجة في الفرعين بكلامك العادي، وكمّل السؤال من غير ما تكرر تفاصيله.',
    },
  ]);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const voiceBaseDraft = useRef('');
  const payrollSubmitLock = useRef(false);
  const payrollTried = useRef<{ note: string; months: string[] }>({ note: '', months: [] });
  const currentCycle = getCycleForDate(new Date(cairoToday()+'T12:00:00'));
  const currentPayrollMonth = formatCycleDate(currentCycle.end).slice(0, 7);
  const nextId = useRef(2);

  const [memory, setMemory] = useState(() => readMemory(memoryKey));
  function canRead(q: Question) {
    const permission = subjects[q.topic][1];
    if (!checkPermission(permission)) return false;

    if (['sales','buyers'].includes(q.topic)&&!canAccessAccountRoute('/reports',user?.id)) return false;
    if (q.topic==='attendance'&&!canAccessAccountRoute('/attendance-report',user?.id)) return false;
    if (q.topic==='stories'&&!canAccessAccountRoute('/stories',user?.id))return false;
    if (q.topic==='doctors'&&!canAccessAccountRoute('/doctor-dashboard',user?.id))return false;
    if (q.topic==='conversationReviews'&&(normalizeRole(user.role)!=='general_manager'||!canAccessAccountRoute('/evaluation-lab',user?.id)))return false;
    if (q.topic==='customers'&&!canAccessAccountRoute('/customers',user?.id))return false;
    if (q.topic==='delivery'&&!canAccessAccountRoute('/delivery',user?.id))return false;
    if (['dead','expiry'].includes(q.topic)&&!canAccessAccountRoute('/stock-liberation',user?.id))return false;
    if (q.topic==='stock'&&!canAccessAccountRoute('/inventory-stock',user?.id)) return false;
    if ((q.topic === 'trade' || q.topic === 'trend') && (!checkPermission('view_sales_reports') || !canAccessAccountRoute('/reports', user?.id))) return false;
    if (permission === 'view_procurement_workspace') return canAccessAccountRoute('/procurement', user?.id);
    if (purchaseTopics.includes(q.topic) || q.topic === 'payables' || q.topic === 'payable' || q.topic === 'buyIssues') {
      return canAccessAccountRoute('/purchase-review', user?.id);
    }
    return true;
  }
  const [detached,setDetached]=useState(false);
  const latest = detached?undefined:memory.entries.find(canRead);
  const [waiting, setWaiting] = useState(false);
  const request = useRef<AbortController | null>(null);
  const local = useRef<Advisor | null>(null);
  const startup = useRef<AbortController | null>(null);
  const [support, setSupport] = useState<Support | null>(null);
  const [localState, setLocalState] = useState<'off' | 'starting' | 'on' | 'failed'>('off');
  const transcript = useRef<HTMLDivElement>(null);
  const lastPick = useRef<Choice | undefined>(undefined);
  // آخر موظف اتسأل عن بصمته، عشان «وامبارح؟» تكمل عليه.
  const lastPerson = useRef<LastAttendance | undefined>(undefined);
  // آخر كلام مع Claude في المحادثة المفتوحة بس، عشان يفهم «طب والشامي؟».
  const claudeTurns = useRef<ClaudeTurn[]>([]);
  const claudeLast = useRef(false);
  // محادثة محفوظة اتفتحت: كلامها بيترجع لـ Claude وقت السؤال، بعد ما قايمة الأسماء اللي بتتشال تتحمّل.
  const restore = useRef<ChatLine[] | null>(null);
  const lastReport = useRef<{ key: string; text: string; at: number; code: string; details: Explanation } | null>(null);
  const locked = waiting || payrollSaving || punchSaving;
  const chat = useSavedChat(lines, memory);
  const [management,setManagement]=useState<{branch:Branch;history:boolean}>({branch:null,history:false});
  function openMorning(branch:Branch=null,history=false){setManagement({branch,history});setView('morning')}
  const [follow,setFollow]=useState<{tab:FollowTab;branch:Branch}>({tab:'cash',branch:null});
  const [view, setView] = useState<'chat' | 'follow' | 'saved' | 'morning' | 'work' | 'settings'>('chat');
  const [team, setTeam] = useState(false);
  const leadChats = !pagePrompt && normalizeRole(user?.role) === 'general_manager';
  const [itemDraft, setItemDraft] = useState<ItemDraft | null>(null);
  const [recent, setRecent] = useState<ThreadSummary[]>([]);
  const [activeId, setActiveId] = useState('');
  const [due, setDue] = useState(0);
  const staffNames = useMemo(() => staff.map(p => p.name).filter(Boolean), [staff]);
  const countDue = useCallback((rows: WorkItem[]) => {
    const today = cairoToday();
    setDue(rows.filter(r => (r.due_on && r.due_on <= today) || r.staff_state === 'done' || r.staff_state === 'blocked').length);
  }, []);
  useEffect(() => {
    if (pagePrompt) return;
    let active = true;
    // تعذّر القراءة هنا مايوقفش المحادثة. الشاشتين نفسهم بيعرضوا الخطأ.
    void listThreads('', false).then(rows => { if (active) setRecent(rows.slice(0, 12)); }).catch(() => {});
    void listItems(false).then(rows => { if (active) countDue(rows); }).catch(() => {});
    return () => { active = false; };
  }, [pagePrompt, countDue]);

  const savedId = chat.state === 'saved' ? chat.current().id : '';
  useEffect(() => {
    if (!savedId || pagePrompt) return;
    setActiveId(savedId);
    if (recent.some(t => t.id === savedId)) return;
    let active = true;
    void listThreads('', false).then(rows => { if (active) setRecent(rows.slice(0, 12)); }).catch(() => {});
    return () => { active = false; };
    // القايمة نفسها مش سبب للتحديث، المحادثة الجديدة بس.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedId, pagePrompt]);

  useEffect(() => {
    let active = true;
    void advisorSupport().then(status => { if (active) setSupport(status); }).catch(() => { if (active) setSupport(null); });
    return () => {
      active = false;
      request.current?.abort();
      cancelJob.current?.();
      startup.current?.abort();
      recognitionRef.current?.stop();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const draftKey = payrollDraft?.referenceNote || itemDraft?.id || punchDraft?.staffId || '';
  useEffect(() => {
    const element = transcript.current;
    if (!element) return;
    const top = (target: Element) => { element.scrollTop += target.getBoundingClientRect().top - element.getBoundingClientRect().top - 12; };
    // المعاينة اللي محتاجة تأكيد لازم تبان من أولها.
    const form = draftKey ? element.querySelector('[data-draft]') : null;
    if (form) { top(form); return; }
    const rows = element.querySelectorAll<HTMLElement>('[data-line]');
    if (!rows.length) { element.scrollTop = 0; return; }
    const last = rows[rows.length - 1];
    // وهو بيكتب، اللي طلع يقرا فوق مابيترجعش لتحت.
    if (lines[lines.length - 1]?.partial && element.scrollHeight - element.scrollTop - element.clientHeight > 160) return;
    // الرد الطويل بيتفتح من أوله عشان الخلاصة تبان الأول.
    if (last && !lines[lines.length - 1]?.busy && last.offsetHeight > element.clientHeight - 40) top(last);
    else element.scrollTop = element.scrollHeight;
  }, [lines, draftKey]);

  useEffect(() => {
    if (memory.temporary) return;
    const reload = () => setMemory(readMemory(memoryKey));
    function storage(event: StorageEvent) {
      if (event.key !== memoryKey && event.key !== null) return;
      lastReport.current = null;
      if (!event.newValue) { setArchives([]); resetChat(false); }
      else reload();
    }
    window.addEventListener('storage', storage);
    window.addEventListener('focus', reload);
    const timer = window.setInterval(reload, 60000);
    return () => {
      window.removeEventListener('storage', storage);
      window.removeEventListener('focus', reload);
      window.clearInterval(timer);
    };
  }, [memoryKey, memory.temporary]);

  function stopLocal() {
    startup.current?.abort();
    startup.current = null;
    local.current = null;
    setLocalState('off');
  }

  async function enableLocal() {
    if (!support || startup.current || policy({provider:'browser',enabled:true},checkPermission('view_executive_dashboard'))!=='local') return;
    const controller = new AbortController();
    startup.current = controller;
    setLocalState('starting');
    try {
      const instance = await startAdvisor(support.mode, controller.signal);
      if (controller.signal.aborted) return;
      local.current = instance;
      setLocalState('on');
    } catch {
      if (controller.signal.aborted) return;
      startup.current = null;
      setLocalState('failed');
    }
  }

  function resetChat(erase: boolean) {
    lastPick.current=undefined;
    claudeTurns.current=[];
    restore.current=null;
    claudeLast.current=false;
    if (erase) setArchives([]);
    window.speechSynthesis?.cancel();
    setDetached(false);
    cancelJob.current?.();
    setStage('');
    request.current?.abort();
    request.current = null;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognition?.stop();
    stopLocal();
    setWaiting(false);
    setDraft('');
    setListening(false);
    setVoiceMessage('');
    lastReport.current = null;
    if (!payrollSubmitLock.current) {
      setPayrollDraft(null);
      setPayrollNotice('');
    }
    attach(false);
    setItemDraft(null);
    if(!punchLock.current)setPunchDraft(null);
    setActiveId('');
    chat.begin();
    const empty = erase ? saveMemory(memoryKey, { entries: [] }) : readMemory(memoryKey);
    setMemory(empty);
    setLines([{ id: nextId.current++, role: 'youssef', text: empty.temporary
      ? 'بدأنا محادثة جديدة. تعذّر التحقق من مسح التخزين في المتصفح.'
      : erase ? 'مسحت السياق وتفضيل الفرع من الجهاز وبدأنا من جديد. المحادثات المحفوظة لسه موجودة في «المحادثات»، وتقدر تمسحها من الأرشيف.' : 'محادثة جديدة. اسألني من جديد.' }]);
  }

  function remember(next: Memory) {
    const result = saveMemory(memoryKey, next);
    setMemory(result);
    return result;
  }

  function reply(line: ChatLine, message: string, followups?: string[]) {
    const answer: ChatLine = { id: nextId.current++, role: 'youssef', text: message, followups };
    setLines(existing => [...existing, line, answer]);
    setDraft('');
    setVoiceMessage('');
  }

  async function respond(line: ChatLine, q: Question | null, context: Memory, clarify?: Clarification) {
    if (q && (!canRead(q)||(q.topic==='buyIssues'&&/صغير/.test(line.text)&&!canUse('view_procurement_workspace','/procurement')))) {
      reply(line, 'الحساب الحالي مش عنده صلاحية القسم ده.');
      return;
    }
    const previous = lastReport.current;
    if (clarify && q && previous && previous.at === context.entries[0]?.at && previous.key === describe(q)) {
      reply(line, 'من آخر تقرير ظاهر في المحادثة\n' + previous.details[clarify]);
      return;
    }
    // Codes stay in this mounted conversation only. Never widen a missing lookup to all suppliers/items.
    let code = '';
    if (q && lookupTopics.includes(q.topic)) {
      const last = context.entries[0];
      const same = previous && previous.at === last?.at && (last.topic === q.topic || last.topic === 'vendor' && q.topic === 'payable');
      code = referenceCode(line.text) || (same ? previous.code : '');
      if (!code) {
        reply(line, q.topic === 'item' ? 'محتاج كود الصنف. اكتب مثلًا «مشتريات صنف ٧١٢٧٦ الشهر ده».' : q.topic === 'payable' ? 'اكتب «حساب المورد» وبعدها كود المورد.' : 'اكتب «مشتريات مورد» وبعدها الكود الظاهر في «أكبر الموردين».');
        return;
      }
    }
    const id = nextId.current++;
    setLines(rows=>[...rows,line,{id,role:'youssef',text:q?'براجع بيانات الإدارة…':'بجهز اقتراح على جهازك…',busy:true}]);
    setStage(q?describe(q):'صياغة اقتراح محلي');
    setDraft('');
    const controller = new AbortController();
    request.current = controller;
    setWaiting(true);
    const finish = (value:string,extra:Partial<Outcome>&{suggestion?:string}={})=>setLines(current=>current.map(item=>item.id===id?{...item,...extra,text:value,busy:false}:item));
    const timer = window.setTimeout(() => {
      if (request.current !== controller) return;
      controller.abort();
      request.current = null;
      setWaiting(false);
      finish('الرد أخد وقت طويل. جرّب مرة تانية.');
    }, q ? 45000 : 90000);
    cancelJob.current=()=>window.clearTimeout(timer);
    try {
      if (q) {
        const { text, details,table,source } = await answerYoussefReadRequest(q,code,line.text);
        if (controller.signal.aborted) return;
        setDetached(false);
        const at = clarify ? context.entries[0].at : Date.now();
        lastReport.current = {
          key: describe(q), details, at, code,
          text: q.topic === 'sales' || q.topic === 'buyers' ? text : '',
        };
        if (!clarify) {
          const recent = context.temporary ? activeMemory(context) : readMemory(memoryKey);
          remember({ ...recent, itemCode:undefined, entries: [{ ...q, at }, ...recent.entries] });
        }
        finish(clarify ? 'أعدت قراءة التقرير من الإدارة بنفس الاختيارات المحفوظة.\n' + details[clarify] : context.options?.concise?details.short:text,clarify?{}:{table,source});
      } else {
        const prior = context.entries[0];
        const sample = lastReport.current;
        const figures = prior && sample && describe(prior) === sample.key && Date.now() - sample.at < 60000 ? sample.text : '';
        const note = prior && canRead(prior) ? describe(prior) + '\n' + figures : '';
        const suggestion = await local.current.ask(line.text, note, controller.signal);
        if (!controller.signal.aborted) {
          const tag=suggestion.match(/\[read:(\w+)\]\s*$/);
          finish('اقتراح محلي للمراجعة · لم يُنفّذ أي إجراء\n'+reviewLocalText(suggestion.replace(/\[read:(\w+)\]\s*$/,''),note+' '+line.text),{suggestion:readSuggestion(tag?.[1])});
        }
      }
    } catch {
      if (!controller.signal.aborted) finish(q ? 'تعذّر تحميل بيانات القسم حاليًا. جرّب تاني أو افتح التقرير من الاختصارات.' : 'تعذّر توليد الاقتراح على الجهاز. تقدر تكمّل أسئلتك عن بيانات الإدارة.');
    } finally {
      window.clearTimeout(timer);
      if (request.current === controller) {
        request.current = null;
        setWaiting(false);
      }
    }
  }

  const visibleLinks = useMemo(
    () => QUICK_LINKS.filter((item) => canAccessAccountRoute(item.href.split('?')[0],user?.id)&&(!item.permission || checkPermission(item.permission))),
    [checkPermission,user?.id]
  );

  const [stage,setStage]=useState('');
  const cancelJob=useRef<(()=>void)|undefined>(undefined);
  const [attachment,attach]=useState(false);
  const [archives,setArchives]=useState<Array<{lines:ChatLine[]; memory:Memory;detached:boolean;thread?:{id:string;stored:boolean}}>>(()=>
    (memory.history||[]).filter(h=>h.entries[0]&&canRead(h.entries[0])).map(h=>({
      lines:[{id:1,role:'youssef',text:'الموضوع المحفوظ · '+describe(h.entries[0])+'\nاسأل من جديد لتحديث البيانات. النصوص والأرقام مش محفوظة.'}],
      memory:h,detached:false
    }))
  );
  function switchThread(index?:number) {
    lastPick.current=undefined;
    lastPerson.current=undefined;
    if (locked || listening) return;
    const target=index==null?null:archives[index];
    attach(false);
    const saved=lines.length>1||memory.entries.length?[{lines,memory,detached,thread:chat.current()}]:[];
    const threads=[...saved,...archives.filter((_,i)=>i!==index)].slice(0,10);
    setArchives(threads);
    resetChat(false);
    if(target?.thread)chat.begin(target.thread);
    if(target?.lines.at(-1)?.ai){
      restore.current=target.lines;
      claudeLast.current=true;
    }
    setDetached(!!target?.detached);
    remember({history:threads.filter(t=>!t.detached).map(t=>({entries:t.memory.entries,itemCode:t.memory.itemCode})),entries:target?.memory.entries||[],itemCode:target?.memory.itemCode,preference:memory.preference,options:memory.options});
    setLines(target?.lines||[{id:nextId.current++,role:'youssef',text:'اسألني عن أي حاجة في الفرعين بكلامك العادي.'}]);
  }
  async function openSaved(id:string) {
    if (request.current || payrollSubmitLock.current || punchLock.current || listening) return;
    const saved=await openThread(id);
    if(punchLock.current)return;
    const first=nextId.current;
    nextId.current+=saved.messages.length+1;
    const loaded=fromSaved(saved.messages,first) as ChatLine[];
    resetChat(false);
    chat.begin({id:saved.id,stored:true},saved.messages.map((m,i)=>({line:first+i,id:m.id})));
    // السياق القديم بيكمّل الموضوع والفترة بس. أي رقم جديد بيتقرا من البيانات الحالية.
    const at=Date.now();
    remember({...readMemory(memoryKey),entries:(saved.context.entries||[]).map(q=>({...q,at})),itemCode:saved.context.itemCode});
    restore.current=loaded;
    claudeLast.current=!!loaded.at(-1)?.ai;
    setLines(loaded);
    setActiveId(saved.id);
    setView('chat');
  }
  function draftItem(line:ChatLine) {
    const asked=line.role==='owner'?line.text:[...lines.slice(0,lines.indexOf(line))].reverse().find(l=>l.role==='owner')?.text||line.text;
    setItemDraft(emptyItem({title:asked.replace(/\s+/g,' ').slice(0,300),details:line.role==='youssef'?line.text.slice(0,3000):''}));
  }
  function stopRequest() {
    request.current?.abort();
    request.current=null;
    cancelJob.current?.();
    cancelJob.current=undefined;
    setStage('');
    setWaiting(false);
    setLines(list=>list.map(row=>row.busy?{...row,text:'وقفت الطلب. تقدر تعدّله وتجرب تاني.',busy:false}:row));
  }
  function canUse(perm:string,path:string) {
    return checkPermission(perm)&&canAccessAccountRoute(path,user?.id);
  }
  async function runSteps(line:ChatLine, steps:Step[], context:Memory) {
    const controller=new AbortController();
    request.current=controller;
    setWaiting(true);
    const id=nextId.current++;
    setLines(rows=>[...rows,line,{id,role:'youssef',text:'براجع طلبك…',busy:true}]);
    setDraft('');
    setVoiceMessage('');
    const answers:ChatLine[]=[];
    const finish=()=>setLines(rows=>rows.flatMap(row=>row.id===id?answers:row));
    const timer=window.setTimeout(()=>{
      if(request.current!==controller)return;
      controller.abort();
      request.current=null;
      setStage('');
      setWaiting(false);
      answers.push({id:nextId.current++,role:'youssef',text:'الطلب أخد وقت طويل. راجع الاتصال وجرّب تاني.'});
      finish();
    },60000);
    cancelJob.current=()=>window.clearTimeout(timer);
    try{
      for(const [i,step] of steps.entries()){
        if(controller.signal.aborted)return;
        const answer:ChatLine={id:nextId.current++,role:'youssef',text:''};
        setStage('طلب '+(i+1)+' من '+steps.length+' · '+(step.kind==='report'?describe(step.q):step.kind==='section'?sections[step.key][0]:step.kind==='fullReview'?'بقرا كل الأقسام':'مراجعة البيانات'));
        try{
          if ('message' in step) answer.text=step.message;
          else if(step.kind==='fullReview'){
            if(normalizeRole(user.role)!=='general_manager'||!checkPermission('view_executive_dashboard')) answer.text='مراجعة الشغل كله لحساب المدير العام بس.';
            else {
              const {reviewText}=await import('@/lib/youssefFullReview');
              const review=await readFullReview(step.branch,controller.signal);
              if(controller.signal.aborted)return;
              answer.review=review;
              answer.text=reviewText(review);
              answer.source='قراءة '+new Date().toLocaleString('ar-EG',{timeZone:'Africa/Cairo'});
              lastReport.current=null;
            }
          }
          else if(step.kind==='attendance'){
            const result=await readAttendance(step.ask,cairoToday());
            if(controller.signal.aborted)return;
            Object.assign(answer,result);
            answer.source='المصدر · مركز الحضور · قراءة '+new Date().toLocaleString('ar-EG',{timeZone:'Africa/Cairo'});
            lastReport.current=null;
          }
          else if(step.kind==='report'){
            if(!canRead(step.q)||(step.q.topic==='buyIssues'&&/صغير/.test(step.input)&&!canUse('view_procurement_workspace','/procurement'))){answer.text='القسم ده مش متاح لحسابك.';}
            else if(lookupTopics.includes(step.q.topic)&&!referenceCode(step.input)){answer.text='حدّد كود الصنف أو المورد في نفس الطلب.';}
            else {
              const result=await answerYoussefReadRequest(step.q,referenceCode(step.input),step.input);
              if(controller.signal.aborted)return;
              Object.assign(answer,result);
              const at=Date.now();
              lastReport.current={key:describe(step.q),details:result.details,at,code:referenceCode(step.input),text:''};
              context=remember({...context,itemCode:undefined,entries:[{...step.q,at},...context.entries]});
            }
          } else if(step.kind==='stockItem'||step.kind==='design'){
            if(!canUse('view_purchases','/inventory-stock')||step.kind==='design'&&!canUse('manage_operations','/stories')) answer.text='مش متاح لحسابك استخدام الأداة دي.';
            else {
              const choice={...step.choice,hidePrice:step.choice.hidePrice||!!context.options?.hidePrice&&!/قبل وبعد|بالسعر/.test(step.input)};
              const result=step.kind==='design'&&choice.days
                ?await (await import('@/lib/youssefOperations')).idleReport(choice,true)
                :await lookupStock(choice,step.kind==='design');
              if(controller.signal.aborted)return;
              Object.assign(answer,result);
              lastReport.current=null;
              context=remember({...context,itemCode:result.code,entries:[{topic:'stock',branch:choice.branch,at:Date.now(),period:null,comparison:null},...context.entries]});
            }
          } else if(step.kind==='pick'){
            const design=step.choice.pick.design;
            if(!canUse('view_purchases','/inventory-stock')||design&&!canUse('manage_operations','/stories')||step.choice.pick.mode==='top'&&!canUse('view_sales_reports','/reports')) answer.text='مش متاح لحسابك استخدام الأداة دي.';
            else {
              const result=await (await import('@/lib/youssefOfferItems')).loadPick(step.choice);
              if(controller.signal.aborted)return;
              Object.assign(answer,result);
              lastPick.current=result.choice;
              lastReport.current=null;
            }
          } else if(step.kind==='section'){
            const [label,permission,path]=sections[step.key];
            if(!canUse(permission,path)) answer.text='القسم ده مش متاح لحسابك.';
            else {
              answer.href=path;
              answer.linkLabel='فتح '+label;
              const {operations}=await import('@/lib/youssefOperations');
              const result=await operations(step.key,step.choice,step.input,{id:user.id,role:user.role,branch:user.branch,staff,signal:controller.signal,check:checkPermission});
              if(controller.signal.aborted)return;
              Object.assign(answer,result);
              lastReport.current=null;
            }
          } else answer.text='محتاج توضيح للجزء ده. ابعته لوحده من فضلك.';
        }catch{answer.text='تعذّر التحقق من البيانات. جرّب تاني من التقرير الأصلي.'}
        if(controller.signal.aborted)return;
        answers.push(answer);
      }
      const tail=steps.at(-1);
      setDetached(!['report','stockItem','design'].includes(tail.kind)||!answers.at(-1)?.source&&tail.kind!=='report');
      finish();
    }finally{
      window.clearTimeout(timer);
      if(request.current===controller){setStage('');request.current=null;setWaiting(false);cancelJob.current=undefined}
    }
  }

  const canAdvise = normalizeRole(user.role)==='general_manager' && checkPermission('view_executive_dashboard')
    && canUse('view_sales_reports','/reports') && canUse('view_purchases','/purchase-review');
  function thinkable(text: string) {
    return canAdvise && text.length<=500 && !conversationReviewRequest(text) && !(latest?.topic==='conversationReviews'&&(!!clarification(clean(text))||continues(text))) && !keepLocal(text) && !staffLoading && !staffError && hideStaff(text,staff)!==null;
  }
  async function askAdvisor(line: ChatLine, about?: Question) {
    const controller = new AbortController();
    const id = nextId.current++;
    request.current = controller;
    setWaiting(true);
    setDraft('');
    setVoiceMessage('');
    const statusOnly=ownerCommand(line.text);
    setStage(statusOnly?'متابعة مصاريف يوسف':'يوسف بيفكر');
    setLines(rows=>[...rows,line,{id,role:'youssef',text:statusOnly?'براجع عداد الاستخدام…':'ثواني، براجع الأرقام…',busy:true}]);
    const finish=(text:string,suggestion?:string,followups?:string[],ai?:boolean)=>setLines(rows=>rows.map(item=>item.id===id?{...item,text,suggestion,followups,ai,busy:false,partial:undefined}:item));
    const timer=window.setTimeout(()=>{
      if(request.current!==controller)return;
      controller.abort();
      finish('الرد اتأخر. راجع «مصاريف يوسف» قبل تكرار السؤال.');
      request.current=null;
      setWaiting(false);
      setStage('');
    },75000);
    cancelJob.current=()=>window.clearTimeout(timer);
    try {
      if(!statusOnly&&restore.current){claudeTurns.current=savedTurns(restore.current,q=>hideStaff(q,staff));restore.current=null}
      const question=(hideStaff(line.text,staff)||'')+(about?' (كلامنا عن '+describe(about)+')':'');
      const result=statusOnly?await claudeControl(line.text,controller.signal):await askClaude(question,claudeTurns.current,controller.signal,undefined,undefined,({partial,step})=>{
        if(request.current===controller)setLines(rows=>rows.map(r=>r.id===id?{...r,partial,text:step||r.text}:r));
      });
      if(!controller.signal.aborted){
        finish(result.text,result.suggestion,result.followups,!statusOnly);
        claudeLast.current=!statusOnly;
        const said=statusOnly?null:turnText(result.text);
        if(said)claudeTurns.current=[...claudeTurns.current,{role:'user' as const,text:question},{role:'assistant' as const,text:said}].slice(-6);
        else if(!statusOnly)claudeTurns.current=[];
      }
    } catch {
      // لو Claude مش متاح، الرد المجاني القديم يفضل موجود.
      if(!controller.signal.aborted)finish(statusOnly?'مش قادر أقرا عداد Claude دلوقتي. التقارير العادية شغالة.':'Claude مش متاح دلوقتي، فده اقتراح سريع من غيره:\n'+guidance(clean(line.text),about));
    } finally {
      window.clearTimeout(timer);
      if(request.current===controller){request.current=null;cancelJob.current=undefined;setStage('');setWaiting(false)}
    }
  }

  function sendMessage(value: string, continueClaude = false) {
    const text = value.trim();
    if (!text || request.current || payrollSubmitLock.current || punchLock.current || listening) return;
    const ownerLine: ChatLine = { id: nextId.current++, role: 'owner', text };
    if(pagePrompt&&/^(?:راجع|لخص|فهمني) (?:هنا|الصفحه دي|الصفحه)$/.test(clean(text))&&text!==pagePrompt){sendMessage(pagePrompt);return}
    const s = clean(text);
    const followsClaude = claudeLast.current;
    claudeLast.current = false;
    if(!followsClaude){claudeTurns.current=[];restore.current=null;}
    setPayrollDraft(null);
    setPayrollNotice('');
    setPunchDraft(null);
    // Manual punch actions never leave the application or silently write from a chat message.
    if(isPunchCommand(text)){
      claudeTurns.current=[];restore.current=null;lastPerson.current=undefined;setItemDraft(null);
      if(!mayPunch())reply(ownerLine,'التسجيل اليدوي مش متاح لحسابك.');
      else if(staffLoading||staffError)reply(ownerLine,'مش قادر أتحقق من دليل الموظفين دلوقتي. جرّب بعد ما يتحمل.');
      else {
        const planned=planPunch(text,staff,cairoToday());
        if('error' in planned)reply(ownerLine,planned.error);
        else {setPunchDraft(planned.draft);reply(ownerLine,'جهزت البصمة اليدوية للمراجعة. اختار تاريخ الشيفت الفعلي، اليوم اللي فيه البصمة وسببها واضغط تأكيد. لسه ماتسجلش حاجة.');}
      }
      return;
    }
    const followAsk=followRequest(text);
    if(followAsk){
      const tab=followAsk.tab??(mayFinance?'cash':'team');
      if(!(tab==='team'?mayTeam:mayFinance))reply(ownerLine,'القسم ده مش متاح لحسابك هنا.');
      else {setDraft('');setFollow({tab,branch:followAsk.branch});setView('follow');}
      return;
    }
    // تقييمات الموظفين تُقرأ محليًا مهما كان أسلوب السؤال؛ لا تُرسل إلى النموذج الخارجي.
    if(conversationReviewRequest(text)){
      const context=memory.temporary?activeMemory(memory):readMemory(memoryKey);
      const entries=detached?[]:context.entries.filter(canRead);
      void runSteps(ownerLine,planAssistant(text,entries,context.preference?.branch),{...context,entries});
      return;
    }
    const managementAsk=managementRequest(text,lines[lines.length-1]);
    if(asksForMorning(text)||managementAsk){
      if(!mayMorning)reply(ownerLine,'اعتماد الصبح متاح للمدير من صفحة يوسف بصلاحيات المبيعات والمخزون والمشتريات.');
      else {setDraft('');openMorning(managementAsk?.branch??null,managementAsk?.history??false);}
      return;
    }
    if(canAdvise && ownerCommand(text)){
      void askAdvisor(ownerLine);
      return;
    }
    // قبل أي تفسير تاني: كلام القرار نفسه ممكن يكون فيه «خصم» أو «فرع شكري».
    const [request0]=planAssistant(text);
    if(request0.kind==='item'){
      setItemDraft(emptyItem(withStaffName(request0.item,staffNames)));
      reply(ownerLine,'جهزت '+itemNames[request0.item.kind]+' للمراجعة. راجع البيانات تحت واضغط حفظ. لسه ماتسجلش حاجة.');
      return;
    }
    if(request0.kind==='items'){
      setDraft('');
      setView('work');
      return;
    }
    // بصمة موظف باسمه: من مركز الحضور على طول، ومابتروحش لـ Claude.
    const presence=attendanceAsk(text,staff,cairoToday(),lastPerson.current);
    lastPerson.current=undefined;
    if(presence){
      if(!canRead({topic:'attendance',branch:null,period:null,comparison:null}))reply(ownerLine,'الحضور مش متاح لحسابك.');
      else if(staffLoading||staffError)reply(ownerLine,staffError?'مش قادر أقرا أسماء الموظفين دلوقتي. جرّب تاني.':'أسماء الموظفين لسه بتحمّل. جرّب تاني بعد لحظة.');
      else if(presence.kind==='say'){
        if(presence.period)lastPerson.current={period:presence.period};
        reply(ownerLine,presence.text,presence.followups);
      }
      else {
        if(presence.kind==='person')lastPerson.current=presence;
        void runSteps(ownerLine,[{input:text,kind:'attendance',ask:presence}],memory.temporary?activeMemory(memory):readMemory(memoryKey));
      }
      return;
    }
    // الأرقام المباشرة من القواعد. السؤال اللي محتاج تفكير، أو متابعة لكلامه، بيروح لـ Claude.
    const contextualDiscussion = !followsClaude && !!latest && !!lastReport.current
      && !!(lines.at(-1)?.source || lines.at(-1)?.table)
      && lastReport.current.key===describe(latest) && lastReport.current.at===latest.at
      && !['attendance','doctors','conversationReviews',...lookupTopics].includes(latest.topic)
      && discussionFollowup(text) && !action.test(s);
    if(thinkable(text)&&(contextualDiscussion||needsThinking(text)||(followsClaude&&(continueClaude||continues(text)||!!clarification(s)))||(clarification(s)==='next'&&!!latest&&!['attendance','doctors','conversationReviews',...lookupTopics].includes(latest.topic)))){
      // نرسل وصف الموضوع والفترة فقط، وليس نص التقرير المحلي.
      const last=contextualDiscussion?latest:followsClaude||s.split(' ').length>4||detached?undefined:(memory.temporary?activeMemory(memory):readMemory(memoryKey)).entries.find(canRead);
      void askAdvisor(ownerLine,last);
      return;
    }
    if (/^(?:محادثه جديده|ابدا من جديد)$/.test(s)) { switchThread(); return; }
    if (forget.test(s) || s==='انسي كل حاجه') {
      resetChat(true);
      return;
    }
    const context = memory.temporary ? { ...activeMemory(memory), temporary: true } : readMemory(memoryKey);
    context.entries = context.entries.filter(canRead);
    if(detached&&!recall.test(s)){
      context.entries=[];context.itemCode=undefined;
    }
    const prior = context.entries[0];
    const clarify = clarification(s);
    if (clarify && prior?.topic==='stock' && context.itemCode){
      const steps=planAssistant('رصيد صنف '+context.itemCode,[],prior.branch);
      void runSteps(ownerLine,steps,context);
      return;
    }
    if (clarify && (prior || !local.current)) {
      if (!prior) reply(ownerLine, 'محتاج تقرير أشرحه الأول. اكتب مثلًا «قارن عملاء الفرعين الشهر ده»، وبعدها «فهمني أكتر».');
      else void respond(ownerLine, prior, context, clarify);
      return;
    }
    if (recall.test(s)) {
      const recent = context.entries.map(q => '• ' + describe(q));
      reply(ownerLine, recent.length ? 'آخر المواضيع من الأحدث للأقدم\n' + recent.join('\n') : 'لسه مفيش موضوع محفوظ هنا.');
      return;
    }
    if (/^(?:يا يوسف )?(?:افتكر|احفظ|خلي|خليك|اعتبر|ثبت|فرعي الافتراضي|دايما)/.test(s) && /افتراضي|دايما|فرعي|فرع شكري|فرع الشامي/.test(s) && !/خصم|موظف|حضور|بصم|صرف|مكافا|راتب/.test(s)) {
      const branch = mentionedBranch(s);
      if (branch === undefined) reply(ownerLine, 'اختار «خلي شكري الافتراضي» أو «خلي الشامي الافتراضي» أو «خلي الفرعين الافتراضي».');
      else {
        const saved = remember({ ...context, preference: { branch, at: Date.now() } });
        reply(ownerLine, 'لما تبدأ سؤال من غير تحديد فرع هستخدم ' + (branch || 'الفرعين') + (saved.temporary ? ' في المحادثة دي.' : ' لحد ما تغيّر التفضيل على الجهاز ده.'));
      }
      return;
    }
    if (/^(?:اهلا|ازيك|صباح الخير|مساء الخير|سلام|يا يوسف|مساعده|بتعمل ايه|تقدر تعمل ايه|السلام عليكم|يوسف)$/.test(s)) {
      // تحية من غير تقرير في المحادثة: موضوع قديم من الجهاز مايظهرش فوق، ومايبقاش فيه «فهمني أكتر».
      if(!lines.some(l=>l.table||l.source))setDetached(true);
      reply(ownerLine, 'أهلًا يا دكتور. جرّب تسألني كده\n• الشامي ماله الأسبوع ده؟\n• راجعلي الشغل (كل الأقسام مرة واحدة)\n• مبيعات شكري الشهر ده، ثم «أعلى يوم؟»\n• مشتريات الشامي آخر ٧ أيام، ثم «أكبر الموردين؟»\n• نسبة المشتريات للمبيعات الشهر اللي فات\n• علينا كام للموردين؟\n• مراجعة فواتير الشراء امبارح\n• مرتجعات الشهر ده\nبعد التقرير تقدر تقول «فهمني أكتر» أو «أعمل إيه؟».');
      return;
    }
    const steps=planAssistant(text,context.entries,context.preference?.branch,prior?.topic==='stock'?context.itemCode:undefined,lastPick.current);
    const first=steps[0];
    // القواعد مافهمتش الجملة: بدل ما نطلب منه يعيد الصياغة، نسأل Claude.
    if(steps.length===1&&['clarify','fallback'].includes(first.kind)&&!action.test(s)&&!chooseRoute(text)&&thinkable(text)){
      void askAdvisor(ownerLine);
      return;
    }
    // المتابعة زي «اعمل عليهم عروض» للقايمة الأخيرة بس.
    if(!steps.some(x=>x.kind==='pick'||x.kind==='clarify'||x.kind==='fallback'))lastPick.current=undefined;
    if(steps.length>1 || ['section','design','pick','stockItem','chat','arrival','clarify','fullReview'].includes(first.kind)){
      void runSteps(ownerLine,steps,context);
      return;
    }
    const normalized = normalizeArabic(text);
    if(first.kind==='payroll')setDetached(true);
    const matched = first.kind==='payroll'||/ملف|موظف|تابع|تفاصيل/.test(normalized) ? (first.kind==='payroll'&&first.reward?rewardedStaff:namedStaff)(text,staff):[];

    let response: ChatLine;
    if (first.kind==='payroll') {
      setPayrollDraft(null);
      setPayrollNotice('');
      const reward = !!first.reward;
      const amount = reward ? parseRewardAmount(text) : parsePayrollAmount(text);
      const reason = parsePayrollReason(text);
      if (!canUse('manage_payroll','/staff-payroll')) {
        response = { id: nextId.current++, role: 'youssef', text: 'حسابك الحالي مش ظاهر له إذن إدارة الرواتب.' };
      } else if (staffLoading || staffError) {
        response = {
          id: nextId.current++,
          role: 'youssef',
          text: staffError ? 'مش قادر أتحقق من دليل الموظفين دلوقتي. افتحه وجرب تاني.' : 'دليل الموظفين لسه بيحمّل. جرّب تاني بعد لحظة.',
          href: '/team',
          linkLabel: 'فتح دليل الموظفين',
        };
      } else if (matched.length === 1 && amount) {
        const person = matched[0];
        const requestId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now());
        const nextPayrollDraft: PayrollDraft = {
          kind: reward ? 'earning' : 'deduction',
          staffId: person.id,
          staffName: person.name,
          branch: person.branch || '',
          amount,
          monthCycle: currentPayrollMonth,
          reason,
          referenceNote: 'youssef:' + requestId,
        };
        setPayrollDraft(nextPayrollDraft);
        setPayrollNotice('');
        response = {
          id: nextId.current++,
          role: 'youssef',
          text: 'جهزت معاينة ' + (reward ? 'مكافأة على الراتب' : 'خصم من الراتب') + '. راجع الموظف والمبلغ والدورة والسبب، وبعدها اضغط تأكيد التسجيل. لسه ماتسجلش حاجة.',
        };
      } else {
        response = {
          id: nextId.current++,
          role: 'youssef',
          text: reward ? 'اكتب الاسم الكامل زي ما هو في دليل الموظفين، ومبلغ واحد بالجنيه قبل السبب، زي «كافئ هاجر ٢٠٠ جنيه عشان المتابعات». هتراجع المعاينة قبل التسجيل.' : 'اكتب الاسم الكامل ومبلغ واحد بالجنيه قبل السبب، زي «خصم ١٥٠ جنيه من أحمد محمد بسبب تأخير ١٥ دقيقة». هتراجع المعاينة قبل التسجيل.',
          href: '/staff-payroll',
          linkLabel: 'فتح إدارة الرواتب',
        };
      }
      setLines((current) => [...current, ownerLine, response]);
      setDraft('');
      setVoiceMessage('');
      return;
    }
    if (matched.length && /تابع|ملف|تفاصيل|موظف/.test(normalized) && !canUse('view_staff_details','/staff')) {
      reply(ownerLine,'ملفات الموظفين مش متاحة لحسابك.');
      return;
    }
    if (matched.length === 1 && /تابع|ملف|تفاصيل|موظف/.test(normalized)) {
      response = {
        id: nextId.current++,
        role: 'youssef',
        text: staffLoading
          ? 'دليل الموظفين لسه بيحمّل. جرّب تاني بعد لحظة.'
          : staffError
            ? 'مش قادر أتحقق من دليل الموظفين دلوقتي. افتح الدليل وجرب البحث هناك.'
            : 'لقيت الموظف. افتح ملفه من التطبيق عشان تشوف البيانات المسموح بيها.',
        href: '/staff/' + matched[0].id,
        linkLabel: 'فتح ملف الموظف',
      };
    } else if (matched.length > 1 && /تابع|ملف|تفاصيل|موظف/.test(normalized)) {
      response = {
        id: nextId.current++,
        role: 'youssef',
        text: 'الاسم محتاج تحديد. افتح دليل الموظفين وابحث بالاسم الكامل عشان ما نفتحش ملف شخص تاني.',
        href: '/team',
        linkLabel: 'فتح دليل الموظفين',
      };
    } else {
      const consult = /^(?:استشاره|فكر معايا|ساعدني في|ساعدني ف )/.test(s);
      const question = !consult&&first.kind==='report'?first.q:null;
      if (question) {
        void respond(ownerLine, question, context);
        return;
      }
      const route = chooseRoute(text);
      if (local.current && !action.test(s) && !/خصم|موظف|مرضي|دواء بديل|جرعه|تشخيص/.test(s) && (creative.test(s) || consult || !route)) {
        void respond(ownerLine, null, context);
        return;
      }
      if ((creative.test(s) || consult) && !action.test(s)) {
        if (thinkable(text)) {
          void askAdvisor(ownerLine);
          return;
        }
        const hint = guidance(s, prior);
        reply(ownerLine, hint + (support && !local.current ? '\nلصياغة اقتراح حر، فعّل المحادثة المحلية.' : ''));
        return;
      }
      if (!route) {
        response = {
          id: nextId.current++,
          role: 'youssef',
          text: 'محتاج تحدد التقرير. جرّب «مبيعات امبارح»، «مشتريات شكري الشهر ده» أو «أكبر الموردين». اكتب «مساعدة» لأمثلة أكتر. أقدر كمان أراجع العملاء والدكاترة والمخزون والحضور والاستوريز والدليفري.',
        };
      } else {
        const allowed = visibleLinks.some((item) => item.href.split('?')[0] === route.href.split('?')[0]);
        response = allowed
          ? {
              id: nextId.current++,
              role: 'youssef',
              text: route.note + ' التسجيل أو الاعتماد يفضل من الشاشة الرسمية وبصلاحياتها.',
              href: route.href,
              linkLabel: 'افتح ' + route.label,
            }
          : {
              id: nextId.current++,
              role: 'youssef',
              text: 'حسابك الحالي مش ظاهر له إذن القسم ده. تقدر تطلب من مسؤول الصلاحيات مراجعته.',
            };
      }
    }

    setLines((current) => [...current, ownerLine, response]);
    setDraft('');
    setVoiceMessage('');
  }

  function mayPunch(){
    return normalizeRole(user.role)==='general_manager' && canUse('view_attendance_leaves','/attendance-report')
      && canAccessAccountRoute('/dr-wael-fingerprints',user?.id);
  }
  async function submitPunch(){
    const current=punchDraft;
    if(!current||punchLock.current||!mayPunch()||staffLoading||staffError||!validPunch(current,cairoToday()))return;
    if(!staff.some(p=>p.source==='staff'&&p.active&&p.id===current.staffId))return;
    punchLock.current=true;setPunchSaving(true);
    const announce=(text:string)=>setLines(rows=>[...rows,{id:nextId.current++,role:'youssef',text}]);
    try {
      const {recordDrWaelManualPunch}=await import('@/lib/drWaelFingerprints');
      const result=await recordDrWaelManualPunch({staffId:current.staffId,date:current.date,type:current.type,
        time:current.time,nextDay:current.placement==='next',note:current.reason.trim(),workOrder:current.reasonKind==='work_errand'});
      if(!result||typeof (result as unknown as {id?:unknown}).id!=='string')throw Error('unconfirmed');
      announce('اتسجلت بصمة '+(current.type==='check_in'?'حضور':'انصراف')+' يدوية لـ '+current.staffName+' · '+punchDate(current.date,current.placement==='next')+' الساعة '+current.time+
        (result.reason_kind==='work_errand'?' · خروج لأوردر':result.over_allowance?' · فوق سماح نسيان البصمة':' · راجع رصيد السماح')+'\nراجع حالة اعتماد اليوم في مركز الحضور؛ لم أطلب خصمًا أو اعتمادًا مستقلاً.');
    }catch{
      announce('لم أتأكد من تسجيل البصمة. راجع سجل البصمات الرسمي قبل أي محاولة جديدة؛ ممكن تكون العملية وصلت أو اترفضت بسبب بصمة موجودة أو يوم معتمد أو دورة مقفولة.');
    }finally{setPunchDraft(null);punchLock.current=false;setPunchSaving(false);}
  }

  async function submitPayrollEntry() {
    const current = payrollDraft;
    if (!current || payrollSubmitLock.current) return;
    if (!canUse('manage_payroll','/staff-payroll')) {
      setPayrollNotice('حسابك الحالي مش ظاهر له إذن إدارة الرواتب.');
      return;
    }
    if (!Number.isFinite(current.amount) || current.amount <= 0 || current.amount > 100000) {
      setPayrollNotice('اكتب مبلغًا صحيحًا بين ٠٫٠١ و١٠٠٬٠٠٠ جنيه.');
      return;
    }
    if (current.reason.trim().length < 3) {
      setPayrollNotice('اكتب سببًا واضحًا من ٣ أحرف على الأقل قبل التسجيل.');
      return;
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(current.monthCycle) || current.monthCycle > currentPayrollMonth) {
      setPayrollNotice('اختار دورة راتب صحيحة ومفتوحة بحد أقصى الدورة الحالية.');
      return;
    }
    payrollSubmitLock.current = true;
    setPayrollSaving(true);
    setPayrollNotice('');
    const what = current.kind === 'earning' ? 'مكافأة' : 'خصم';
    const announce = (amount: number, month: string) => {
      setLines((existing) => [...existing, {
        id: nextId.current++,
        role: 'youssef',
        text: 'اتسجل ' + what + ' ' + amount.toLocaleString('ar-EG') + ' ج.م للموظف ' + current.staffName + ' في دورة ' + month + '. سجل الرواتب هو المرجع النهائي.',
      }]);
      setPayrollDraft(null);
    };
    // المرجع بيتغير مع كل معاينة، فوجوده في السجل معناه إن المحاولة دي نفسها وصلت.
    const alreadySaved = async () => {
      for (const month of payrollTried.current.months) {
        const entries = await listPayrollManualEntries(current.staffId, month);
        const row = entries.find((entry) => entry.reference_note === current.referenceNote && entry.entry_kind === current.kind);
        if (row) {
          announce(Number(row.amount), row.month_cycle);
          return true;
        }
      }
      return false;
    };
    try {
      // بعد محاولة مش مؤكدة لازم نقرا السجل الأول. لو القراءة نفسها فشلت مانسجلش.
      if (payrollTried.current.note !== current.referenceNote) payrollTried.current = { note: current.referenceNote, months: [] };
      if (await alreadySaved()) return;
      if (!payrollTried.current.months.includes(current.monthCycle)) payrollTried.current.months.push(current.monthCycle);
      const record=await createPayrollManualEntry({
        staffId: current.staffId,
        monthCycle: current.monthCycle,
        kind: current.kind,
        category: current.kind === 'earning' ? 'incentive' : 'individual',
        amount: current.amount,
        reason: current.reason.trim(),
        referenceNote: current.referenceNote,
      });
      if (!record?.id || record.reference_note!==current.referenceNote || record.staff_id!==current.staffId ||
          record.entry_kind!==current.kind||record.month_cycle!==current.monthCycle||Number(record.amount)!==current.amount) throw Error('unverified');
      announce(current.amount, current.monthCycle);
    } catch (error) {
      if (!(await alreadySaved().catch(() => false))) setPayrollNotice(payrollWriteErrorMessage(error));
    } finally {
      payrollSubmitLock.current = false;
      setPayrollSaving(false);
    }
  }

  function startVoice() {
    const speechWindow = window as SpeechWindow;
    const SpeechRecognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceMessage('الإملاء الصوتي مش متاح في المتصفح ده. اكتب طلبك في الخانة.');
      return;
    }
    try {
      recognitionRef.current?.stop();
      const recognition = new SpeechRecognition();
      if(!('processLocally' in recognition)){
        setVoiceMessage('الإملاء المحلي مش متاح هنا. استخدم الكتابة عشان يفضل الصوت على جهازك.');
        return;
      }
      recognition.processLocally=true;
      recognition.lang = 'ar-EG';
      recognition.interimResults = true;
      voiceBaseDraft.current = draft;
      recognition.continuous = false;
      recognition.onresult = (event) => {
        if (recognitionRef.current !== recognition) return;
        const transcript = Array.from({ length: event.results.length }, (_, index) => event.results[index])
          .map((result) => result[0]?.transcript || '')
          .join(' ')
          .trim();
        if (transcript) setDraft(voiceBaseDraft.current ? voiceBaseDraft.current + ' ' + transcript : transcript);
      };
      recognition.onerror = () => {
        if (recognitionRef.current !== recognition) return;
        setVoiceMessage('ماقدرتش أسمع التسجيل. اسمح للمتصفح باستخدام المايك وجرب تاني.');
        setListening(false);
      };
      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return;
        setListening(false);
        setVoiceMessage(message => message === 'بتكلم دلوقتي…' ? '' : message);
      };
      recognitionRef.current = recognition;
      setVoiceMessage('بتكلم دلوقتي…');
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceMessage('تعذر تشغيل المايك. اكتب طلبك بدل الصوت.');
    }
  }

  // أول سطر ترحيب بس: مكانه شاشة البداية، وبيختفي أول ما الكلام يبدأ.
  const intro = lines[0]?.role === 'youssef' && !lines[0].savedAt && !lines[0].text.startsWith('الموضوع المحفوظ');
  const fresh = intro && lines.length === 1;
  const off = locked || listening;
  const lastLine = lines[lines.length - 1];
  const chips = lastLine.followups?.length ? lastLine.followups
    : !latest ? ['راجعلي الشغل', 'مراجعتي اليومية', 'مبيعات الشهر ده']
      : latest.topic === 'sales' || latest.topic === 'buyers'
        ? ['فهمني أكتر', uneven(latest) ? 'قارن نفس عدد الأيام' : latest.topic === 'sales' ? 'أعلى يوم؟' : 'قارن الفرعين', latest.comparison ? 'أعمل إيه؟' : 'قارن بالفترة السابقة']
        : ['reviewBuys', 'vendors', 'vendor'].includes(latest.topic)
          ? ['فهمني أكتر', latest.topic === 'reviewBuys' ? 'أكبر الموردين' : latest.topic === 'vendor' ? 'علينا له كام؟' : 'علينا كام للموردين؟', uneven(latest) ? 'قارن نفس عدد الأيام' : 'قارن بالفترة السابقة']
          : latest.topic === 'trend' || latest.topic === 'buyDays'
            ? ['فهمني أكتر', 'نسبة المشتريات للمبيعات', 'الفرعين مع بعض']
            : ['فهمني أكتر', 'أعمل إيه؟', 'مساعدة'];
  const studio = canUse('view_purchases', '/inventory-stock') && canUse('manage_operations', '/stories');
  const mayReviewAll = normalizeRole(user.role) === 'general_manager' && checkPermission('view_executive_dashboard');
  const mayMorning = mayReviewAll && !pagePrompt && canUse('view_purchases','/inventory-stock')
    && canUse('view_purchases','/purchase-review') && canUse('view_sales_reports','/reports');
  const mayFinance=mayMorning && canUse('view_dashboard','/consolidated-reports') && canUse('view_purchases','/shift-handovers');
  const mayTeam=mayMorning && canUse('view_team','/staff-monthly-evaluation') && canUse('view_attendance_leaves','/attendance-report')
    && canUse('view_doctor_dashboard','/doctor-dashboard') && checkPermission('view_all_doctors_performance');
  async function readFullReview(branch: Branch, signal: AbortSignal) {
    const { loadFullReview } = await import('@/lib/youssefFullReviewLoad');
    return loadFullReview(branch, {
      sales: canUse('view_sales_reports', '/reports'), customers: canUse(subjects.customers[1], '/customers'),
      purchases: canUse('view_purchases', '/purchase-review'), stock: canUse(subjects.dead[1], '/stock-liberation'),
    }, signal);
  }
  const startNew = () => { switchThread(); setView('chat'); };
  const openRecent = (id: string) => void openSaved(id).catch(() => setView('saved'));

  const payrollCard = payrollDraft && (
    <section className="yw-card yw-card--money" data-draft>
      <h3><WalletCards size={18} aria-hidden /> {payrollDraft.kind === 'earning' ? 'معاينة مكافأة على الراتب' : 'معاينة خصم من الراتب'}</h3>
      <p className="yw-muted">لسه ماتسجلش حاجة. راجع البيانات وبعدها اضغط تأكيد.</p>
      <div className="yw-fields">
        <div className="yw-person"><small>الموظف</small><strong>{payrollDraft.staffName}</strong><small>{payrollDraft.branch || 'الفرع حسب ملف الموظف'}</small></div>
        <label>المبلغ بالجنيه
          <input type="number" min="0.01" max="100000" step="0.01" inputMode="decimal" value={payrollDraft.amount} onChange={(event) => setPayrollDraft((current) => current ? { ...current, amount: Number(event.target.value) } : current)} className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm" />
        </label>
        <label>دورة الراتب
          <input type="month" min="2000-01" max={currentPayrollMonth} value={payrollDraft.monthCycle} onChange={(event) => setPayrollDraft((current) => current ? { ...current, monthCycle: event.target.value } : current)} className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm" />
          <small>الدورة الحالية: {currentCycle.label}</small>
        </label>
        <label>{payrollDraft.kind === 'earning' ? 'سبب المكافأة' : 'سبب الخصم'}
          <textarea value={payrollDraft.reason} onChange={(event) => setPayrollDraft((current) => current ? { ...current, reason: event.target.value } : current)} rows={2} className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm" placeholder="اكتب السبب" />
        </label>
      </div>
      <p className="dawaa-alert dawaa-alert--warning text-sm leading-6">{payrollDraft.kind === 'earning' ? 'المكافأة هتتضاف على راتب الدورة دي، والسبب هيظهر للموظف في كشف المرتب. الحافز التلقائي مش بيتغير.' : 'الخصم هيتشال من راتب الدورة دي، والسبب هيظهر للموظف في كشف المرتب.'} لو الدورة مقفولة، التسجيل هيترفض.</p>
      {payrollNotice ? <p role="alert" className="dawaa-alert dawaa-alert--danger text-sm leading-6">{payrollNotice}</p> : null}
      <div className="yw-row">
        <button type="button" onClick={() => void submitPayrollEntry()} disabled={locked || payrollDraft.reason.trim().length < 3} className={button + ' yw-btn--on'}>
          {payrollSaving ? 'جاري التسجيل…' : payrollDraft.kind === 'earning' ? 'تأكيد المكافأة وتسجيلها' : 'تأكيد الخصم وتسجيله'}
        </button>
        <button type="button" onClick={() => { setPayrollDraft(null); setPayrollNotice(''); }} disabled={payrollSaving} className={button}>إلغاء</button>
      </div>
    </section>
  );

  const message = (line: ChatLine) => {
    const mine = line.role === 'owner';
    return (
      <article key={line.id} data-line className={'yw-msg ' + (mine ? 'yw-msg--me' : 'yw-msg--him')}>
        {!mine && <span className="yw-avatar" aria-hidden><Sparkles size={16} /></span>}
        <div className="yw-bubble-wrap">
          <div className="yw-bubble">
            {line.busy ? <LiveReply text={line.text} partial={line.partial} />
              : line.review
                ? <Suspense fallback={<p className="whitespace-pre-line break-words">{line.text}</p>}>
                    <FullReviewCard decide={mayMorning ? ()=>openMorning(line.review.branch) : undefined} review={line.review} disabled={off} ask={sendMessage} task={f=>setItemDraft(emptyItem({title:f.todo,details:f.title+'\n'+f.detail,branch:f.branch}))}/>
                  </Suspense>
                : mine ? <p className="whitespace-pre-line break-words">{line.text}</p> : <RichText text={line.text} />}
            {line.suggestion && <button type="button" disabled={off} className={button + ' yw-btn--on mt-3'} onClick={()=>sendMessage(line.suggestion)}>{line.savedAt?'جهّز التصميم بالرصيد الحالي':'افتح'} · {line.suggestion}</button>}
            {line.href ? <Link className={button + ' yw-btn--on mt-3'} to={line.href}>{line.linkLabel || 'فتح القسم'}<ArrowLeft size={14} aria-hidden /></Link> : null}
            {mine || line.busy || fresh ? null : <ReplyTools line={line} studio={studio}>
              <button className="yw-tool" type="button" disabled={off} onClick={()=>draftItem(line)}><ListPlus size={15} aria-hidden />اعملها مهمة</button>
            </ReplyTools>}
          </div>
          {mine && <div className="yw-mine-tools">
            <button className="yw-tool" type="button" disabled={off} onClick={()=>{setDraft(line.text);document.getElementById('youssef-command')?.focus()}}><Pencil size={13} aria-hidden />تعديل</button>
            <button className="yw-tool" type="button" disabled={off} onClick={()=>draftItem(line)}><ListPlus size={14} aria-hidden />مهمة</button>
          </div>}
          {line.savedAt&&<small className="yw-muted">{!mine?'رد محفوظ من ':''}{new Date(line.savedAt).toLocaleString('ar-EG',{timeZone:'Africa/Cairo',dateStyle:'medium',timeStyle:'short'})}</small>}
        </div>
      </article>
    );
  };

  const settings = (
    <div className="yw-settings">
      {canAdvise && <UsageCard disabled={locked} />}
      <SettingsCard title="طريقة الرد">
        <label className="yw-field">الفرع لما ماتحددش فرع
          <select className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm" disabled={locked} value={memory.preference?.branch||''} onChange={e=>remember({...memory,preference:{branch:mentionedBranch(clean(e.target.value))??null,at:Date.now()}})}>
            {['','فرع شكري','فرع الشامي'].map(b=><option key={b} value={b}>{b||'الفرعين'}</option>)}
          </select>
        </label>
        {(['concise','hidePrice'] as const).map(k=><label key={k} className="yw-check"><input type="checkbox" disabled={locked} checked={!!memory.options?.[k]} onChange={e=>remember({...memory,options:{concise:false,hidePrice:false,...memory.options,[k]:e.target.checked}})}/>{k==='concise'?'اختصر التقارير':'التصميمات من غير أسعار'}</label>)}
      </SettingsCard>
      <SettingsCard title="الذاكرة" note={memory.temporary ? 'مؤقتة في الصفحة دي بس.' : 'المحادثات محفوظة على حسابك وبتفتح من أي جهاز. الموضوع والفرع والتواريخ محفوظين على المتصفح ده لمدة ٧ أيام.'}>
        {memory.entries.filter(canRead).map((q, index) => (
          <div key={q.at+'-'+index} className="yw-topic">
            <span>{describe(q)}</span>
            {!lookupTopics.includes(q.topic)&&q.topic!=='stock'&&<button type="button" disabled={off} className={button} onClick={()=>{
              setView('chat');setPayrollDraft(null);setPayrollNotice('');void respond({id:nextId.current++,role:'owner',text:'تحديث · '+describe(q)},q,memory);
            }}>تحديث</button>}
          </div>
        ))}
        <button type="button" disabled={payrollSaving} onClick={() => { resetChat(true); setView('chat'); }} className={button}>امسح الذاكرة وابدأ من جديد</button>
      </SettingsCard>
      {support && <SettingsCard title="مسودات على جهازك" note={localState === 'on' ? 'مفعّلة للمحادثة دي.' : 'اختيارية ومجانية، للأفكار والمسودات بس.' + (support.download ? ' أول تشغيل ممكن يحمّل ملفات كبيرة، فاستخدم واي فاي.' : '')}>
        <button type="button" disabled={locked} onClick={() => localState === 'on' || localState === 'starting' ? stopLocal() : void enableLocal()} className={button}>
          {localState === 'on' ? 'إيقاف' : localState === 'starting' ? 'جاري التجهيز · إلغاء' : 'تفعيل'}
        </button>
        {localState === 'failed' ? <p role="alert" className="yw-muted">تعذّر التجهيز. راجع مساحة الجهاز وجرب تاني.</p> : null}
      </SettingsCard>}
      <SettingsCard title="اختصارات الإدارة">
        <div className="yw-links">
          {visibleLinks.map(({ icon: Icon, ...item }) => <Link key={item.href} to={item.href}><Icon size={17} aria-hidden /><span>{item.label}</span></Link>)}
        </div>
      </SettingsCard>
    </div>
  );

  return (
    <div className={'yw' + (pagePrompt ? ' yw--dock' : '')} dir="rtl">
      {!pagePrompt && <aside className="yw-rail" aria-label="آخر المحادثات">
        <button type="button" className="yw-new" disabled={off} onClick={startNew}><Plus size={17} aria-hidden />محادثة جديدة</button>
        <h3>آخر المحادثات</h3>
        <nav>
          {recent.map(t => <button key={t.id} type="button" title={t.title} disabled={off} aria-current={t.id === activeId ? 'true' : undefined} onClick={() => openRecent(t.id)}>{t.title}</button>)}
          {!recent.length && <p className="yw-muted">أي سؤال هتسأله هيتحفظ هنا.</p>}
        </nav>
        {recent.length > 0 && <button type="button" className="yw-all" onClick={() => setView('saved')}>كل المحادثات والبحث</button>}
      </aside>}
      <section className="yw-main">
        <header className="yw-top">
          <div className="yw-who">
            <span className="yw-avatar yw-avatar--mid" aria-hidden><Sparkles size={19} /></span>
            <div>
              <h1>{pagePrompt ? 'اسأل عن الصفحة' : 'يوسف'}</h1>
              <p>{latest && !fresh ? describe(latest) : 'مساعدك في إدارة الفرعين'}</p>
            </div>
          </div>
          <div role="tablist" aria-label="أقسام يوسف" className="yw-tabs">
            {([['chat','المحادثة',Sparkles],['saved','المحفوظات',MessagesSquare],['work','المهام',ClipboardList],['settings','الإعدادات',Settings2]] as const).map(([k,label,Icon])=>
              <button key={k} type="button" role="tab" aria-selected={view===k} aria-label={k==='work'&&due>0?label+' ('+due+')':label} onClick={()=>setView(k)}>
                <Icon size={17} aria-hidden /><span>{label}</span>
                {k==='work'&&due>0&&<b>{due.toLocaleString('ar-EG')}</b>}
              </button>)}
          </div>
          <button type="button" className="yw-icon yw-new-small" aria-label="محادثة جديدة" title="محادثة جديدة" disabled={off} onClick={startNew}><Plus size={19} aria-hidden /></button>
        </header>
        {view!=='chat'&&<div className="yw-scroll"><div className="yw-column"><Suspense fallback={<p className="p-4">لحظة…</p>}>
          {view==='saved'?<>{leadChats&&<div role="group" aria-label="محادثات مين" className="yw-row mb-3">
              {([[false,'محادثاتي'],[true,'محادثات خدمة العملاء']] as const).map(([k,label])=><button key={label} type="button" aria-pressed={team===k} className={button+(team===k?' yw-btn--on':'')} onClick={()=>setTeam(k)}>{label}</button>)}
            </div>}
            {leadChats&&team?<TeamChats/>:<SavedChats open={openSaved} disabled={off} removed={id=>{setRecent(rows=>rows.filter(t=>t.id!==id));if(chat.current().id===id)resetChat(false)}}/>}</>
            :view==='follow' ? <OwnerFollow initial={follow} finance={mayFinance} team={mayTeam} archive={b=>openMorning(b,true)} close={()=>setView('chat')}/>
            :view==='morning' ? (mayMorning ? <MorningApprovals initial={management} allowCodes={canUse(subjects.customers[1], '/customers')} review={signal=>readFullReview(null,signal)} close={()=>setView('chat')}/> : <p>مراجعة الصبح مش متاحة للحساب ده.</p>)
            :view==='work'?<>{mayMorning&&<button type="button" className={button+' yw-btn--on mb-3'} onClick={()=>openMorning()}>اعتماد الصبح</button>}<WorkItems names={staffNames} openThread={openSaved} changed={countDue}/></>:settings}
        </Suspense></div></div>}
        <div className={view==='chat'?'yw-chat':'hidden'}>
          {chat.state==='failed'&&<div role="alert" className="yw-alert">الرسايل دي لسه ماتحفظتش.
            <button type="button" className="underline" onClick={chat.retry}>جرّب تاني</button>
            {archives.length>0&&<select aria-label="محادثات سابقة" disabled={off} value="" onChange={e=>switchThread(Number(e.target.value))}>
              <option value="" disabled>محادثات سابقة ({archives.length})</option>
              {archives.map((t,i)=><option key={i} value={i}>{i+1} · {t.memory.entries[0]?describe(t.memory.entries[0]):'محادثة'}</option>)}
            </select>}
          </div>}
          <div ref={transcript} className="yw-scroll" aria-live="polite" aria-busy={waiting}>
            <div className="yw-column">
              {fresh ? <Welcome title={greeting() + ' يا دكتور'} note={lines[0].text} due={pagePrompt ? 0 : due} resume={pagePrompt ? undefined : recent[0]?.title} disabled={off}
                ask={sendMessage} follow={mayFinance||mayTeam} approve={mayMorning ? ()=>openMorning() : undefined} openWork={() => setView('work')} openResume={() => openRecent(recent[0].id)}
                list={pagePrompt ? [] : starters({
                  all: normalizeRole(user.role) === 'general_manager' && checkPermission('view_executive_dashboard'), think: canAdvise,
                  sales: canUse(subjects.sales[1], '/reports'), stock: canUse(subjects.dead[1], '/stock-liberation'),
                  attendance: canUse(subjects.attendance[1], '/attendance-report'), design: studio,
                })} />
                : lines.slice(intro ? 1 : 0).map(message)}
              {itemDraft&&<div data-draft><ItemForm key={itemDraft.id} start={itemDraft} names={staffNames} thread={chat.storedId} cancel={()=>setItemDraft(null)} saved={(d,sent)=>{
                setItemDraft(null);
                setLines(rows=>[...rows,{id:nextId.current++,role:'youssef',text:'اتسجل '+itemNames[d.kind]+' · '+d.title+(d.due_on?'\nالموعد '+dueText(d):'')+(sent?'\nاتبعتت لـ '+sent+'. هتشوف الرد في «المهام».':'\nهتلاقيه في «المهام».')}]);
                void listItems(false).then(countDue).catch(()=>{});
              }}/></div>}
              {payrollCard}
              {punchDraft && mayPunch() && <section className="yw-card" data-draft>
                <h3><Fingerprint size={18} aria-hidden /> معاينة بصمة يدوية</h3>
                <div className="yw-fields">
                  <div className="yw-person"><small>الموظف</small><strong>{punchDraft.staffName}</strong><small>{punchDraft.branch}</small></div>
                  <div><small>نوع البصمة</small><strong>{punchDraft.type==='check_in'?'حضور':'انصراف'}</strong></div>
                  <label>تاريخ الشيفت<input type="date" value={punchDraft.date} max={cairoToday()} disabled={locked} onChange={e=>setPunchDraft(d=>d?{...d,date:e.target.value}:d)} className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm"/></label>
                  <label>الساعة بتوقيت القاهرة<input type="time" value={punchDraft.time} disabled={locked} onChange={e=>setPunchDraft(d=>d?{...d,time:e.target.value}:d)} className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm"/></label>
                  {punchDraft.type==='check_out' && <label>تاريخ الانصراف<select value={punchDraft.placement} disabled={locked} onChange={e=>setPunchDraft(d=>d?{...d,placement:e.target.value as PunchDraft['placement']}:d)} className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm"><option value="">اختار</option><option value="same">نفس تاريخ الشيفت</option><option value="next">صباح اليوم التالي للشيفت</option></select></label>}
                  <label>نوع السبب<select value={punchDraft.reasonKind} disabled={locked} onChange={e=>setPunchDraft(d=>d?{...d,reasonKind:e.target.value as PunchDraft['reasonKind']}:d)} className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm"><option value="">اختار</option><option value="forgot">نسيان البصمة</option>{punchDraft.type==='check_out' && <option value="work_errand">خروج بسبب أوردر</option>}</select></label>
                  <label>السبب والدليل<textarea rows={2} maxLength={200} value={punchDraft.reason} disabled={locked} onChange={e=>setPunchDraft(d=>d?{...d,reason:e.target.value}:d)} className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm"/></label>
                </div>
                {punchDraft.date&&punchDraft.placement&&<p>وقت البصمة الفعلي: {punchDate(punchDraft.date,punchDraft.placement==='next')} · {punchDraft.time}</p>}
                <p className="dawaa-alert dawaa-alert--warning text-sm leading-6">التسجيل يدوي ومش بصمة جهاز؛ ممكن يدخل في عداد نسيان البصمات. لن يطلب يوسف خصمًا أو اعتمادًا مستقلاً. النظام يرفض التكرار والدورات المقفولة.</p>
                <div className="yw-row"><button type="button" disabled={locked||!validPunch(punchDraft,cairoToday())} onClick={()=>void submitPunch()} className={button+' yw-btn--on'}>{punchSaving?'جاري التسجيل…':'تأكيد تسجيل البصمة'}</button><button type="button" disabled={locked} onClick={()=>setPunchDraft(null)} className={button}>إلغاء</button></div>
              </section>}
            </div>
          </div>
          <form className="yw-composer" onSubmit={(event) => { event.preventDefault(); sendMessage(draft); }}>
            <div className="yw-column">
              {attachment&&<Suspense fallback={<p>بفتح المرفقات…</p>}><Attachment close={()=>attach(false)} allowed={canUse('view_purchases','/inventory-stock')}/></Suspense>}
              {waiting ? <p className="yw-stage" role="status">{stage}</p>
                : (!fresh || pagePrompt) && <div className="yw-chips">
                  {pagePrompt&&<button type="button" disabled={off} onClick={()=>sendMessage(pagePrompt)}>{pagePrompt}</button>}
                  {!fresh && chips.map(example => <button type="button" key={example} disabled={off} onClick={() => sendMessage(example, !!lastLine.followups?.length)}>{example}</button>)}
                </div>}
              <div className="yw-box">
                <label className="sr-only" htmlFor="youssef-command">اكتب طلبك ليوسف</label>
                <textarea
                  id="youssef-command"
                  rows={1}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      sendMessage(draft);
                    }
                  }}
                  placeholder={waiting ? 'بجهّز الرد…' : fresh ? 'اسأل يوسف أي حاجة…' : 'كمّل سؤالك…'}
                  maxLength={1500}
                />
                <div className="yw-box-tools">
                  <button type="button" className="yw-icon" aria-label="إرفاق ملف" title="إرفاق ملف" aria-expanded={attachment} disabled={locked} onClick={()=>attach(!attachment)}><Paperclip size={18} aria-hidden /></button>
                  <button type="button" className="yw-icon" onClick={startVoice} disabled={off} aria-label={listening ? 'جارٍ الاستماع' : 'إملاء صوتي'} title="إملاء صوتي">{listening ? <AudioLines size={18} aria-hidden /> : <Mic size={18} aria-hidden />}</button>
                  {waiting
                    ? <button type="button" className="yw-send" aria-label="إيقاف الرد" title="إيقاف" onClick={stopRequest}><Square size={15} fill="currentColor" aria-hidden /></button>
                    : <button type="submit" className="yw-send" disabled={!draft.trim() || off} aria-label="إرسال الرسالة" title="إرسال"><ArrowUp size={19} aria-hidden /></button>}
                </div>
              </div>
              {voiceMessage ? <p className="yw-muted" role="status">{voiceMessage}</p> : <p className="yw-foot">يوسف ممكن يغلط. راجع الأرقام المهمة من التقرير.</p>}
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
