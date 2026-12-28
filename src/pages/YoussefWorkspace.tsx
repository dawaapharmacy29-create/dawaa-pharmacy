import { useEffect, useMemo, useRef, useState } from 'react';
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
import { formatCycleDate, getCurrentCycle } from '@/lib/pharmacy-cycle';
import { useAuth } from '@/hooks/useAuth';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';
import { answerYoussefReadRequest, resolveYoussefReadIntent } from '@/lib/youssefReadTools';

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

type ChatLine = {
  id: number;
  role: 'owner' | 'youssef';
  text: string;
  href?: string;
  linkLabel?: string;
};

type PayrollDeductionDraft = {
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
  { label: 'مبيعات وتقارير', detail: 'افتح تقارير الفروع والمبيعات', href: '/consolidated-reports', permission: 'view_sales_reports', icon: BarChart3 },
  { label: 'الحضور والبصمات', detail: 'مركز الحضور ومراجعة السجلات', href: '/attendance-report', permission: 'view_attendance_leaves', icon: Fingerprint },
  { label: 'المهام', detail: 'مهام الفريق ومتابعتها', href: '/employee-operating-system', permission: 'employee_operating_system_view', icon: ClipboardList },
  { label: 'الموظفون', detail: 'دليل الموظفين وملفاتهم', href: '/team', permission: 'view_team', icon: Users },
  { label: 'الإجازات', detail: 'طلبات الإجازة ورصيدها', href: '/time-off', permission: 'view_attendance_leaves', icon: CalendarDays },
  { label: 'الخصومات والمكافآت', detail: 'سجل النقاط والجزاءات والمكافآت', href: '/penalty-incentive', permission: 'view_penalty_management', icon: WalletCards },
  { label: 'المشتريات', detail: 'مراجعة دورات وفواتير المشتريات', href: '/purchase-cycle-report', permission: 'view_purchases', icon: ShoppingCart },
  { label: 'الرواكد والإكسبير', detail: 'تحرير المخزون ومراجعة الأصناف', href: '/stock-liberation', icon: PackageSearch },
  { label: 'الاستوريز والعروض', detail: 'خطة محتوى الاستوريز والعروض', href: '/campaign-stories', icon: PackageSearch },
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

function parsePayrollAmount(text: string) {
  const ascii = text
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/٬/g, '')
    .replace(/٫/g, '.')
    .replace(/,/g, '');
  const afterDeduction = ascii.split(/خصم/i).slice(1).join('خصم');
  const match = afterDeduction.match(/(?:مبلغ|قيمه|قيمة)?\s*([0-9]{1,7}(?:\.[0-9]{1,2})?)/i);
  if (!match) return null;
  const amount = Number(match[1]);
  return Number.isFinite(amount) && amount > 0 && amount <= 100000 ? amount : null;
}

