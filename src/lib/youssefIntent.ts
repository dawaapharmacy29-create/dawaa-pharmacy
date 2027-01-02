import { parsePromotion, type CashOffer } from './youssefAmounts';
import {
  action,
  branches,
  cairoToday,
  clean,
  creative,
  mentionedBranch,
  planQuestion,
  planConversationReviews,
  when,
  validPeriod,
  type Period,
  referenceCode,
  type Branch,
  type Question,
} from './youssefConversation';
import { getPharmacyCycleRange } from './pharmacy-cycle';
import { offerWords, parsePick, type ItemPick } from './youssefOfferItems';
import { asksForItems, parseItem, type ItemRequest } from './youssefItems';
import type { AttendanceAsk } from './youssefAttendance';

export const sections = {
  target: ['التارجت', 'view_sales_reports', '/reports'],
  orders: ['الطلبيات والتحويل', 'view_purchases', '/inventory-stock'],
  over: ['المخزون الزائد', 'view_purchases', '/inventory-stock'],
  idle: ['الرواكد', 'view_purchases', '/inventory-stock'],
  payroll: ['بيان الراتب', 'manage_payroll', '/staff-payroll'],
  overtime: ['الأوفر تايم المعتمد', 'manage_payroll', '/staff-payroll'],
  tasks: ['القرارات والاعتمادات', 'view_executive_dashboard', '/'],
  requests: ['طلبات العملاء', 'view_customer_requests', '/customer-requests'],
  small: ['فواتير المشتريات الصغيرة', 'view_procurement_workspace', '/procurement'],
  held: ['الفواتير المعلقة','customer_service_daily_tasks_manage','/held-invoices'],
  followup: ['خدمة العملاء', 'customer_service_daily_tasks_manage', '/customer-service-tasks'],
  audits: ['الجرد', 'view_inventory', '/inventory-counts'],
  medicines: ['أصناف اللستة', 'view_incentive_medicines', '/incentive-medicines'],
  ratings: ['التقييم الشهري', 'view_team', '/staff-monthly-evaluation'],
} as const;
export type Section = keyof typeof sections;
export type Choice = {
  branch: Branch;
  term: string;
  discount?: number;
  cash?: CashOffer;
  durationDays?: number;
  purchasePeriod?: Period;
  valueLimit?: number;
  minimum: number;
  hidePrice: boolean;
  post: boolean;
  days?: number;
  limit: number;
  cosmetics: boolean;
  pick?: ItemPick;
};
export type Step = { input: string } & (
  | { kind: 'report'; q: Question; aligned?: boolean }
  | { kind: 'clarify' | 'chat' | 'arrival'; message: string }
  | { kind: 'section'; key: Section; choice: Choice }
  | { kind: 'stockItem' | 'design' | 'pick'; choice: Choice }
  | { kind: 'item'; item: ItemRequest }
  | { kind: 'payroll'; reward?: boolean }
  | { kind: 'attendance'; ask: Exclude<AttendanceAsk, { kind: 'say' }> }
  | { kind: 'fullReview'; branch: Branch }
  | { kind: 'advice' | 'fallback' | 'items' }
);

const nextDate = (s: string, days: number) =>
  new Date(Date.parse(s) + days * 86400000).toISOString().slice(0, 10);
export function completedCycles(today: string) {
  const start = getPharmacyCycleRange(today).start;
  const past = getPharmacyCycleRange(nextDate(start, -1));
  const length =
    Math.min(Date.parse(today) - Date.parse(start), Date.parse(start) - Date.parse(past.start)) /
    86400000;
  return length < 1
    ? null
    : {
        period: { startDate: start, endDate: nextDate(start, length - 1) },
        comparison: { startDate: past.start, endDate: nextDate(past.start, length - 1) },
      };
}
const stockWords = /رصيد|مخزون|متوفر|عند(?:نا|ها)|باقي منه|موجود|كام علب|فاضل من/;
const artWords = /ستوري|ستوريات|ستوريز|تصميم|بوست|منشور|اعلان|صمم/;
const prepare = /اعمل|عمللي|جهز|حضر|صمم|عايز|عاوز|تصميم|خصم|عرض/;
const rewardAction =
  /^(?:(?:عايز|عاوز) )?(?:(?:ا|ن)?كاف[ئي] |(?:اصرف|سجل|اضف|ضيف|ادي|اعمل|جهز) (?:.* )?مكافا[هة](?: |$)|مكافا[هة] (?:.* )?\d)/;
