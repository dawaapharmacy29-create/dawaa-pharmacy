import { ownerCommand } from '@/lib/youssefOwnerAdvisor';
import { askClaude, claudeControl, hideStaff, keepLocal, needsThinking, type ClaudeTurn } from '@/lib/youssefClaude';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  AudioLines,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Fingerprint,
  Headphones,
  MessageSquareText,
  PackageSearch,
  Search,
  Send,
  ShoppingCart,
  Sparkles,
  Users,
  WalletCards,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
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
import { lookupStock, type Outcome } from '@/lib/youssefLookup';
import { cairoToday, action, clarification, clean, creative, describe, forget, mentionedBranch, planQuestion, lookupTopics, purchaseTopics, referenceCode, recall, subjects, uneven, type Clarification, type Question } from '@/lib/youssefConversation';
import { activeMemory, readMemory, saveMemory, type Memory } from '@/lib/youssefMemory';
import { advisorSupport, startAdvisor, type Advisor, type Support } from '@/lib/youssefLocalAdvisor';

import { policy,readSuggestion,reviewLocalText } from '@/lib/youssefProvider';
import ReplyTools from '@/components/youssef/ReplyTools';
import { useSavedChat } from '@/components/youssef/useSavedChat';
import { ItemForm, emptyItem } from '@/components/youssef/WorkItems';
import { fromSaved, listItems, listThreads, openThread, type ItemDraft, type ThreadSummary, type WorkItem } from '@/lib/youssefWorkspaceStore';
import { itemNames } from '@/lib/youssefItems';
import type { FullReview } from '@/lib/youssefFullReview';
const SavedChats=lazy(()=>import('@/components/youssef/SavedChats'));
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
  suggestion?:string;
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