function parsePayrollReason(text: string) {
  const match = text.match(/(?:بسبب|عشان|علشان)\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

function payrollWriteErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (/finalized_payroll_cycle_is_immutable/.test(message)) return 'دورة الراتب مقفولة أو معتمدة، فالنظام رفض تعديلها.';
  if (/not_authorized|permission|42501/i.test(message)) return 'حسابك غير مصرح له بتسجيل خصم لهذا الموظف أو الدورة.';
  if (/invalid_payroll_manual_entry|reason_required/i.test(message)) return 'راجع المبلغ والسبب ودورة الراتب.';
  return 'ماقدرتش أتأكد من تسجيل الخصم. راجع سجل التسويات قبل ما تعيد المحاولة.';
}

function chooseRoute(text: string) {
  const value = normalizeArabic(text);
  if (/بصمه|حضور|انصراف/.test(value)) {
    return { href: '/attendance-report?tab=daily', label: 'مركز الحضور', note: 'افتح سجل الحضور واختر الإجراء المناسب.' };
  }
  if (/اجازه|اجازات|غياب/.test(value)) {
    return { href: '/time-off', label: 'الإجازات', note: 'افتح طلبات الإجازة ورصيد الموظف.' };
  }
  if (/خصم|مكافاه|حافز|جزاء/.test(value)) {
    return { href: '/penalty-incentive', label: 'الخصومات والمكافآت', note: 'افتح سجل الجزاءات والمكافآت.' };
  }
  if (/مهمه|مهام|تابع|متابعه/.test(value)) {
    return { href: '/employee-operating-system', label: 'مهام الفريق', note: 'افتح مهام الفريق ومتابعتها.' };
  }
  if (/مبيعات|مبيعات|تقرير|تحليل|ارقام|مقارنه/.test(value)) {
    return { href: '/consolidated-reports', label: 'التقارير المجمعة', note: 'افتح تقارير الإدارة المتاحة لحسابك.' };
  }
  if (/راكد|اكسبير|صلاحية|انتهاء/.test(value)) {
    return { href: '/stock-liberation', label: 'الرواكد والإكسبير', note: 'افتح تحرير المخزون لمراجعة الأصناف.' };
  }
  if (/مشتريات|مورد|مخزون/.test(value)) {
    return { href: '/purchase-cycle-report', label: 'المشتريات', note: 'افتح تقرير دورة المشتريات.' };
  }
  if (/استوري|عروض|تسويق|فيس|سوشيال|صفحه/.test(value)) {
    return { href: '/campaign-stories', label: 'الاستوريز والعروض', note: 'افتح خطة الاستوريز والعروض.' };
  }
  if (/دليفري|توصيل/.test(value)) {
    return { href: '/delivery', label: 'إدارة التوصيل', note: 'افتح متابعة التوصيل.' };
  }
  return null;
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

export default function YoussefWorkspace() {
  const { user, checkPermission } = useAuth();
  const { data: staff = [], isLoading: staffLoading, isError: staffError } = useStaffDirectory();
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState('');
  const [payrollDraft, setPayrollDraft] = useState<PayrollDeductionDraft | null>(null);
  const [payrollSaving, setPayrollSaving] = useState(false);
  const [payrollNotice, setPayrollNotice] = useState('');
  const [lines, setLines] = useState<ChatLine[]>([
    {
      id: 1,
      role: 'youssef',
      text: greeting() + ' يا دكتور. اسألني عن المبيعات والعملاء والدكاترة والمشتريات والمخزون والحضور والاستوريز، أو اختار قسم من تحت.',
    },
  ]);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const voiceBaseDraft = useRef('');
  const payrollSubmitLock = useRef(false);
  const currentCycle = useMemo(() => getCurrentCycle(), []);
  const currentPayrollMonth = formatCycleDate(currentCycle.end).slice(0, 7);
  const nextId = useRef(2);

  useEffect(() => () => recognitionRef.current?.stop(), []);

  const visibleLinks = useMemo(
    () => QUICK_LINKS.filter((item) => !item.permission || checkPermission(item.permission)),
    [checkPermission]
  );

  function sendMessage(value: string) {
    const text = value.trim();
    if (!text) return;
    const ownerLine: ChatLine = { id: nextId.current++, role: 'owner', text };
    const normalized = normalizeArabic(text);
    const matched = staff.filter((person) => {
      const name = normalizeArabic(person.name || '');
      return name.length > 1 && normalized.includes(name);
    });

    let response: ChatLine;
    if (/خصم/.test(normalized)) {
      const amount = parsePayrollAmount(text);
      const reason = parsePayrollReason(text);
      if (!checkPermission('manage_payroll')) {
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
        const nextPayrollDraft: PayrollDeductionDraft = {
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
          text: 'جهزت معاينة خصم من الراتب. راجع الموظف والمبلغ والدورة والسبب، وبعدها اضغط تأكيد التسجيل. ما اتسجلش أي خصم لسه.',
        };
      } else {
        response = {
          id: nextId.current++,
          role: 'youssef',
          text: 'اكتب الأمر باسم موظف واضح ومبلغ، مثال: خصم ١٥٠ جنيه من أحمد محمد بسبب تأخير. هتظهر معاينة قبل التسجيل.',
          href: '/staff-payroll',
          linkLabel: 'فتح إدارة الرواتب',
        };
      }
      setLines((current) => [...current, ownerLine, response]);
      setDraft('');
      setVoiceMessage('');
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
      const readIntent = resolveYoussefReadIntent(text);
      if (readIntent) {
        const answerId = nextId.current++;
        const allowed = checkPermission(readIntent.permission);
        setLines((current) => [...current, ownerLine, {
          id: answerId,
          role: 'youssef',
          text: allowed ? 'براجع بيانات التطبيق المسموح بيها…' : 'حسابك الحالي مش ظاهر له إذن القسم ده.',
        }]);
        setDraft('');
        setVoiceMessage('');
        if (allowed) {
          void answerYoussefReadRequest(readIntent, text).then((answer) => {
            setLines((current) => current.map((line) => line.id === answerId ? { ...line, text: answer } : line));
          }).catch(() => {
            setLines((current) => current.map((line) => line.id === answerId
              ? { ...line, text: 'تعذّر قراءة المصدر دلوقتي. ما اعتبرتش البيانات صفر؛ جرّب تاني أو افتح الصفحة الرسمية.' }
              : line));
          });
        }
        return;
      }
      const route = chooseRoute(text);
      if (!route) {
        response = {
          id: nextId.current++,
          role: 'youssef',
          text: 'السؤال ده لسه مش من الأدوات الموصولة. أقدر أراجع المبيعات والعملاء والدكاترة والمشتريات والمخزون والحضور والاستوريز، وأفتحلك صفحات الإجازات والمكافآت والمهام والدليفري.',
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

  async function submitPayrollDeduction() {
    const current = payrollDraft;
    if (!current || payrollSubmitLock.current) return;
    if (!checkPermission('manage_payroll')) {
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
    try {
      await createPayrollManualEntry({
        staffId: current.staffId,
        monthCycle: current.monthCycle,
        kind: 'deduction',
        category: 'individual',
        amount: current.amount,
        reason: current.reason.trim(),
        referenceNote: current.referenceNote,
      });
      setLines((existing) => [...existing, {
        id: nextId.current++,
        role: 'youssef',
        text: 'تم تسجيل خصم ' + current.amount.toLocaleString('ar-EG') + ' ج.م للموظف ' + current.staffName + ' في دورة ' + current.monthCycle + '. سجل الرواتب هو المرجع النهائي.',
      }]);
      setPayrollDraft(null);
    } catch (error) {
      let saved = false;
      try {
        const entries = await listPayrollManualEntries(current.staffId, current.monthCycle);
        saved = entries.some((entry) => entry.reference_note === current.referenceNote && entry.entry_kind === 'deduction');
      } catch {
        saved = false;
      }
      if (saved) {
        setLines((existing) => [...existing, {
          id: nextId.current++,
          role: 'youssef',
          text: 'اتأكد تسجيل خصم ' + current.amount.toLocaleString('ar-EG') + ' ج.م للموظف ' + current.staffName + ' في دورة ' + current.monthCycle + '. سجل الرواتب هو المرجع النهائي.',
        }]);
        setPayrollDraft(null);
      } else {
        setPayrollNotice(payrollWriteErrorMessage(error));
      }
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
      recognition.lang = 'ar-EG';
      recognition.interimResults = true;
      voiceBaseDraft.current = draft;
      recognition.continuous = false;
      recognition.onresult = (event) => {
        const transcript = Array.from({ length: event.results.length }, (_, index) => event.results[index])
          .map((result) => result[0]?.transcript || '')
          .join(' ')
          .trim();
        if (transcript) setDraft(voiceBaseDraft.current ? voiceBaseDraft.current + ' ' + transcript : transcript);
      };
      recognition.onerror = () => {
        setVoiceMessage('ماقدرتش أسمع التسجيل. اسمح للمتصفح باستخدام المايك وجرب تاني.');
        setListening(false);
      };
      recognition.onend = () => setListening(false);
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
      <Panel className="overflow-hidden p-5 sm:p-7">
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[var(--dawaa-theme-accent-border)] bg-[var(--dawaa-theme-accent-soft)] px-3 py-1.5 text-xs font-black text-[var(--dawaa-theme-primary-strong)]">
              <Sparkles size={15} />
              مساعد الإدارة
            </div>
            <h1 className="dawaa-title text-2xl sm:text-3xl">يوسف</h1>
            <p className="dawaa-muted mt-2 max-w-2xl text-sm leading-7">
              نقطة واحدة لفتح تقارير ومهام وإجراءات تطبيق الإدارة. تقدر تثبت الصفحة كتطبيق على اللابتوب أو تضيفها للشاشة الرئيسية على الموبايل.
            </p>
          </div>
          <div className="dawaa-card dawaa-card--soft flex items-center gap-3 p-4">
            <div className="dawaa-icon-tile p-3"><MessageSquareText size={22} /></div>
            <div>
              <p className="dawaa-caption text-xs font-bold">الحساب الحالي</p>
              <p className="dawaa-title mt-1 text-sm">{user?.name || 'حساب الإدارة'}</p>
              <p className="dawaa-caption mt-1 text-xs">{user?.branch || 'كل الفروع حسب الصلاحية'}</p>
            </div>
          </div>
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
        <Panel className="flex min-h-[560px] flex-col overflow-hidden">
          <div className="border-b border-[var(--dawaa-theme-border)] p-5 sm:p-6">
            <SectionTitle
              title="اسأل يوسف"
              subtitle="النسخة الأولى تلاقي لك القسم المناسب وتفتح سير العمل الرسمي."
              icon={<Headphones size={20} />}
            />
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto bg-[var(--dawaa-theme-soft)] p-4 sm:p-6" aria-live="polite">
            {lines.map((line) => (
              <div key={line.id} className={line.role === 'owner' ? 'flex justify-start' : 'flex justify-end'}>
                <div className={line.role === 'owner'
                  ? 'max-w-[88%] rounded-2xl rounded-bl-md bg-[var(--dawaa-theme-accent-soft)] px-4 py-3 text-sm font-bold text-[var(--dawaa-theme-primary-strong)]'
                  : 'max-w-[92%] rounded-2xl rounded-br-md border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] px-4 py-3 text-sm leading-7 text-[var(--dawaa-theme-text)]'}>
                  <p>{line.text}</p>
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
          <form
            className="sticky bottom-0 border-t border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface)] p-3 sm:p-4"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage(draft);
            }}
          >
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
                placeholder="مثال: راجع الحضور أو افتح ملف أحمد"
                className="dawaa-input min-h-12 max-h-32 flex-1 resize-y rounded-2xl px-4 py-3 text-sm"
              />
              <button
                type="button"
                onClick={startVoice}
                disabled={listening}
                aria-label={listening ? 'جارٍ الاستماع' : 'إملاء صوتي'}
                className="dawaa-button dawaa-button--secondary min-h-12 min-w-12 rounded-2xl px-3"
              >
                {listening ? <AudioLines size={19} /> : <Headphones size={19} />}
              </button>
              <button
                type="submit"
                disabled={!draft.trim()}
                className="dawaa-button dawaa-button--primary min-h-12 min-w-12 rounded-2xl px-3"
              >
                <Send size={18} />
              </button>
            </div>
            {voiceMessage ? <p className="dawaa-caption mt-2 px-1 text-xs">{voiceMessage}</p> : null}
          </form>
        </Panel>

        <div className="space-y-5">
          <Panel className="p-5 sm:p-6">
            <SectionTitle title="ابدأ من هنا" subtitle="اختصارات للأقسام المتاحة لحسابك" icon={<Search size={20} />} />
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
          </Panel>

          <Panel className="p-5 sm:p-6">
            <SectionTitle title="حدود النسخة الحالية" subtitle="كل إجراء يظل داخل صلاحيات الإدارة" icon={<CheckCircle2 size={20} />} />
            <ul className="dawaa-body space-y-2 text-sm leading-6">
              <li>• الصوت يتحول لنص داخل المتصفح لو الإملاء مدعوم.</li>
              <li>• يوسف يفتح صفحة الإجراء الرسمية، والبيانات لا تتغير من الرسالة نفسها.</li>
              <li>• ربط التنفيذ المباشر يحتاج معاينة وتأكيد وسجل تدقيق لكل أمر.</li>
              <li>• لا يوجد اتصال بنموذج مدفوع في النسخة دي.</li>
            </ul>
          </Panel>
        </div>
      </div>

      {payrollDraft ? (
        <Panel className="space-y-4 border border-[var(--dawaa-status-warning-border)] p-5 sm:p-6">
          <SectionTitle
            title="معاينة خصم من الراتب"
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
            <label className="dawaa-caption block text-xs font-bold">سبب الخصم
              <textarea value={payrollDraft.reason} onChange={(event) => setPayrollDraft((current) => current ? { ...current, reason: event.target.value } : current)} rows={2} className="dawaa-input mt-2 w-full rounded-xl px-3 py-2 text-sm" placeholder="اكتب السبب" />
            </label>
          </div>
          <div className="dawaa-alert dawaa-alert--warning text-sm leading-6">الخصم هيتسجل كحركة فردية في Ledger الرواتب للدورة المحددة. لو الدورة مقفولة، قاعدة الرواتب هترفض التسجيل.</div>
          {payrollNotice ? <p role="alert" className="dawaa-alert dawaa-alert--danger text-sm leading-6">{payrollNotice}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void submitPayrollDeduction()} disabled={payrollSaving || payrollDraft.reason.trim().length < 3} className="dawaa-button dawaa-button--primary min-h-11 rounded-xl px-5">
              {payrollSaving ? 'جاري التسجيل…' : 'تأكيد الخصم وتسجيله'}
            </button>
            <button type="button" onClick={() => { setPayrollDraft(null); setPayrollNotice(''); }} disabled={payrollSaving} className="dawaa-button dawaa-button--secondary min-h-11 rounded-xl px-5">إلغاء</button>
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {visibleLinks.slice(0, 4).map((item) => (
          <Link key={'bottom-' + item.href} to={item.href} className="dawaa-card dawaa-card--interactive flex min-h-28 items-center gap-3 p-4">
            <div className="dawaa-icon-tile p-3"><item.icon size={20} /></div>
            <div><p className="dawaa-title text-sm">{item.label}</p><p className="dawaa-caption mt-1 text-xs">فتح القسم الرسمي</p></div>
          </Link>
        ))}
      </div>
    </main>
  );
}
