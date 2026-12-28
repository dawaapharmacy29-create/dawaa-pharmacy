import { getPharmacyCycleRange } from '@/lib/pharmacy-cycle';

export const subjects = {
  sales: ['المبيعات', 'view_sales_reports'],
  buyers: ['عملاء اشتروا', 'view_sales_reports'],
  customers: ['تصنيفات العملاء', 'view_customers'],
  doctors: ['مبيعات الدكاترة', 'view_doctor_dashboard'],
  attendance: ['الحضور', 'view_attendance_leaves'],
  stories: ['نشر الاستوريز', 'manage_operations'],
  purchases: ['المشتريات', 'view_purchases'],
  stock: ['المخزون', 'view_purchases'],
  dead: ['الرواكد', 'view_purchases'],
  expiry: ['الإكسبير', 'view_purchases'],
  delivery: ['الدليفري', 'view_delivery'],
  review: ['المراجعة اليومية', 'view_executive_dashboard'],
} as const;

export type Topic = keyof typeof subjects;
export const branches = ['فرع شكري', 'فرع الشامي'] as const;
export type Branch = typeof branches[number] | null;
export type Period = { startDate: string; endDate: string };
export type Question = {
  topic: Topic;
  branch: Branch;
  period: Period | null;
  comparison: Period | 'branches' | null;
};
export type AnswerPlan = Question | { message: string } | null;

export function clean(value: string) {
  return value.toLowerCase().replace(/[\u064B-\u065F\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و')
    .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[،,؟?!]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function cairoToday() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)?.value).join('-');
}

function day(iso: string): Period {
  return { startDate: iso, endDate: iso };
}

function shift(iso: string, n: number) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}

export function validPeriod(value: unknown, today: string): value is Period {
  if (!value || typeof value !== 'object') return false;
  const { startDate: from, endDate: to } = value as Period;
  const valid = (s: string) => typeof s === 'string' && /^20\d\d-\d\d-\d\d$/.test(s)
    && Number.isFinite(Date.parse(s)) && shift(s, 0) === s;
  return valid(from) && valid(to) && from <= to && to <= today && from >= shift(to, -365);
}

export function periodLabel(range: Period) {
  return range.startDate === range.endDate ? range.startDate : range.startDate + ' إلى ' + range.endDate;
}

export function describe(q: Question) {
  const name = subjects[q.topic][0] + ' · ' + (q.branch || 'الفرعين');
  const when = q.period ? ' · ' + periodLabel(q.period) : '';
  const compared = q.comparison === 'branches' ? ' · مقارنة الفروع'
    : q.comparison ? ' مقابل ' + periodLabel(q.comparison) : '';
  return name + when + compared;
}

export function previous(period: Period) {
  const length = periodDays(period);
  return { startDate: shift(period.startDate, -length), endDate: shift(period.startDate, -1) };
}

function monthStart(today: string, offset = 0) {
  const [year, month] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
}

function calendarMonth(first: string, today: string) {
  const last = shift(monthStart(first, 1), -1);
  return { startDate: first, endDate: last < today ? last : today };
}

function sameMonthBefore(p: Period) {
  const startDate = monthStart(p.startDate, -1);
  const end = shift(monthStart(p.startDate), -1);
  const equivalent = shift(startDate, Number(p.endDate.slice(-2)) - 1);
  return { startDate, endDate: equivalent < end ? equivalent : end };
}

