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
import { useAuth } from '@/hooks/useAuth';
import { useStaffDirectory } from '@/hooks/useStaffDirectory';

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
  const [lines, setLines] = useState<ChatLine[]>([
    {
      id: 1,
      role: 'youssef',
      text: greeting() + ' يا دكتور. اكتب طلبك أو اختار قسم من تحت. هحددلك المكان المناسب في تطبيق الإدارة.',
    },
  ]);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const voiceBaseDraft = useRef('');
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
      const route = chooseRoute(text);
      if (!route) {
        response = {
          id: nextId.current++,
          role: 'youssef',
          text: 'لسه ما ربطتش كل الأوامر الحرة. جرّب «مبيعات»، «بصمة»، «إجازة»، «مكافأة»، «مهام»، «مشتريات» أو «دليفري».',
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