const fullReview =
  /^(?:(?:اعمل|اعملي|اعمللي|هات|هاتلي|عايز|عاوز) )?(?:(?:ال)?تقرير (?:ال)?(?:شامل|كامل)|(?:ال)?مراجعه (?:ال)?(?:شامله|كامله)|راجع(?:لي)? (?:كل )?(?:الشغل|حاجه|الاقسام|الصيدليه|التقارير)(?: كله| كلها)?|(?:ايه )?(?:وضع|اخبار|حال) (?:الشغل|الصيدليه)(?: ايه)?)(?: (?:النهارده|كله|كلها))?(?: (?:في |ف |بتاع )?(?:فرع )?(?:شكري|الشامي|شامي|الفرعين))?$/;
const moneyAction = /(?:^| )(?:اخصم|خصم|نخصم|خصملي)(?: |$)/;
const sectionPatterns: [Section, RegExp][] = [
  ['overtime', /اوفر ?تايم|ساعات اضافي|وقت اضافي|ساعات .*الاضافي|الساعات الاضافيه/],
  ['payroll', /راتب|مرتب(?: |$)|رواتب|حوافز الموظف/],
  ['target', /تارجت|المستهدف|تحقيق الهدف/],
  ['ratings', /نجم الشهر|تقييم الموظفين|التقييم الشهري/],
  ['requests', /طلبات العملاء|الاصناف الناقصه|نواقص العملاء/],
  ['followup', /متابعات العملاء|خدمه العملاء/],
  ['orders', /^(?:ايه )?(?:ال)?نواقص(?: (?:فرع )?(?:الشامي|شكري|الفرعين))?$|طلبيه|طلبيات|تحويل(?:ات)? بين|معرضه للنقص|هتخلص/],
  ['over', /اوفر ?ستوك|مخزون زائد|زياده المخزون/],
  ['audits', /جرد|عجز المخزون/],
  ['medicines', /اللسته|حوافز الاصناف/],
  ['held', /(?:فواتير|فاتوره) (?:البيع )?(?:ال)?معلق/],
  ['tasks', /الاعتمادات|القرارات|المهام/],
  ['idle', /ما ?اتباعتش|مباعتش|لم تبع|مفيش بيع|(?:راكد|رواكد).*?(?:يوم|شهر)/],
];
function tidy(s: string) {
  return clean(s)
    .replace(/مبعيات|مبعات|مبيعت|مبيعاتت|مبايعات/g, 'مبيعات')
    .replace(/امباراح|امبارج|مبراح|امبرح|امبارااح/g, 'امبارح')
    .replace(/النهرده|النهردا/g, 'النهارده')
    .replace(/بكره|بكرا/g, 'بكره')
    .replace(/شكر[يى]+(?= |$)/g, 'شكري')
    .replace(/مخزن (?:د[.]? |دكتور )?وائل/g, 'فرع شكري')
    .replace(/مخزن (?:د[.]? |دكتور )?معاذ/g, 'فرع الشامي')
    .replace(/^(?:يا يوسف |يوسف |لو سمحت |ممكن |طيب |طب )+/, '')
    .trim();
}
export function itemTerm(text: string) {
  const subject = text
    .replace(/(?:ب?خصم|بنسبه|بسعر|سعر العرض|السعر النهائي|لمده|ماتكتبش|ما تكتبش).*$/, '')
    .replace(/(?:في |ف )?الفرع التاني/g, ' ')
    .replace(/(?:^| )(?:عليه|عليها|لنفس|نفس|للصنف|الصنف) (?:ده|دا|دي)(?= |$)/g, ' ')
    .replace(/(?:^| )(?:عليه|عليها|لنفس|نفس|للصنف)(?= |$)/g, ' ');
  const code = referenceCode(text) || subject.match(/(?:^| )(\d{4,12})(?= |$)/)?.[1];
  if (code) return code;
  const term = subject
    .replace(/(?:لو |بشرط |من غير |بدون |قبل وبعد |بكام |بسعر ).*$/, '')
    .replace(/(?:في |ف |من )?(?:كل فرع ومخزن|كل فرع|الفرعين|(?:فرع )?(?:الشامي|شامي|شكري))/g, ' ')
    .replace(
      /(?:^| )(?:ال)?(?:اعمللي|اعمل|صمملي|صمم|جهزلي|جهز|حضرلي|حضر|هاتلي|هات|قولي|عايز|عاوز|ستوري|استوري|تصميمات|تصميم|بوست|منشور|اعلان|منتج|صنف|عروض|عرض|رصيد|مخزون|صوره|موجود|موجوده|متوفر|متوفره|باقي|صيدليه|عندنا|عندها|منه|منها|عبوه|علب|علبه|كام|ده|دا|كود|على|علي|في|من|لو|فيه|علبتين|فيسبوك|انستجرام|لفيسبوك|للفيس|لصنف|للصنف|لمنتج|للمنتج|رقم|ستورى|و|وفي|ف|ايه)(?= |$)/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^ل(?=كاب|فاكي|ستار|سير|كريم|شامبو)/, '');
  return /^(?:كاب[كي]?سي|كابيكسي|كابكسي|كابيكسى)$/.test(term) ? 'capixy' : term;
}
function choose(input: string, history: Question[], preferred: Branch, lastCode?: string): Step {
  const cleaned = tidy(input);
  // Normalize only design instructions. Do not change payroll parsing, literal codes
  // or a leading «ليه» in a question about a report.
  const s = artWords.test(cleaned)
    ? cleaned
        .replace(/^(اعمل|جهز|صمم|حضر)(?: لي|لي|ي)(?= |$)/, '$1')
        .replace(/^(اعمل|جهز|صمم|حضر|عاوز|عايز)(?:ل?ه|ل?ها)(?= )/, '$1 عليه')
        .replace(/ (?:ليه|ليها)(?= |$)/g, ' عليه')
    : cleaned;
  const last = history[0];
  const clarify = (message: string): Step => ({ kind: 'clarify', input, message });
  // أسئلة كانت بترجع تقرير تاني. الأفضل نقول مش متاح بدل رقم مش هو المطلوب.
  if (/كاش ?باك/.test(s) && !artWords.test(s))
    return clarify('الكاش باك لسه مش متوصل بيوسف. ده مختلف عن مبيعات أو مشتريات الكاش، فمش هديك رقم مكانه.');
  if (
    /(?:اكتر|اعلي|اقل|احسن|افضل|توب)(?: \d+)? (?:ال)?(?:صنف|اصناف|منتج|منتجات|ادويه|دواء)/.test(s) &&
    /بيع|بيتباع|اتباع|مبيعات|باع/.test(s)
  )
    return clarify('ترتيب الأصناف بالبيع لسه مش متوصل بيوسف هنا. أقدر أطلع إجمالي المبيعات أو الأصناف الراكدة.');
  if (rewardAction.test(s)) {
    if (/هل |كام |ليه |ينفع |ازاي|بلاش|الغ[يا]|امسح|نقط|نقاط/.test(s))
      return clarify('عشان أجهز مكافأة، اكتب الاسم الكامل والمبلغ بالجنيه والسبب، زي «كافئ هاجر ٢٠٠ جنيه عشان المتابعات». ماسجلتش حاجة.');
    return { input, kind: 'payroll', reward: true };
  }
  if (/مين .*(?:ماجاش|ما جاش|مجاش|غايب|غاب)/.test(s))
    return choose('الغياب ' + s.replace(/مين|ماجاش|ما جاش|مجاش|غايب|غاب/g, ' '), history, preferred, lastCode);
  if (/(?:اهم|اول) حاجه (?:اعملها|محتاجه|مطلوبه)/.test(s))
    return { input, kind: 'report', q: { topic: 'review', branch: null, period: null, comparison: null } };
  if (/(?:اصناف|ادويه|حاجات).*(?:هتنتهي|هينتهي|قربت تنتهي|تنتهي قريب)/.test(s))
    return choose('الاكسبير ' + (mentionedBranch(s) || ''), history, preferred, lastCode);
  const picked = mentionedBranch(s);
  if (fullReview.test(s)) return { input, kind: 'fullReview', branch: picked ?? null };
  if (/الفرع التاني/.test(s) && !last?.branch && picked === undefined)
    return clarify('تقصد شكري ولا الشامي؟');
  if (/مخزن/.test(clean(input)) && /لوحده|فقط|بس(?: |$)|منفصل|من غير الفرع/.test(s) && stockWords.test(s))
    return clarify('بحث الرصيد بيجمع الفرع ومخزن الدكتور. افتح تفاصيل المخازن للرصيد المنفصل أو اطلب إجمالي الفرع بالكود.');
  if (/ليسته|لسته/.test(s) && /باع|بيع|مبيعات|كام|بكام/.test(s))
    return clarify('المتاح هنا قواعد حوافز اللستة. راجع تفاصيل المسابقة لمبيعات أصناف كل دكتور في الدورة المطلوبة.');

  const follows =
    last?.topic === 'stock' &&
    /منه|منها|الصنف د[ها]|للصنف د[ها]|عليه|لنفس|الفرع التاني|لو فيه|^(?:و?في |و)?(?:شكري|الشامي|الفرعين)$/.test(s);
  const branch =
    picked !== undefined
      ? picked
      : /الفرع التاني/.test(s) && last?.branch
        ? branches.find(b => b !== last.branch)!
        : follows && last?.branch
          ? last.branch
          : preferred;
  if (
    /^(?:اهلا|ازيك|عامل ايه|سلام|صباح الخير|مساء الخير|السلام عليكم|شكرا|متشكر|تسلم)(?: يا يوسف)?$/.test(
      s
    )
  )
    return {
      input,
      kind: 'chat',
      message: /شكرا|تسلم|متشكر/.test(s)
        ? 'تحت أمرك يا دكتور 💚'
        : 'أهلًا يا دكتور. تحب نشوف ملخص اليوم ولا عندك سؤال معين؟',
    };
  if (/صباح الخير يا دكتور|تقرير صباح الخير|ملخص الصبح|تقرير الصبح|محتاجه تدخلي/.test(s))
    return {
      input,
      kind: 'report',
      q: { topic: 'review', branch: null, period: null, comparison: null },
    };
  if (/بلاش تخصم|متخصمش|ما تخصمش|الغي الخصم|ما تعملش خصم/.test(s))
    return clarify('تمام، مفيش خصم هيتسجل.');
  if (
    /عميل|زبون/.test(s) &&
    /رساله|واتس|مسوده/.test(s) &&
    /وصل|وصول|متوفر/.test(s) &&
    !/ابعت|ارسل/.test(s)
  )
    return {
      input,
      kind: 'arrival',
      message:
        'مسودة واتساب للمراجعة\nأهلًا بحضرتك من صيدليات دواء 💚 الصنف اللي طلبته وصل. تحب نحجزه لحضرتك للاستلام من الفرع ولا نرتّب لك التوصيل؟',
    };
  if(/ريلز|فيديو تسويقي|سكريبت ريل/.test(s)){
    return {input,kind:'chat',message:/جهز|اكتب|اقتراح|اعمل|صمم/.test(s)?
      'مسودة ريل للمراجعة\n١. صوّر العبوة الحقيقية والاسم والحجم من قدّام.\n٢. قرّب على تفاصيل العبوة واذكر العرض المعتمد فقط.\n٣. اختم بعبارة «ابعتلنا اسم الصنف عشان نأكدلك التوفر ونجهز طلبك».\nابعت «اعمل بوست صنف» ومعاه الكود عشان تجهّز الغلاف بعد مراجعة الرصيد.':
      'المتاح في التطبيق خطة الاستوريز وحالة نشرها. مفيش سجل مستقل للريلز أقدر أؤكد منه النشر. أقدر أكتبلك مسودة ريل.'};
  }
  const design =
    (artWords.test(s) || /عرض (?:ال )?\d+ ايام/.test(s)) &&
    (prepare.test(s) || /^ا?ستوري (?!النهارده|امبارح)/.test(s)) &&
    !/مين نشر|تم نشر|موعد نشر|خطه النشر/.test(s);
  const pay = moneyAction.test(s);
  const employee =
    /مرتب|راتب|موظف|جزاء|تاخير|غياب|خصم (?:مبلغ )?\d+(?:[.٫]\d+)? (?:جنيه |ج )?(?:من |للدكتور )/.test(
      s
    );
  if (
    pay &&
    employee &&
    (artWords.test(s) || /صنف|عرض|منتج|فاتوره|[٪%]|في الميه|كام|هل |ليه |ينفع |لو |ازاي/.test(s))
  )
    return clarify('تقصد تستفسر عن جزاء موظف ولا تجهّز عرض على منتج؟ حدّد طلب واحد من غير تنفيذ.');
  if (
    pay &&
    employee &&
    (!/^(?:سجل |اعمل |جهز |عايز |عاوز )?(?:اخصم|خصم|خصملي) /.test(s) ||
      /(?:الغاء|امسح|تم خصم|تخصم|مش عا|بلاش)/.test(s))
  )
    return clarify('محتاج طلب خصم صريح باسم الموظف والمبلغ والسبب لمعاينة العملية.');
  if (pay && employee && !design && !/سعر|عميل|مورد|عرض|منتج|مبيعات/.test(s)) {
    if (/(?:كود|رقم) (?:الموظف )?[#: ]*\d/.test(s))
      return clarify('دليل الموظفين هنا بيطابق الاسم الكامل. اكتب الاسم والمبلغ بالجنيه من غير الكود عشان أقدر أراجع الهوية.');
    return { input, kind: 'payroll' };
  }
  if (
    /^(?:اكتبلي|اكتب لي|اقترح|فكر معايا|استشاره|ازاي ازود|ساعدني في)/.test(s) &&
    !design &&
    !action.test(s)
  )
    return { input, kind: 'advice' };
  if (pay && !design && /عميل|زبون/.test(s))
    return clarify('مش هغيّر حساب العميل. لو قصدك تصميم عرض، حدّد الصنف والخصم.');
  if (pay && !design && !/فاتوره|عميل|عرض|سعر|مبيعات|منتج|صنف/.test(s))
    return clarify('خصم على عرض ولا خصم موظف؟ وضّح المقصود الأول.');
  if (
    /دور/.test(s) &&
    /نفس|متساوي/.test(s) &&
    /سابق|فاتت|دورتين/.test(s) &&
    /قارن|مقارن|بنفس/.test(s)
  ) {
    const periods = completedCycles(cairoToday());
    if (!periods) return clarify('النهارده أول يوم في الدورة. لسه مفيش يوم مكتمل للمقارنة.');
    if (/حضور|راتب|مرتب/.test(s))
      return clarify('المقارنة المتاحة هنا للمبيعات أو المشتريات. محتاج أنهي تقرير؟');
    const topic = /مشتريات|شراء/.test(s)
      ? 'reviewBuys'
      : /عملاء/.test(s)
        ? 'buyers'
        : !s.includes('مبيعات') && last && ['buyers', 'reviewBuys'].includes(last.topic)
          ? last.topic
          : 'sales';
    return {
      input,
      kind: 'report',
      aligned: true,
      q: {
        topic,
        branch: picked === undefined && last?.topic === topic ? last.branch : branch,
        ...periods,
      },
    };
  }
  const promotion = design ? parsePromotion(input) : {};
  if (promotion.error) return clarify(promotion.error);
  const duration = design ? s.match(/(?:لمده|عرض (?:ال )?)\s*(\d+) (?:يوم|ايام)/)?.[1] : undefined;
  const durationDays = duration ? Number(duration) : undefined;
  if (duration && (!Number.isSafeInteger(durationDays) || durationDays < 1))
    return clarify('حدّد عدد أيام العرض.');
  const filterText = design ? s.replace(/(?:لمده|عرض (?:ال )?)\s*\d+ (?:يوم|ايام)/g, '') : s;
  const idle = /راكد|رواكد|ما ?اتباعتش|مباعتش|لم تبع|مفيش بيع/.test(filterText);
  const days = /شهرين/.test(filterText) ? 60 : Number(filterText.match(/(\d+) (?:يوم|ايام)/)?.[1]) || undefined;
  const term = itemTerm(filterText);
  if (design && idle && (referenceCode(s) || /^\d+$/.test(term)))
    return clarify('حدّد إما تصميم للصنف بالكود، أو ترشيحات من الرواكد عشان ما نبدّلش الصنف.');
  const choice: Choice = {
    branch,
    term: term || (follows && lastCode ? lastCode : ''),
    discount: promotion.discount,
    cash: promotion.cash,
    durationDays,
    minimum: Math.max(
      2,
      Number(s.match(/(?:لو|علي الاقل|رصيدها|فيه) (?:فيه )?(\d+) (?:علب|عبو)/)?.[1]) || 2
    ),
    post: /بوست|فيس|انست|منشور/.test(s),
    hidePrice: /(?:بدون|من غير|و?ما ?تكتبش|و?ما ?تحطش|شيل|اخفي) (?:ال)?(?:سعر|اسعار)/.test(s),
    days: idle ? (days || (design ? 60 : undefined)) : undefined,
    cosmetics: /كوزمو|تجميل/.test(s),
    limit: Math.min(20, Number(s.match(/(\d+) (?:اصناف|صنف|تصميمات)/)?.[1]) || 10),
  };
  if (design && !idle && !choice.term && /عليه|عليها|الصنف د[ها]|للصنف د[ها]|لنفس/.test(s))
    return clarify('حدّد كود الصنف أو اسمه وحجمه عشان أراجع الرصيد قبل التصميم.');
  if (design) return { input, kind: 'design', choice };

  // The daily audit is yesterday only. Use the dated procurement reader for other ranges.
  const small = /فواتير|فاتوره/.test(s) && /صغيره|اقل من 3 (?:اصناف|بنود)/.test(s);
  if (small && !/مبيعات|فواتير البيع/.test(s)) {
    if (!/مشتريات|شراء/.test(s)) return clarify('تقصد فواتير الشراء ولا البيع؟ حدّد النوع والفترة.');
    const today = cairoToday();
    const timing = when(s, today);
    if (timing.error || timing.against || !timing.period || !validPeriod(timing.period, today))
      return clarify('حدّد فترة واحدة لفواتير المشتريات الصغيرة، مثل «الأسبوع ده» أو «امبارح».');
    const ceiling = s.match(/(?:لحد|حتي|بحد اقصي) (\d{1,9}(?:[.٫]\d{1,2})?) *(?:جنيه|ج)(?= |$)/);
    if (/(?:اقل من|تحت|اكتر من|اعلي من) \d+ *(?:جنيه|ج)/.test(s) ||
        (!ceiling && /قيمتها|حد اقصي|سقف|\d+ *(?:جنيه|ج)(?= |$)/.test(s)))
      return clarify('تقرير المشتريات بيشمل الحد نفسه. اكتب مثلًا «فواتير المشتريات الصغيرة امبارح لحد ٥٠٠ جنيه».');
    if (/راجع|مراجعه/.test(s) && !ceiling && timing.period.startDate === nextDate(today, -1) &&
        timing.period.endDate === timing.period.startDate && /صغير/.test(s)) {
      return { input, kind: 'report', q: { topic: 'buyIssues', branch, period: timing.period, comparison: null } };
    }
    return { input, kind: 'section', key: 'small', choice: {
      ...choice, purchasePeriod: timing.period, valueLimit: ceiling ? Number(ceiling[1].replace('٫', '.')) : undefined,
    }};
  }
  if (/راجع|مراجعه/.test(s) && /مشتريات|شراء/.test(s) && /مشاكل/.test(s)) {
    const yesterday = nextDate(cairoToday(), -1);
    const timing = when(s, cairoToday());
    if (timing.error || timing.against || timing.period && (timing.period.startDate !== yesterday || timing.period.endDate !== yesterday))
      return clarify('مراجعة مشاكل فواتير الشراء متاحة لأمس فقط.');
    return { input, kind: 'report', q: { topic: 'buyIssues', branch, period: { startDate: yesterday, endDate: yesterday }, comparison: null } };
  }
  const section = sectionPatterns.find(([, pattern]) => pattern.test(s));
  if (section && !/^(?:سجل|اعتمد|اضف|عدل|احذف|اصرف|نفذ|افتح|ابعت|اخصم|حول) /.test(s))
    return { input, kind: 'section', key: section[0], choice };
  if (
    (stockWords.test(s) &&
      !/مشتريات|بيعنا|مبيعات|مورد|عميل|رصيد اجازه|الرواكد|اكسبير/.test(s) &&
      !/^(?:ملخص |تقرير )?(?:ال)?مخزون(?: في)?(?: فرع)?(?: الشامي| شكري| الفرعين)?$/.test(s)) ||
    (follows && !/مبيعات|مشتريات|حضور|تقرير|بيعنا/.test(s))
  ) {
    if (
      !choice.term ||
      choice.term.length < 2 ||
      /^(?:ده|كام|منه|بتاعه|الفرع التاني)$/.test(choice.term)
    )
      return clarify('رصيد أنهي صنف؟ اكتب الكود أو الاسم والحجم.');
    return { input, kind: 'stockItem', choice };
  }
  if (/^(?:قارن ده بده|طب كام|كام|قارنهم|ايه ده)$/.test(s) && !last)
    return clarify('تقصد مبيعات ولا مشتريات؟ وحدّد الفرعين أو الفترتين.');
  const plan = planQuestion(s, history, preferred);
  if (plan) return 'message' in plan ? clarify(plan.message) : { input, kind: 'report', q: plan };
  return { input, kind: creative.test(s) && !action.test(s) ? 'advice' : 'fallback' };
}

export function planAssistant(
  input: string,
  history: Question[] = [],
  preferred: Branch = null,
  lastCode?: string,
  lastPick?: Choice
): Step[] {
  // القرار أو المهمة بتتاخد كلها زي ما اتقالت، من غير تقسيم ولا تنفيذ لأي حاجة جواها.
  const item = parseItem(input);
  if (item) return [{ input, kind: 'item', item }];
  if (asksForItems(input)) return [{ input, kind: 'items' }];
  const s = tidy(input);
  const review = planConversationReviews(input, history, preferred);
  if (review) {
    if ('message' in review) return [{ input, kind: 'clarify', message: review.message }];
    const step: Step = { input, kind: 'report', q: review };
    // «الشامي أخباره إيه من أول الدورة وعدد المحادثات...» طلبان، مش ترتيب مبيعات الدكاترة.
    if (/(?:اخباره|اخبار|وضع|مبيعات).* و ?(?:عدد|كام|تقييم) (?:ال)?محادث/.test(s))
      return [{ input, kind: 'report', q: { ...review, topic: /مبيعات (?:ال)?دكاتر/.test(s) ? 'doctors' : 'sales' } }, step];
    return [step];
  }
  const split = input
    .split(
      /(?:[؟?؛;\n]+|\s+و\s*(?:قول(?:لي|ي)|هات(?:لي)?|بعدين|كمان)\s+|\s+و\s*(?=(?:مين |مبيعات |مشتريات |حضور |رصيد |(?:ال)?تارجت |(?:ا|آ)خر [٠-٩\d]+ (?:ايام|أيام|يوم) مبيعات|اعمل|اخصم|جهز|هات )))/
    )
    .map((x) => x.trim())
    .filter(Boolean);
  // «هات الأصناف اللي هتنتهي في شهر ٢ واعمل عليها عروض» طلب واحد، مش اتنين.
  for (let i = 0; i < split.length; i++) {
    const joined = split[i + 1] && /علي(?:ها|هم)|ليهم/.test(tidy(split[i + 1])) ? split[i] + ' و' + split[i + 1] : '';
    const found =
      parsePick(tidy(split[i]), split[i], preferred, i ? undefined : lastPick, lastCode) ||
      (joined && parsePick(tidy(joined), joined, preferred));
    if (!found) continue;
    let raw = split[i];
    while (split[i + 1] && offerWords.test(tidy(split[i + 1])) && !/مرتب|راتب|موظف|(?:^| )\d{4,}(?= |$)/.test(tidy(split[i + 1])) && !parsePick(tidy(split[i + 1]), split[i + 1], preferred))
      raw += ' و' + split.splice(i + 1, 1)[0];
    const whole = parsePick(tidy(raw), raw, preferred, i ? undefined : lastPick, lastCode) || found;
    const step: Step = 'message' in whole ? { input: raw, kind: 'clarify', message: whole.message } : { input: raw, kind: 'pick', choice: whole.choice };
    if (split.length === 1) return [step];
    if (split.length > 3) break;
    const rest = split.filter((_, j) => j !== i);
    if (rest.some((x) => moneyAction.test(clean(x)) || rewardAction.test(clean(x)))) break;
    const others = rest.map((x) => choose(x, [], preferred));
    return [...others.slice(0, i), step, ...others.slice(i)];
  }
  const conditional = artWords.test(s) && /لو |بشرط|اذا |في حاله/.test(s) && stockWords.test(s);
  const single = conditional || (artWords.test(s)&&/راكد|رواكد/.test(s)&&!/موظف|راتب|مرتب/.test(s)) || /نسبه|مقابل|قارن|مين محتاج يتحسن|^اكتب|رساله/.test(s);
  const parts = single ? [input] : split;
  // A pair of explicit branch-and-day clauses must not become one combined comparison.
  if (!single && parts.length === 1 && !/خصم|مرتب|راتب|تصميم|ستوري|رصيد/.test(s)) {
    const clauses = s.split(/ و(?=(?:فرع )?(?:الشامي|شكري) (?:عمل|عامل|كام|باع|حقق))/);
    if (clauses.length === 2 && clauses.every(x => mentionedBranch(x) && /امبارح|النهارده|امس/.test(x)) &&
        /مبيعات|عملت? كام|باع|حقق كام/.test(clauses[0])) {
      return clauses.map(part => choose('مبيعات ' + part, [], preferred));
    }
  }
  if (
    parts.length > 3 ||
    (parts.length > 1 && parts.some((x) => (moneyAction.test(clean(x)) || rewardAction.test(clean(x))) && !artWords.test(clean(x))))
  )
    return [
      {
        input,
        kind: 'clarify',
        message: 'خلّي أي إجراء مالي في رسالة مستقلة. أقدر أراجع لحد ٣ طلبات قراءة مع بعض.',
      },
    ];
  return (parts.length ? parts : [input]).map((part, i) =>
    choose(part, i ? [] : history, preferred, i ? undefined : lastCode)
  );
}