const monthNames = ['يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونيو', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر'];
const unclear = 'اكتب تاريخ البداية والنهاية باليوم والشهر والسنة، مثل «من ١/١٢/٢٠٢٦ لحد ١٥/١٢/٢٠٢٦». الحد الأقصى ٣٦٦ يوم حتى اليوم.';
const compare = /قارن|مقارن|مقابل|فرق|تغير|نمو|(?:^| )ليه(?: |$)|سبب|انخفض|هبط|قلت|نزلت|زادت|حلل|تحليل|(?:انهي|اي|مين) (?:فرع|اعلي|الاعلي|اكتر|احسن|افضل)/;
const lastMonth = /الشهر (?:اللي |الي )?(?:فات|السابق|الماضي)/;
const thisMonth = /(?:من|بدايه) (?:اول |بدايه )?الشهر(?: |$)|الشهر (?:ده|دا|الحالي)|(?:اول|بدايه) الشهر|من يوم 1 (?:حتي|الي|لحد|لغايه)|شهرنا/;
const yesterday = /امبارح|مبارح|البارح|(?:^| |ب)امس(?: |$)/;
const todayWord = /النهارد[ها]|اليوم(?: |$)/;
const compareWith = /مقابل|باللي فات|مقارنه ب|مع |بنفس|بالفتره|بامبارح|بالشهر|بالاسبوع/;
const currentCycle = (today: string) => ({ startDate: getPharmacyCycleRange(today).start, endDate: today });

function when(s: string, today: string): { period?: Period; against?: Period; error?: string } {
  const dated = [...s.matchAll(/\b(?:(20\d\d)-(\d{1,2})-(\d{1,2})|(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?)\b/g)];
  const dates = dated.map(m => {
    const year = m[1] || (m[6]?.length === 2 ? '20' + m[6] : m[6]) || today.slice(0, 4);
    return [year, (m[2] || m[5]).padStart(2, '0'), (m[3] || m[4]).padStart(2, '0')].join('-');
  });
  if (dates.length) {
    if (!dates.every(d => validPeriod(day(d), today))) return { error: unclear };
    if (dates.length === 4 && (compare.test(s) || compareWith.test(s))) {
      return { period: { startDate: dates[0], endDate: dates[1] }, against: { startDate: dates[2], endDate: dates[3] } };
    }
    if (dates.length > 2) return { error: unclear };
    if (dates.length === 2 && !/من |لحد|الي |حتي |لغايه/.test(s) && (compare.test(s) || compareWith.test(s))) {
      return { period: day(dates[0]), against: day(dates[1]) };
    }
    const to = /(?:^|\s)من |لحد|حتي|لغايه/.test(s) ? today : dates[0];
    return { period: { startDate: dates[0], endDate: dates[1] || to } };
  }
  const datedMonth = s.match(new RegExp('(?:^| )(\\d{1,2}) (' + monthNames.join('|') + ')(?: (20\\d\\d))?(?= |$)'));
  if (datedMonth && !/من (?:يوم )?\d+ .*\d{1,2} /.test(s.replace(/20\d\d/g, ''))) {
    const exact = [datedMonth[3] || today.slice(0, 4), String(monthNames.indexOf(datedMonth[2]) + 1).padStart(2, '0'), datedMonth[1].padStart(2, '0')].join('-');
    if (!validPeriod(day(exact), today)) return { error: unclear };
    if (!/لحد \d|الي \d|حتي \d|مقابل \d|مع \d/.test(s)) return { period: { startDate: exact, endDate: /من |لحد الان|لغايه/.test(s) ? today : exact } };
  }
  const named = [...s.matchAll(new RegExp('(?:^| )(?:و|ب|ل)?(' + monthNames.join('|') + ')(?:\\s+(20\\d\\d))?(?= |$)', 'g'))];
  if (named.length > 0) {
    if (/يوم \d|\d{1,2} (?:يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر)/.test(s.replace(/20\d\d/g, ''))) {
      return { error: unclear };
    }
    const months = named.map(m => calendarMonth((m[2] || today.slice(0, 4)) + '-' + String(monthNames.indexOf(m[1]) + 1).padStart(2, '0') + '-01', today));
    if (months.length > 2) return { error: unclear };
    if (months.length === 2 && /من |لحد |حتي |الي /.test(s)) return { period: { startDate: months[0].startDate, endDate: months[1].endDate } };
    return { period: months[0], against: months[1] };
  }
  if (/اول امبارح|اول مبارح|قبل امس/.test(s)) return { period: day(shift(today, -2)) };
  if (todayWord.test(s) && yesterday.test(s)) return /من .*بارح/.test(s) ? { period: { startDate: shift(today, -1), endDate: today } } : { period: day(today), against: day(shift(today, -1)) };
  const rolling = s.match(/(?:^|\s)(?:اخر |خلال |فاتوا )?(\d{1,3})\s*(?:ايام|يوم|اسابيع|اسبوع)/);
  if (rolling) {
    const n = Number(rolling[1]) * (/اسبوع|اسابيع/.test(rolling[0]) ? 7 : 1);
    const endDate = /مكتمل|كامل|امبارح/.test(s) ? shift(today, -1) : today;
    return { period: { startDate: shift(endDate, 1 - n), endDate } };
  }
  if (/الدوره (?:اللي |الي )?(?:فاتت|السابقه|الماضيه|خلصت)/.test(s)) {
    const prior = getPharmacyCycleRange(shift(currentCycle(today).startDate, -1));
    return { period: { startDate: prior.start, endDate: prior.end } };
  }
  if (/دوره/.test(s)) return { period: currentCycle(today) };
  if (thisMonth.test(s)) {
    const period = calendarMonth(monthStart(today), today);
    return { period, against: lastMonth.test(s) ? sameMonthBefore(period) : undefined };
  }
  if (lastMonth.test(s)) return { period: calendarMonth(monthStart(today, -1), today) };
  if (/اخر شهر/.test(s)) return { period: { startDate: shift(today, -29), endDate: today } };
  if (/الاسبوع (?:اللي |الي )?(?:فات|السابق|الماضي|ده|دا|الحالي)|اول الاسبوع/.test(s)) {
    const start = shift(today, -((new Date(today).getUTCDay() + 1) % 7));
    return { period: /فات|السابق|الماضي/.test(s) ? { startDate: shift(start, -7), endDate: shift(start, -1) } : { startDate: start, endDate: today } };
  }
  if (/اسبوعين|شهرين|تلات شهور|3 شهور/.test(s)) return { error: unclear };
  if (/اسبوع/.test(s)) return { period: { startDate: shift(today, -6), endDate: today } };
  if (yesterday.test(s)) return { period: day(shift(today, -1)) };
  if (todayWord.test(s)) return { period: day(today) };
  if (/\d+[./-]\d+|يوم \d|شهر \d|السنه|عام 20|20\d\d|من امتي|بكره|غدا|شهرين|اسبوعين|الشهر|(?:اخر|خلال) \d/.test(s)) return { error: unclear };
  return {};
}

export function mentionedBranch(s: string): Branch | undefined {
  const shokry = /شكري|شكرى|shokry|shoukry/.test(s);
  const shamy = /شامي|sham[yi]/.test(s);
  if (shokry && shamy || /الفرعين|كل الفروع|الاتنين|فرع بفرع|بين الفروع|كل فرع|انهي فرع|اي فرع/.test(s)) return null;
  return shokry ? branches[0] : shamy ? branches[1] : undefined;
}

export const forget = /^(?:يا يوسف )?(?:امسح|انسي|صفر|افرغ) (?:كل |ذاكره )?(?:الذاكره|ذاكرتك|المحادثه|الشات|السياق|حاجه|يوسف|الكلام|اللي فات)$/;
export const recall = /فاكر ايه|كنت بسال|كنا بنتكلم|اخر (?:اسئله|سوال|حاجه سالت)|ذاكرتك|اعرض الذاكره/;
export const creative = /اقترح|انصحني|تنصحني|خطه|افكار|فكره|اكتبلي|اكتب لي|صيغ|مسوده|احسن ازاي|ازاي (?:احسن|اطور|ازود|انشط|ارفع|اخلي|اقلل)|اعمل ايه|طورلي|عاوز حل/;
export const action = /(?:^|\s)(?:سجل|سجلي|سجللي|اضف|ضيف|نفذ|عدل|غير|احذف|امسح|اعتمد|اعمل بصمه|ثبت|ابعت|انشر|ابعث|ارسل|حول|الغي|وقف|افتح|صرف|اقفل|اخصم)|حافز|مكافا|جزاء|راتب|مرتب|اجازه|تقييم|رواتب|مهام|مهمه|ملف موظف/;

function identify(s: string): Topic | undefined {
  if (/^تقرير$|^ملخص$|طمني علي الصيدليات/.test(s)) return 'review';
  if (/مراجعتي|مراجعه يوميه|راجعلي يومي|ملخص (?:تشغيل|الاداره|يومي|اليوم|النهارده)|طمني (?:ع|علي) (?:الفرعين|الشغل|الفروع)|محتاج (?:اعتماد|مراجعه)|ابدا بايه|اولوياتي|ايه (?:المشاكل|المطلوب مني)/.test(s)) return 'review';
  if (/دليفري|توصيل|مندوبين/.test(s)) return 'delivery';
  if (/بصم|حضور|انصراف|تاخير|متاخرين|الغياب/.test(s)) return 'attendance';
  if (/راكد|رواكد/.test(s)) return 'dead';
  if (/اكسبير|صلاحيه|انتهاء|منتهي/.test(s)) return 'expiry';
  if (/مخزون|بضاعه/.test(s)) return 'stock';
  if (/استوري|ستوري|العروض|نشر/.test(s)) return 'stories';
  if (/دكتور|دكاتر|طبيب|اطباء|الصيادله/.test(s)) return 'doctors';
  if (/متوقف|مهدد|بطلوا|مهمين|توقف|تصنيف|شرايح/.test(s) && /عميل|عملاء|زبائن|زباين|الشراء/.test(s)) return 'customers';
  if (/مشتريات|اشترينا|مورد|مرتجع(?:ات)? مشتريات/.test(s)) return 'purchases';
  if (/عميل|عملاء|زبون|زبائن|زباين|كام واحد اشتري/.test(s) && !/مبيعات/.test(s)) return 'buyers';
  if (/مبيعات|بعنا|بيعنا|باع|فواتير|فاتوره|ايراد|المبيع|الدخل|بكام|المبيعات|بكام النهارده|دخلنا كام|sales/.test(s)) return 'sales';
}

export type Clarification = 'explain' | 'short' | 'next';

// Match a whole follow-up, never swallow a new date, branch, staff name or action.
export function clarification(s: string): Clarification | null {
  const request = s.replace(/[.؛:…]+$/g, '').trim()
    .replace(/^(?:(?:يا يوسف|يوسف|طب|طيب|طايب|ممكن|لو سمحت|بعد اذنك|عايزك|عاوزك|عايز|عاوز|ياريت) )+/, '')
    .replace(/(?: (?:يا يوسف|لو سمحت|من فضلك|بقا|بقي|اكتر|اكثر|كمان|تاني|شويه|بالتفصيل|بشكل ابسط|ببساطه|بالمصري|بالارقام))+$/, '');
  if (/^(?:لخص|لخصلي|اختصر|اختصرلي|الخلاصه|الملخص|بالمختصر|هات الخلاصه|من الاخر|قوللي المختصر)(?: ده| الكلام| النتيجه| التقرير)?$/.test(request)) return 'short';
  if (/^(?:اعمل ايه|واعمل ايه|ايه الحل|الحل ايه|ابدا منين|تنصحني بايه|ايه اقتراحك|وبعدين|ايه الخطوه الجايه)(?: دلوقتي| بعد كده| في الموضوع ده)?$/.test(request)) return 'next';
  if (/^(?:فهمني|تفهمني|افهم|تشرحلي|توضحلي|اشرح(?:لي| لي)?|وضح(?:لي| لي)?|فسر(?:لي| لي)?|بسط(?:لي| لي)?|حلل(?:ها|لي)?|مش فاهم|مش واضح)(?: (?:ده|دي|كده|كدا|الفرق|السبب|الارقام|النسبه|التقرير|النتيجه|المقارنه|الرد|الموضوع|معني الكلام|الكلام ده|الارقام دي|النسبه دي|النتيجه دي|ايه اللي حصل|الموضوع ده|المعني))?$/.test(request)
    || /^(?:ليه|يعني ايه|ده معناه ايه|يعني ايه الكلام ده|ايه معني ده|معني كده ايه|ايه السبب|سبب ايه|السبب ايه|الفرق ده ليه|ليه كده|ليه كدا|ده كويس ولا وحش|النسبه دي اتحسبت ازاي|حسبتها ازاي|ازاي حسبتها|دول عملاء جدد|يعني دول عملاء جدد|فيه تحسن|زادت ولا قلت|وضحها)$/.test(request)) return 'explain';
  return null;
}

export function periodDays(p: Period) {
  return (Date.parse(p.endDate) - Date.parse(p.startDate)) / 86400000 + 1;
}

export function uneven(q: Question) {
  return !!(q?.period && q.comparison && q.comparison !== 'branches' && periodDays(q.period) !== periodDays(q.comparison));
}

function aligned(q: Question, today: string): AnswerPlan {
  if (!q?.period || !['sales', 'buyers'].includes(q.topic)) {
    return { message: 'اسألني الأول عن المبيعات أو عدد العملاء اللي اشتروا في فترتين.' };
  }
  if (q.comparison === 'branches') return { message: 'الفرعين متقارنين في نفس الأيام بالفعل · ' + periodLabel(q.period) };
  const from = q.period;
  const to = q.comparison || previous(from);
  const completeDays = (p: Period) => periodDays(p) - Number(p.endDate === today);
  const days = Math.min(completeDays(from), completeDays(to));
  if (days < 1) return { message: 'فترة فيها اليوم بس، ولسه ما اكتملش. حدّد فترتين فيهما يوم كامل على الأقل.' };
  const trim = (p: Period) => ({ startDate: p.startDate, endDate: shift(p.startDate, days - 1) });
  const first = trim(from);
  const second = trim(to);
  if (!validPeriod(first, today) || !validPeriod(second, today)) return { message: unclear };
  if (first.startDate === second.startDate) return { message: 'بعد توحيد المدة الفترتان بقتا نفس الأيام. حدّد تاريخ بداية مختلف لكل فترة.' };
  return { topic: q.topic, branch: q.branch, period: first, comparison: second };
}

const salesTopics: Topic[] = ['sales', 'buyers', 'doctors'];
export function planQuestion(input: string, history: Question[], preferred?: Branch): AnswerPlan {
  const s = clean(input);
  if (action.test(s) || creative.test(s)) return null;
  if (/ربح|ارباح|هامش|تكلفه البيع|صافي الربح/.test(s)) return { message: 'صافي المبيعات مختلف عن الربح. أقدر أطلع المبيعات والفواتير، وتكلفة البضاعة المباعة مش متاحة لي هنا.' };
  if (/تسويق|فيسبوك|فيس بوك|سوشيال|مشاهدات|تفاعل الصفحه|ريتش/.test(s) && !/نشر/.test(s)) {
    return { message: 'أقدر أراجع تأكيدات نشر الاستوريز في الإدارة. إحصائيات فيسبوك ومشاهدات واتساب مش متاحة هنا.' };
  }
  if (/خدمه العملاء|متابعات العملاء/.test(s)) return { message: 'متابعات خدمة العملاء مختلفة عن عدد المشترين. اسألني عن «مراجعتي اليومية» أو «العملاء المتوقفين».' };
  const last = history[0];
  if (/^(?:(?:طب|طيب|يا يوسف|لو سمحت) )*(?:قارن(?:ها|هم|لي)? |خليهم |وحد )?(?:بنفس |نفس |لنفس )?(?:عدد (?:الايام|ايام)|مده متساويه|الفترتين بالتساوي|فترتين متساويتين)(?: كامله| المكتمله| لو سمحت)?$/.test(s)) return aligned(last, cairoToday());
  if (/^(?:طب |طيب )?و?(?:المتوقفين|المهددين|المهمين|اللي (?:بطلوا|توقفوا))/.test(s) && last && ['customers', 'buyers'].includes(last.topic)) {
    return { topic: 'customers', branch: null, period: null, comparison: null };
  }
  const today = cairoToday();
  const found = identify(s);
  if (found === 'purchases' && /مبيعات|بعنا/.test(s)) {
    return { message: 'المشتريات بتغطي دورة الشراء الحالية، والمبيعات بتقبل فترة محددة. حدّد أنهي تقرير أفتحه الأول.' };
  }
  const picked = mentionedBranch(s);
  const timing = when(s, today);
  const follow = /^(?:و(?:ال|شكري|شامي|مبيعات|كام|عدد|عملاء|حضور|دكاتر|دليفري|استوري|مشتريات)|(?:طب|طيب) و|نفس |كمل$|ليه|الفرق|ايه السبب|باللي قبل|زادت|قلت|اكتر|اقل|هات كمان|بدل |اعرض تاني|عيد$|تاني$)|الفتره (?:دي|اللي فاتت|السابقه)|الفرع التاني/.test(s);
  const contextual = !found && (follow || picked !== undefined || timing.period || timing.error || compare.test(s));
  const topic = found || (contextual && last?.topic) || (compare.test(s) && picked === null ? 'sales' : null);
  if (!topic) {
    if ((picked !== undefined || timing.period) && !last) return { message: 'تقصد مبيعات ولا حضور ولا مشتريات؟ اكتب مثلًا «مبيعات شكري امبارح».' };
    return null;
  }
  if (timing.error) return { message: timing.error };
  const useLast = last && (contextual || follow || /نفس الفتره|نفس الفرع|نفس المده|نفس اليوم/.test(s));
  let branch = picked !== undefined ? picked : useLast ? last.branch : preferred ?? null;
  if (/الفرع التاني/.test(s)) {
    if (!last?.branch) return { message: 'تقصد شكري ولا الشامي؟' };
    branch = last.branch === branches[0] ? branches[1] : branches[0];
  }
  const sales = salesTopics.includes(topic);
  const supportsCompare = topic === 'sales' || topic === 'buyers';
  const compared = compare.test(s);
  const otherBranch = !found && last?.branch && picked && last.branch !== picked && /قارن|مقارن|مقابل|الفرق/.test(s);
  const split = (otherBranch || picked === null && (compared || /كل فرع|فرع بفرع|انهي فرع|اي فرع/.test(s)))
    && !timing.against && !/السابقه|اللي قبل|الفتره اللي فاتت/.test(s);
  let period: Period | null = null;
  let comparison: Question['comparison'] = null;
  if (sales) {
    const past = useLast && last.period && salesTopics.includes(last.topic) ? last.period : null;
    period = timing.period || past || currentCycle(today);
    if (timing.against) comparison = timing.against;
    else if (split) {
      comparison = 'branches';
      branch = null;
    } else if (past && !found && !timing.period && last.comparison && /ليه|سبب|حلل|الفرق/.test(s)) {
      comparison = last.comparison;
      if (comparison === 'branches') branch = null;
    } else if (past && !found && lastMonth.test(s) && /نفس|قارن|مقارن/.test(s) && past.startDate === monthStart(past.endDate)) {
      comparison = sameMonthBefore(past);
      period = past;
    } else if (past && timing.period && !found && picked === undefined && (compareWith.test(s) || compared)) {
      comparison = timing.period;
      period = past;
    } else if (compared || /باللي قبله|باللي قبلها|بالسابقه|بالفتره|بالشهر/.test(s)) {
      comparison = /بنفس الفتره.*الشهر/.test(s) ? sameMonthBefore(period) : previous(period);
    } else if (past && !timing.period && !found && last.comparison && last.comparison !== 'branches') {
      comparison = last.comparison;
    } else if (past && !timing.period && !found && /الفتره (?:اللي فاتت|السابقه)/.test(s)) period = previous(past);
    if (!supportsCompare && comparison && /قارن|مقارن|مقابل/.test(s)) return { message: 'أقدر أرتّب مبيعات الدكاترة لفترة واحدة. حدّد الفرع والفترة المطلوبة.' };
    if (!supportsCompare) comparison = null;
    if (comparison && comparison !== 'branches' && comparison.startDate === period.startDate && comparison.endDate === period.endDate) {
      return { message: 'الفترتان متطابقتان. اكتب فترتين مختلفتين أو «قارن بالفترة السابقة».' };
    }
  } else if (topic === 'attendance') {
    period = timing.period || (useLast && last.topic === 'attendance' ? last.period : null) || day(today);
    if (period.startDate !== period.endDate || timing.against) return { message: 'الحضور متاح ليوم واحد. حدّد يوم البصمات المطلوب.' };
  } else if (topic === 'delivery') {
    period = day(shift(today, -1));
    if (timing.period && (timing.period.startDate !== period.startDate || timing.period.endDate !== period.endDate)) return { message: 'ملخص التوصيل اليومي بيعرض شغل امبارح والطلبات العالقة فقط.' };
  } else if (topic === 'purchases' && timing.period && !/الدوره (?:الحاليه|دي)/.test(s)) {
    return { message: 'المتاح هنا دورة المشتريات الحالية فقط. اكتب «مشتريات ' + (branch || 'الفرعين') + '» لعرضها.' };
  } else if (topic === 'stories' || topic === 'review') {
    if (timing.period && (timing.period.startDate !== today || timing.period.endDate !== today)) return { message: 'المراجعة وخطة النشر هنا لليوم الحالي فقط.' };
    if (topic === 'review') branch = null;
  } else if (topic === 'customers') {
    branch = null;
  }
  if ((period && !validPeriod(period, today)) || (comparison && comparison !== 'branches' && !validPeriod(comparison, today))) return { message: unclear };
  if (topic === 'buyers' && !timing.period && !useLast && picked === undefined && !/اشتري|اشتروا|اشترو|مشتر|فريد|كام|عدد/.test(s)) {
    return { topic: 'customers', branch: null, period: null, comparison: null };
  }
  return { topic, branch, period, comparison };
}