/** المعاينة بتفتح تحت المحادثة، وعلى الموبايل كانت ممكن تفضل برّه الشاشة. */
const bringIntoView = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'start' });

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
  const [lines, setLines] = useState<ChatLine[]>([
    {
      id: 1,
      role: 'youssef',
      text: greeting() + ' يا دكتور. قول «راجعلي الشغل» وأنا أعدّي على كل الأقسام وأطلعلك المهم، أو اسألني عن أي حاجة في الفرعين. تقدر تكمّل السؤال من غير ما تكرر تفاصيله.',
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
  // آخر كلام مع Claude في المحادثة المفتوحة بس، عشان يفهم «طب والشامي؟».
  const claudeTurns = useRef<ClaudeTurn[]>([]);
  const claudeLast = useRef(false);
  const lastReport = useRef<{ key: string; text: string; at: number; code: string; details: Explanation } | null>(null);
  const locked = waiting || payrollSaving;
  const chat = useSavedChat(lines, memory);
  const [view, setView] = useState<'chat' | 'saved' | 'work'>('chat');
  const [itemDraft, setItemDraft] = useState<ItemDraft | null>(null);
  const [resume, setResume] = useState<ThreadSummary | null>(null);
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
    void listThreads('', false).then(rows => { if (active) setResume(rows[0] || null); }).catch(() => {});
    void listItems(false).then(rows => { if (active) countDue(rows); }).catch(() => {});
    return () => { active = false; };
  }, [pagePrompt, countDue]);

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

  useEffect(() => {
    const element = transcript.current;
    if (!element) return;
    const last = element.lastElementChild as HTMLElement | null;
    // تقرير الشغل طويل، فبيتفتح من أوله عشان أهم ملاحظة تبان الأول.
    if (last && lines[lines.length - 1]?.review) element.scrollTop += last.getBoundingClientRect().top - element.getBoundingClientRect().top - 8;
    else element.scrollTop = element.scrollHeight;
  }, [lines]);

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

  function reply(line: ChatLine, message: string) {
    const answer: ChatLine = { id: nextId.current++, role: 'youssef', text: message };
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
    if (locked || listening) return;
    const target=index==null?null:archives[index];
    attach(false);
    const saved=lines.length>1||memory.entries.length?[{lines,memory,detached,thread:chat.current()}]:[];
    const threads=[...saved,...archives.filter((_,i)=>i!==index)].slice(0,10);
    setArchives(threads);
    resetChat(false);
    if(target?.thread)chat.begin(target.thread);
    setDetached(!!target?.detached);
    remember({history:threads.filter(t=>!t.detached).map(t=>({entries:t.memory.entries,itemCode:t.memory.itemCode})),entries:target?.memory.entries||[],itemCode:target?.memory.itemCode,preference:memory.preference,options:memory.options});
    setLines(target?.lines||[{id:nextId.current++,role:'youssef',text:'محادثة جديدة. تحب نبدأ بإيه؟'}]);
  }
  async function openSaved(id:string) {
    if (request.current || payrollSubmitLock.current || listening) return;
    const saved=await openThread(id);
    const first=nextId.current;
    nextId.current+=saved.messages.length+1;
    const loaded=fromSaved(saved.messages,first) as ChatLine[];
    resetChat(false);
    chat.begin({id:saved.id,stored:true},saved.messages.map((m,i)=>({line:first+i,id:m.id})));
    // السياق القديم بيكمّل الموضوع والفترة بس. أي رقم جديد بيتقرا من البيانات الحالية.
    const at=Date.now();
    remember({...readMemory(memoryKey),entries:(saved.context.entries||[]).map(q=>({...q,at})),itemCode:saved.context.itemCode});
    setLines(loaded);
    setResume(null);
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
              const [{loadFullReview},{reviewText}]=await Promise.all([import('@/lib/youssefFullReviewLoad'),import('@/lib/youssefFullReview')]);
              const review=await loadFullReview(step.branch,{
                sales:canUse('view_sales_reports','/reports'),customers:canUse(subjects.customers[1],'/customers'),
                purchases:canUse('view_purchases','/purchase-review'),stock:canUse(subjects.dead[1],'/stock-liberation'),
              },controller.signal);
              if(controller.signal.aborted)return;
              answer.review=review;
              answer.text=reviewText(review);
              answer.source='قراءة '+new Date().toLocaleString('ar-EG',{timeZone:'Africa/Cairo'});
              lastReport.current=null;
            }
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
    return canAdvise && text.length<=500 && !keepLocal(text) && !staffLoading && !staffError && hideStaff(text,staff)!==null;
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
    const finish=(text:string,suggestion?:string)=>setLines(rows=>rows.map(item=>item.id===id?{...item,text,suggestion,busy:false}:item));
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
      const question=(hideStaff(line.text,staff)||'')+(about?' (كلامنا عن '+describe(about)+')':'');
      const result=statusOnly?await claudeControl(line.text,controller.signal):await askClaude(question,claudeTurns.current,controller.signal);
      if(!controller.signal.aborted){
        finish(result.text,result.suggestion);
        claudeLast.current=!statusOnly;
        if(!statusOnly&&!keepLocal(result.text))claudeTurns.current=[...claudeTurns.current,{role:'user' as const,text:question},{role:'assistant' as const,text:result.text.slice(0,1200)}].slice(-6);
      }
    } catch {
      // لو Claude مش متاح، الرد المجاني القديم يفضل موجود.
      if(!controller.signal.aborted)finish(statusOnly?'مش قادر أقرا عداد Claude دلوقتي. التقارير العادية شغالة.':'Claude مش متاح دلوقتي، فده اقتراح سريع من غيره:\n'+guidance(clean(line.text),about));
    } finally {
      window.clearTimeout(timer);
      if(request.current===controller){request.current=null;cancelJob.current=undefined;setStage('');setWaiting(false)}
    }
  }

  function sendMessage(value: string) {
    const text = value.trim();
    if (!text || request.current || payrollSubmitLock.current || listening) return;
    const ownerLine: ChatLine = { id: nextId.current++, role: 'owner', text };
    if(pagePrompt&&/^(?:راجع|لخص|فهمني) (?:هنا|الصفحه دي|الصفحه)$/.test(clean(text))&&text!==pagePrompt){sendMessage(pagePrompt);return}
    const s = clean(text);
    const followsClaude = claudeLast.current;
    claudeLast.current = false;
    setPayrollDraft(null);
    setPayrollNotice('');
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
    // الأرقام المباشرة من القواعد. السؤال اللي محتاج تفكير، أو متابعة لكلامه، بيروح لـ Claude.
    if(thinkable(text)&&(needsThinking(text)||(followsClaude&&/^(?:طب|طيب|يعني|ولو|لو|والشامي|وشكري|وايه|كمل|وضح)(?: |$)/.test(s)))){
      // «ليه؟» بعد تقرير: نقول لـ Claude بنتكلم عن إيه.
      const last=followsClaude||s.split(' ').length>4?undefined:(memory.temporary?activeMemory(memory):readMemory(memoryKey)).entries.find(canRead);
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
      reply(ownerLine, 'أهلًا يا دكتور. جرّب تسألني كده\n• راجعلي الشغل (كل الأقسام مرة واحدة)\n• مبيعات شكري الشهر ده، ثم «أعلى يوم؟»\n• مشتريات الشامي آخر ٧ أيام، ثم «أكبر الموردين؟»\n• نسبة المشتريات للمبيعات الشهر اللي فات\n• علينا كام للموردين؟\n• مراجعة فواتير الشراء امبارح\n• مرتجعات الشهر ده\nبعد التقرير تقدر تقول «فهمني أكتر» أو «أعمل إيه؟».');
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

  return (
    <main className="dawaa-page mx-auto w-full max-w-6xl space-y-5 pb-24" dir="rtl">
      <div className="mx-auto grid max-w-4xl min-w-0 gap-3">
        <Panel className="flex min-h-[540px] min-w-0 flex-col overflow-hidden">
          <div className="p-4">
            <SectionTitle
              title={pagePrompt?'اسأل عن الصفحة':'يوسف'}
              subtitle={latest ? 'آخر موضوع · ' + describe(latest) : 'بيانات الإدارة حسب صلاحيات حسابك'}
              icon={<Headphones size={20} />}
            />
          </div>
          <div role="tablist" aria-label="أقسام يوسف" className="flex gap-2 px-4 pb-3 text-sm">
            {([['chat','المحادثة'],['saved','المحادثات'],['work','المهام والقرارات']] as const).map(([k,label])=>
              <button key={k} type="button" role="tab" aria-selected={view===k} onClick={()=>setView(k)}
                className={'min-h-10 rounded-full border px-3 text-xs font-bold '+(view===k?'bg-[var(--dawaa-theme-primary-strong)] text-[var(--dawaa-theme-on-primary)]':'')}>
                {label}{k==='work'&&due>0?' ('+due.toLocaleString('ar-EG')+')':''}
              </button>)}
          </div>
          {view!=='chat'&&<Suspense fallback={<p className="p-4">لحظة…</p>}>
            {view==='saved'?<SavedChats open={openSaved} disabled={locked||listening} removed={id=>{if(chat.current().id===id)resetChat(false)}}/>
              :<WorkItems names={staffNames} openThread={openSaved} changed={countDue}/>}
          </Suspense>}
          <div className={view==='chat'?'flex min-h-0 flex-1 flex-col':'hidden'}>
          <div className="flex flex-wrap items-center gap-3 px-4 pb-3 text-sm">
            <button type="button" className="dawaa-title font-bold" disabled={locked||listening} onClick={()=>switchThread()}>＋ محادثة جديدة</button>
            {chat.state==='failed'&&<span role="alert" className="text-xs text-red-700">الرسايل دي لسه ماتحفظتش. <button type="button" className="underline" onClick={chat.retry}>جرّب تاني</button></span>}
            {chat.state==='saved'&&<span className="dawaa-caption text-xs">محفوظة</span>}
            {resume&&lines.length===1&&<button type="button" className="max-w-full truncate rounded-lg border px-3 py-2 text-xs" disabled={locked||listening} onClick={()=>void openSaved(resume.id).catch(()=>setView('saved'))}>كمّل: {resume.title}</button>}
            {due>0&&lines.length===1&&<button type="button" className="rounded-lg border px-3 py-2 text-xs font-bold" onClick={()=>setView('work')}>عندك {due.toLocaleString('ar-EG')} بند محتاجك</button>}
            {chat.state==='failed'&&archives.length>0&&<select aria-label="محادثات سابقة" className="max-w-full rounded-lg border bg-transparent p-2" disabled={locked||listening} value="" onChange={e=>switchThread(Number(e.target.value))}>
              <option value="" disabled>محادثات سابقة ({archives.length})</option>
              {archives.map((t,i)=><option key={i} value={i}>{i+1} · {t.memory.entries[0]?describe(t.memory.entries[0]):'محادثة'}</option>)}
            </select>}
          </div>
          <div ref={transcript} className="min-h-64 max-h-[52vh] flex-1 space-y-3 overflow-y-auto bg-[var(--dawaa-theme-soft)] p-4 sm:p-6" aria-live="polite">
            {lines.map((line) => (
              <div key={line.id} className={line.role === 'owner' ? 'flex justify-start' : 'flex justify-end'}>
                <div className={line.role === 'owner'
                  ? 'max-w-[88%] rounded-2xl rounded-bl-md bg-[var(--dawaa-theme-accent-soft)] px-4 py-3 text-sm font-bold text-[var(--dawaa-theme-primary-strong)]'
                  : 'max-w-[92%] rounded-2xl rounded-br-md border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] px-4 py-3 text-sm leading-7 text-[var(--dawaa-theme-text)]'}>
                  {line.review
                    ? <Suspense fallback={<p className="whitespace-pre-line break-words">{line.text}</p>}>
                        <FullReviewCard review={line.review} disabled={locked||listening} ask={sendMessage} task={f=>setItemDraft(emptyItem({title:f.todo,details:f.title+'\n'+f.detail,branch:f.branch}))}/>
                      </Suspense>
                    : <p className="whitespace-pre-line break-words">{line.text}</p>}
                  {line.role==='youssef'&&!line.busy&&line.id>1&&lines.length>1&&<ReplyTools line={line} studio={canUse('view_purchases','/inventory-stock')&&canUse('manage_operations','/stories')}/>}
                  {line.savedAt&&<small className="dawaa-muted mt-1 block">{line.role==='youssef'?'رد محفوظ من ':''}{new Date(line.savedAt).toLocaleString('ar-EG',{timeZone:'Africa/Cairo',dateStyle:'medium',timeStyle:'short'})}</small>}
                  {!line.busy&&lines.length>1&&line!==lines[0]&&<button className="ml-3 mt-2 text-xs underline" type="button" disabled={locked||listening} onClick={()=>draftItem(line)}>سجلها مهمة أو قرار</button>}
                  {line.role==='owner'&&<button className="mr-3 text-xs underline" type="button" disabled={locked||listening} onClick={()=>{setDraft(line.text);document.getElementById('youssef-command')?.focus()}}>تعديل الطلب</button>}
                  {line.suggestion&&<button type="button" disabled={locked||listening} className="mt-2 rounded-xl border p-2" onClick={()=>sendMessage(line.suggestion)}>{line.savedAt?'جهّز التصميم بالرصيد الحالي':'راجع التقرير'} · {line.suggestion}</button>}
                  {line.href ? (
                    <Link
                      className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--dawaa-theme-primary-strong)] px-4 py-2 text-xs font-black text-[var(--dawaa-theme-on-primary)]"
                      to={line.href}
                    >
                      {line.linkLabel || 'فتح القسم'}
                      <ArrowLeft size={14} />
                    </Link>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          {itemDraft&&<div className="p-3" ref={bringIntoView}><ItemForm key={itemDraft.id} start={itemDraft} names={staffNames} thread={chat.storedId} cancel={()=>setItemDraft(null)} saved={(d,sent)=>{
            setItemDraft(null);
            setLines(rows=>[...rows,{id:nextId.current++,role:'youssef',text:'اتسجل '+itemNames[d.kind]+' · '+d.title+(d.due_on?'\nالموعد '+d.due_on:'')+(sent?'\nاتبعتت لـ '+sent+'. هتشوف الرد في «المهام والقرارات».':'\nهتلاقيه في «المهام والقرارات».')}]);
            void listItems(false).then(countDue).catch(()=>{});
          }}/></div>}
          {attachment&&<Suspense fallback={<p>بفتح المرفقات…</p>}><Attachment close={()=>attach(false)} allowed={canUse('view_purchases','/inventory-stock')}/></Suspense>}
          {waiting&&<div className="flex justify-between gap-3 px-4 py-2 text-sm" role="status"><span>{stage}</span><button type="button" onClick={stopRequest} className="font-bold">إيقاف</button></div>}
          <form
            className="sticky bottom-0 border-t border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] p-3 sm:p-4"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage(draft);
            }}
          >
            <div className="mb-3 flex flex-wrap gap-2">
              <button type="button" className="rounded-full border px-3 text-xs" aria-expanded={attachment} disabled={locked} onClick={()=>attach(!attachment)}>＋ ملف</button>
              {pagePrompt&&<button type="button" className="rounded-full border px-3 text-xs" disabled={locked||listening} onClick={()=>sendMessage(pagePrompt)}>{pagePrompt}</button>}
              {(!latest ? ['راجعلي الشغل', 'مراجعتي اليومية', 'مبيعات الشهر ده', 'مين اتأخر النهارده؟', 'عروض على أهم ٥٠ صنف كوزمو']
                : latest.topic === 'sales' || latest.topic === 'buyers'
                  ? ['فهمني أكتر', uneven(latest) ? 'قارن نفس عدد الأيام' : latest.topic === 'sales' ? 'أعلى يوم؟' : 'قارن الفرعين', latest.comparison ? 'أعمل إيه؟' : 'قارن بالفترة السابقة']
                  : ['reviewBuys', 'vendors', 'vendor'].includes(latest.topic)
                    ? ['فهمني أكتر', latest.topic === 'reviewBuys' ? 'أكبر الموردين' : latest.topic === 'vendor' ? 'علينا له كام؟' : 'علينا كام للموردين؟', uneven(latest) ? 'قارن نفس عدد الأيام' : 'قارن بالفترة السابقة']
                    : latest.topic === 'trend' || latest.topic === 'buyDays'
                      ? ['فهمني أكتر', 'نسبة المشتريات للمبيعات', 'الفرعين مع بعض']
                      : ['فهمني أكتر', 'أعمل إيه؟', 'مساعدة']).map(example => (
                <button type="button" key={example} disabled={locked || listening}
                  className="dawaa-button dawaa-button--secondary min-h-9 rounded-full px-3 text-xs"
                  onClick={() => sendMessage(example)}>{example}</button>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <label className="sr-only" htmlFor="youssef-command">اكتب طلبك ليوسف</label>
              <textarea
                id="youssef-command"
                rows={1}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    sendMessage(draft);
                  }
                }}
                placeholder={waiting ? "بجهّز الرد…" : "اكتب سؤالك أو كمّل على آخر موضوع"}
                maxLength={1500}
                className="dawaa-input min-h-12 max-h-32 min-w-0 flex-1 resize-y rounded-2xl px-4 py-3 text-sm"
              />
              <button
                type="button"
                onClick={startVoice}
                disabled={listening || locked}
                aria-label={listening ? 'جارٍ الاستماع' : 'إملاء صوتي'}
                className="dawaa-button dawaa-button--secondary min-h-12 min-w-12 rounded-2xl px-3"
              >
                {listening ? <AudioLines size={19} /> : <Headphones size={19} />}
              </button>
              <button
                type="submit"
                disabled={!draft.trim() || locked || listening}
                aria-label="إرسال الرسالة"
                className="dawaa-button dawaa-button--primary min-h-12 min-w-12 rounded-2xl px-3"
              >
                <Send size={18} />
              </button>
            </div>
            {voiceMessage ? <p className="dawaa-caption mt-2 px-1 text-xs">{voiceMessage}</p> : null}
          </form>
          </div>
        </Panel>

        <details className="space-y-3">
          <summary className="dawaa-title cursor-pointer rounded-xl border p-3 text-sm font-bold">الذاكرة وإعدادات يوسف واختصارات الإدارة</summary>
          <Panel className="p-5 sm:p-6">
            <SectionTitle title="ذاكرة يوسف" icon={<CheckCircle2 size={20} />}
              subtitle={memory.temporary ? 'مؤقتة في الصفحة دي فقط' : 'على المتصفح ده لحسابك · آخر ٨ استعلامات لمدة ٧ أيام'} />
            <p className="dawaa-body mb-3 text-sm leading-6">
              المحادثات نفسها محفوظة على حسابك في «المحادثات»، وبتفتحها من أي جهاز. على المتصفح ده بحفظ كمان الموضوع والفرع والتواريخ عشان أكمّل معاك.
            </p>
            <p className="dawaa-caption text-xs">الافتراضي للأسئلة الجديدة · {memory.preference?.branch || 'الفرعين'}</p>
            <select aria-label="الفرع الافتراضي" className="my-2 w-full rounded-lg border bg-transparent p-2" disabled={locked} value={memory.preference?.branch||''} onChange={e=>remember({...memory,preference:{branch:mentionedBranch(clean(e.target.value))??null,at:Date.now()}})}>
              {['','فرع شكري','فرع الشامي'].map(b=><option key={b} value={b}>{b||'الفرعين'}</option>)}
            </select>
            {(['concise','hidePrice'] as const).map(k=><label key={k} className="flex items-center gap-2 py-2 text-sm"><input type="checkbox" disabled={locked} checked={!!memory.options?.[k]} onChange={e=>remember({...memory,options:{concise:false,hidePrice:false,...memory.options,[k]:e.target.checked}})}/>{k==='concise'?'اختصر التقارير':'التصميمات من غير أسعار'}</label>)}
            {memory.entries.length ? (
              <details className="mt-3 text-sm">
                <summary className="dawaa-title cursor-pointer">آخر المواضيع</summary>
                {memory.entries.filter(canRead).map((q, index) => (
                  <div key={q.at+'-'+index} className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="dawaa-caption break-words text-xs leading-5">{describe(q)}</p>
                    {!lookupTopics.includes(q.topic)&&q.topic!=='stock'&&<button type="button" disabled={locked||listening} className="rounded-lg border px-2 text-xs" onClick={()=>{
                      setPayrollDraft(null);setPayrollNotice('');void respond({id:nextId.current++,role:'owner',text:'تحديث · '+describe(q)},q,memory);
                    }}>تحديث التقرير</button>}
                  </div>
                ))}
              </details>
            ) : null}
            <button type="button" disabled={payrollSaving} onClick={() => resetChat(true)}
              className="dawaa-button dawaa-button--secondary mt-4 min-h-10 rounded-xl px-3 text-sm">مسح المحادثة والذاكرة</button>
          </Panel>
          {canAdvise && <Panel className="p-5 sm:p-6">
            <SectionTitle title="ذكاء يوسف ومصاريفه" icon={<Sparkles size={20} />}
              subtitle="GPT-6 Luna · الإدارة وتليجرام مع بعض" />
            <p className="dawaa-body text-sm leading-6">لتحليل إضافي اكتب «حلل مبيعات شكري امبارح». الأسئلة التحليلية بتستخدم كلمات منقّحة وملخصات رقمية. التقارير المباشرة واستعلام التكلفة بدون استهلاك.</p>
            <p className="dawaa-caption mt-2 text-xs">حد يومي ٢٠ طلب و٣ سنت، وحد شهري دولار واحد. المصاريف بتوقيت القاهرة.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {['مصاريف يوسف','وقف الذكاء','شغل الذكاء'].map(label=><button key={label} type="button"
                disabled={locked||listening||!!draft.trim()} className="dawaa-button dawaa-button--secondary min-h-10 rounded-xl px-3 text-sm"
                onClick={()=>{setView('chat');sendMessage(label)}}>{label}</button>)}
            </div>
            {!!draft.trim()&&<p className="dawaa-caption mt-2 text-xs">خلّص رسالتك أو امسح المسودة عشان تستخدم الأزرار.</p>}
          </Panel>}
          <Panel className="p-5 sm:p-6">
            <SectionTitle title="المحادثة المحلية" icon={<Sparkles size={20} />}
              subtitle={localState === 'on' ? 'مفعّلة للمحادثة دي' : 'اختيارية للأفكار والمسودات'} />
            <p className="dawaa-body text-sm leading-6">
              {support ? 'اسأل مثلًا «اقترح خطة للعروض». المساعد بيشتغل على جهازك، والاقتراح للمراجعة فقط.' :
                'تقدر تقول «فهمني أكتر» أو «لخّصلي» بعد أي تقرير. المسودات على الجهاز غير متاحة في المتصفح ده حاليًا.'}
            </p>
            {support ? (
              <>
                {support.download && localState !== 'on' ? <p className="dawaa-caption mt-2 text-xs">أول تشغيل ممكن يحمّل ملفات كبيرة من المتصفح. استخدم واي فاي.</p> : null}
                <button type="button" disabled={locked}
                  onClick={() => localState === 'on' || localState === 'starting' ? stopLocal() : void enableLocal()}
                  className="dawaa-button dawaa-button--secondary mt-3 min-h-10 rounded-xl px-3 text-sm">
                  {localState === 'on' ? 'إيقاف المحادثة المحلية' : localState === 'starting' ? 'جاري التجهيز · إلغاء' : 'تفعيل المحادثة المحلية'}
                </button>
                {localState === 'failed' ? <p role="alert" className="dawaa-caption mt-2 text-xs">تعذّر التجهيز. راجع دعم المتصفح ومساحة الجهاز وجرب تاني.</p> : null}
              </>
            ) : null}
          </Panel>
          <Panel className="p-5 sm:p-6">
            <details>
              <summary className="dawaa-title mb-3 cursor-pointer font-bold"><Search size={16} className="ml-2 inline" />اختصارات الإدارة</summary>
            <div className="grid gap-2">
              {visibleLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    to={item.href}
                    className="dawaa-card dawaa-card--interactive flex items-center gap-3 rounded-2xl p-3 transition hover:-translate-y-0.5"
                  >
                    <div className="dawaa-icon-tile p-2.5"><Icon size={17} /></div>
                    <div className="min-w-0 flex-1">
                      <p className="dawaa-title text-sm">{item.label}</p>
                      <p className="dawaa-caption mt-1 text-xs">{item.detail}</p>
                    </div>
                    <ArrowLeft className="dawaa-muted shrink-0" size={16} />
                  </Link>
                );
              })}
            </div>
            </details>
          </Panel>
        </details>
      </div>

      {payrollDraft ? (
        <Panel className="space-y-4 border border-[var(--dawaa-status-warning-border)] p-5 sm:p-6">
          <SectionTitle
            title={payrollDraft.kind === 'earning' ? 'معاينة مكافأة على الراتب' : 'معاينة خصم من الراتب'}
            subtitle="مافيش تسجيل قبل ضغط زر التأكيد. النظام هيرفض أي دورة مقفولة أو حساب بدون صلاحية."
            icon={<WalletCards size={20} />}
          />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="dawaa-card dawaa-card--soft p-4"><p className="dawaa-caption text-xs">الموظف</p><p className="dawaa-title mt-2">{payrollDraft.staffName}</p><p className="dawaa-caption mt-1 text-xs">{payrollDraft.branch || 'الفرع حسب ملف الموظف'}</p></div>
            <label className="dawaa-caption block text-xs font-bold">المبلغ بالجنيه
              <input type="number" min="0.01" max="100000" step="0.01" inputMode="decimal" value={payrollDraft.amount} onChange={(event) => setPayrollDraft((current) => current ? { ...current, amount: Number(event.target.value) } : current)} className="dawaa-input mt-2 w-full rounded-xl px-3 py-2 text-sm" />
            </label>
            <label className="dawaa-caption block text-xs font-bold">دورة الراتب
              <input type="month" min="2000-01" max={currentPayrollMonth} value={payrollDraft.monthCycle} onChange={(event) => setPayrollDraft((current) => current ? { ...current, monthCycle: event.target.value } : current)} className="dawaa-input mt-2 w-full rounded-xl px-3 py-2 text-sm" />
              <span className="mt-1 block">الدورة الحالية: {currentCycle.label}</span>
            </label>
            <label className="dawaa-caption block text-xs font-bold">{payrollDraft.kind === 'earning' ? 'سبب المكافأة' : 'سبب الخصم'}
              <textarea value={payrollDraft.reason} onChange={(event) => setPayrollDraft((current) => current ? { ...current, reason: event.target.value } : current)} rows={2} className="dawaa-input mt-2 w-full rounded-xl px-3 py-2 text-sm" placeholder="اكتب السبب" />
            </label>
          </div>
          <div className="dawaa-alert dawaa-alert--warning text-sm leading-6">{payrollDraft.kind === 'earning' ? 'المكافأة هتتضاف على راتب الدورة دي، والسبب هيظهر للموظف في كشف المرتب. الحافز التلقائي مش بيتغير.' : 'الخصم هيتشال من راتب الدورة دي، والسبب هيظهر للموظف في كشف المرتب.'} لو الدورة مقفولة، التسجيل هيترفض.</div>
          {payrollNotice ? <p role="alert" className="dawaa-alert dawaa-alert--danger text-sm leading-6">{payrollNotice}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void submitPayrollEntry()} disabled={locked || payrollDraft.reason.trim().length < 3} className="dawaa-button dawaa-button--primary min-h-11 rounded-xl px-5">
              {payrollSaving ? 'جاري التسجيل…' : payrollDraft.kind === 'earning' ? 'تأكيد المكافأة وتسجيلها' : 'تأكيد الخصم وتسجيله'}
            </button>
            <button type="button" onClick={() => { setPayrollDraft(null); setPayrollNotice(''); }} disabled={payrollSaving} className="dawaa-button dawaa-button--secondary min-h-11 rounded-xl px-5">إلغاء</button>
          </div>
        </Panel>
      ) : null}

    </main>
  );
}
