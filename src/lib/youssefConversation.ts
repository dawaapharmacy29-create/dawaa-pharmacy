import { getPharmacyCycleRange } from '@/lib/pharmacy-cycle';

export const subjects = {
  trend: ['تفصيل المبيعات بالأيام', 'view_sales_reports'],
  reviewBuys: ['مشتريات الفترة', 'view_purchases'],
  buyDays: ['تفصيل الشراء بالأيام', 'view_purchases'],
  vendors: ['ترتيب الموردين', 'view_purchases'],
  vendor: ['مشتريات مورد', 'view_purchases'],
  payable: ['رصيد مورد', 'view_purchases'],
  payables: ['مستحقات الموردين', 'view_purchases'],
  buyIssues: ['مراجعة فواتير أمس', 'view_purchases'],
  returns: ['بنود المرتجعات', 'view_procurement_workspace'],
  item: ['فواتير شراء صنف', 'view_procurement_workspace'],
  trade: ['المشتريات والمبيعات', 'view_purchases'],
  sales: ['المبيعات', 'view_sales_reports'],
  buyers: ['عملاء اشتروا', 'view_sales_reports'],
  customers: ['تصنيفات العملاء', 'view_customers'],
  doctors: ['مبيعات الدكاترة', 'view_doctor_dashboard'],
  conversationReviews: ['تقييم محادثات الدكاترة', 'manage_evaluation_rules'],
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

export function day(iso: string): Period {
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
const weekdayNames = [['الاحد', 'الحد'], ['الاتنين', 'الاثنين'], ['التلات', 'التلاتاء', 'الثلاثاء'], ['الاربع', 'الاربعاء'], ['الخميس'], ['الجمعه'], ['السبت']];
// «الاتنين» و«الاربع» ليهم معنى تاني في الكلام، فلازم «يوم» قبلهم أو «اللي فات» بعدهم.
const weekdayWords = /(?:^| )(?:يوم (الاحد|الحد|الاتنين|الاثنين|التلاتاء|التلات|الثلاثاء|الاربعاء|الاربع|الخميس|الجمعه|السبت)(?= |$)|(الاحد|الاتنين|الاثنين|التلاتاء|التلات|الثلاثاء|الاربعاء|الاربع|الخميس|الجمعه|السبت)(?= (?:(?:اللي|الي) )?(?:فات|فاتت|الماضي|الماضيه|السابق)(?: |$))|(?:و|ب)?(الخميس|الجمعه|السبت|الثلاثاء|الاربعاء)(?= |$))/g;
const currentCycle = (today: string) => ({ startDate: getPharmacyCycleRange(today).start, endDate: today });

export function when(s: string, today: string): { period?: Period; against?: Period; error?: string } {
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
  const range = s.match(/(?:^| )من (?:يوم )?(\d{1,2}) (?:لحد|حتي|الي|لغايه|ل) ?(?:يوم )?(\d{1,2})(?= |$)/);
  if (range) {
    const names = monthNames.filter(name => s.split(' ').includes(name));
    if (names.length > 1) return { error: unclear };
    const prefix = names.length ? (s.match(/\b20\d\d\b/)?.[0] || today.slice(0,4)) + '-' + String(monthNames.indexOf(names[0]) + 1).padStart(2, '0') + '-'
      : monthStart(today, lastMonth.test(s) ? -1 : 0).slice(0, 8);
    const period = { startDate: prefix + range[1].padStart(2, '0'), endDate: prefix + range[2].padStart(2, '0') };
    return validPeriod(period, today) ? { period } : { error: unclear };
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
  const spokenDays = [...s.matchAll(weekdayWords)];
  if (spokenDays.length) {
    // «كل جمعة» أو يومين في نفس السؤال محتاجين تواريخ صريحة، مش تخمين.
    if (spokenDays.length > 1 || /(?:^| )كل يوم /.test(s)) return { error: unclear };
    const index = weekdayNames.findIndex(names => names.includes(spokenDays[0][1] || spokenDays[0][2] || spokenDays[0][3]));
    const back = (new Date(today).getUTCDay() - index + 7) % 7;
    const spoken = shift(today, -(back || (/فات|الماضي|السابق/.test(s) ? 7 : 0)));
    const open = /(?:^| )من .*(?:لحد|حتي|لغايه|الي )/.test(s);
    return { period: { startDate: spoken, endDate: !open ? spoken : yesterday.test(s) ? shift(today, -1) : today } };
  }
  if (todayWord.test(s) && yesterday.test(s)) return /من .*بارح/.test(s) ? { period: { startDate: shift(today, -1), endDate: today } } : { period: day(today), against: day(shift(today, -1)) };
  if (/(?:اخر |خلال |من |في )(?:يومين|اسبوعين)(?: |$)/.test(s)) {
    const endDate = /مكتمل|كامل|امبارح/.test(s) ? shift(today, -1) : today;
    return { period: { startDate: shift(endDate, /اسبوعين/.test(s) ? -13 : -1), endDate } };
  }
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
  if (/دوره/.test(s)) {
    const period = currentCycle(today);
    if (yesterday.test(s) && /لحد|حتي|لغايه|الي /.test(s)) {
      if (period.startDate === today) return { error: 'الدورة بدأت النهارده. لسه مفيش يوم مكتمل فيها.' };
      period.endDate = shift(today, -1);
    }
    return { period };
  }
  if (lastMonth.test(s) && /من (?:اول |بدايه )?الشهر (?:اللي |الي )?(?:فات|السابق|الماضي)/.test(s)) {
    return { period: { startDate: monthStart(today, -1), endDate: yesterday.test(s) ? shift(today, -1) : today } };
  }
  if (thisMonth.test(s)) {
    const period = calendarMonth(monthStart(today), today);
    if (yesterday.test(s)) period.endDate = shift(today,-1);
    // Only resolve the abbreviated comparison inside a current-month request.
    const priorMonth = lastMonth.test(s) || /(?:عن |ب)(?:اللي|الي) فات(?: |$)/.test(s);
    return { period, against: priorMonth ? sameMonthBefore(period) : undefined };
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
  if (shokry && shamy || /الفرعين|كل الفروع|الاتنين|فرع بفرع|بين الفروع|(?:^| )كل فرع|انهي فرع|اي فرع/.test(s)) return null;
  return shokry ? branches[0] : shamy ? branches[1] : undefined;
}

export const forget = /^(?:يا يوسف )?(?:امسح|انسي|صفر|افرغ) (?:كل |ذاكره )?(?:الذاكره|ذاكرتك|المحادثه|الشات|السياق|حاجه|يوسف|الكلام|اللي فات)$/;
export const recall = /فاكر ايه|كنت بسال|كنا بنتكلم|اخر (?:اسئله|سوال|حاجه سالت)|ذاكرتك|اعرض الذاكره/;
export const creative = /اقترح|انصحني|تنصحني|خطه|افكار|فكره|اكتبلي|اكتب لي|صيغ|مسوده|احسن ازاي|ازاي (?:احسن|اطور|ازود|انشط|ارفع|اخلي|اقلل)|اعمل ايه|طورلي|عاوز حل/;
export const action = /(?:^|\s)(?:سجل|سجلي|سجللي|اضف|ضيف|نفذ|عدل|غير|احذف|امسح|اعتمد|اعمل بصمه|ثبت|ابعت|انشر|ابعث|ارسل|حول|الغي(?= |$)|وقف|افتح|صرف|اقفل|اخصم)|حافز|مكافا|جزاء|راتب|مرتب|اجازه|تقييم|رواتب|مهام|مهمه|ملف موظف/;

const buyerWords = /شراء|مشتريات|اشترينا|بنتعامل مع|جبنا|شاريين|بنشتري|وردنا|المورد|نقدي|اجل|كاش/;
const soldWords = /مبيعات|بعنا|بيعنا|المبيع|بيع بكام|ايراد|عملنا كام|دخلنا كام|(?:^| )(?:و?ال|و)?بيع(?: |$)|sales/;
const byDay = /يوم (?:بيوم|يوم|كان|بعنا|اشترينا|باع|شراء|بيع)|ايام|يومي(?:ه| |$)|بالايام|لكل يوم|كل يوم|متوسط اليوم|يوم مبيعات|يوم مشتريات/;
const ranking = /اعلي|اقل|احسن|افضل|اكثر|اكتر|اسوا|اضعف|اقوي|اكبر|رتب|توزيع|ترتيب|هاتلي يوم/;
const explicitCompare = /قارن|مقارن|مقابل|الفرق بين|مقارنه|زادت|قلت/;
export const purchaseTopics: Topic[] = ['reviewBuys', 'vendors', 'buyDays', 'vendor', 'trade'];
export const calendarReports: Topic[] = ['sales', 'buyers', 'doctors', 'conversationReviews', 'trend', ...purchaseTopics];
export const lookupTopics: Topic[] = ['vendor', 'payable', 'item'];
export function referenceCode(input: string) {
  const match = clean(input).match(/(?:الصنف|صنف|المورد|مورد|كود|رقم)\s*(?:كود|رقم|بكود)?\s*[:#-]?\s*([a-z]*\d[\da-z-]{0,23})(?=\s|$)/);
  return match?.[1] || '';
}

function commercial(s: string, last?: Question): Topic | undefined {
  const buy = buyerWords.test(s) && !/عميل|عملاء|زبون|زباين|زبائن/.test(s);
  const sell = soldWords.test(s);
  const recentBuy = last && [...purchaseTopics, 'purchases', 'payables', 'payable', 'returns', 'item'].includes(last.topic);
  if (last?.topic === 'vendor' && /^(?:(?:طب|طيب) )?و?(?:كام |ال)?(?:نقدي|اجل|كاش|فواتير|عدد الفواتير)(?: كام)?$/.test(s)) return 'vendor';
  if (/مرتجع|رجعنا للمورد/.test(s) && !sell) return /معتمد|دوره المشتريات/.test(s) ? 'purchases' : 'returns';
  if (buy && /معلقه|مراجعه فواتير|لسه ما اتراجعتش|مشاكل|اخطاء|خطا|مستنيه مراجعة|مستنيه مراجعه/.test(s)) return 'buyIssues';
  if (/علينا له كام|علينا ليه كام|له كام عندنا|رصيده كام|حسابه ايه|ندفعله كام|مستحقاته/.test(s) && (last?.topic === 'vendor' || last?.topic === 'payable')) return 'payable';
  if (/مديوني|رصيد المورد|فلوس المورد|علينا كام|علينا ايه|بندين|مستحقات المورد|ديون المورد|حساب المورد|نسدد|للموردين كام|سداد المورد/.test(s)
    || /مورد/.test(s) && /متاخر|ندفع|مستحق/.test(s)) return referenceCode(s) ? 'payable' : 'payables';
  if (/مشتريات|شراء|اشترينا|بنشتري|جبنا/.test(s) && sell || /نسبه الشراء|نسبه المشتريات|نسبه للمبيعات/.test(s)) return 'trade';
  if (recentBuy && !sell && /كود/.test(s) && !/صنف|مورد/.test(s) && ['vendors', 'vendor'].includes(last.topic)) return 'vendor';
  if (/صنف|كود/.test(s) && !sell && (buy || recentBuy) && !/مورد|مخزون|رصيد|رواكد|اكسبير/.test(s)) return 'item';
  if (/مورد/.test(s)) return referenceCode(s) ? 'vendor' : 'vendors';
  const days = /يوم بيوم|كل يوم|لكل يوم|بالايام|يومي(?:ه| |$)|متوسط اليوم|متوسط يوم|احسن يوم|اقوي يوم|اضعف يوم|اعلي يوم|اقل يوم|اكتر يوم|افضل يوم|اسوا يوم|اليوم الاعلي|اليوم الاقل/.test(s) || byDay.test(s) && ranking.test(s);
  if (days && !/حضور|بصم|دليفري|دكاتر|طبيب|عميل|عملاء|مراجعتي|ملخص يومي/.test(s)) {
    if (!sell && (buy || recentBuy)) return 'buyDays';
    if (sell || !last || last.topic === 'sales' || last.topic === 'trend') return 'trend';
  }
  if (/دوره المشتريات|تقرير دوره الشراء/.test(s) && !/اللي فاتت|السابقه|خلصت/.test(s)) return 'purchases';
  if (buy && !sell && !/عميل|عملاء|مخزون|رواكد|اكسبير|استوري|دكاتر|الصيادله/.test(s)) return 'reviewBuys';
  if (recentBuy && !sell && /الفواتير|الفاتوره|الاجل|الكاش|الاجمالي|والصافي|والخصومات/.test(s)) return 'reviewBuys';
  if (sell && !/دكاتر|دكتور|اطباء|طبيب|الصيادله|دليفري|عملاء|عميل/.test(s)) return 'sales';
  return undefined;
}

function identify(s: string): Topic | undefined {
  if (/^تقرير$|^ملخص$|طمني علي الصيدليات/.test(s)) return 'review';
  if (/مراجعتي|مراجعه يوميه|راجعلي يومي|ملخص (?:تشغيل|الاداره|يومي|اليوم|النهارده)|طمني (?:ع|علي) (?:الفرعين|الشغل|الفروع)|محتاج (?:اعتماد|مراجعه)|ابدا بايه|اولوياتي|ايه (?:المشاكل|المطلوب مني)/.test(s)) return 'review';
  if (/دليفري|توصيل|مندوبين/.test(s)) return 'delivery';
  if (/بصم|حضور|انصراف|تاخير|متاخر|اتاخر|الغياب/.test(s)) return 'attendance';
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
  if (!q?.period || !['sales', 'buyers', 'reviewBuys', 'vendors', 'vendor'].includes(q.topic)) {
    return { message: 'اسألني الأول عن المبيعات أو مشتريات أو عدد العملاء اللي اشتروا في فترتين.' };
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


/** A conversation evaluation is not a sale, even if the question mentions a doctor. */
export function conversationReviewRequest(input: string) {
  const s = clean(input);
  return /محادث[هةات]|محادثات|شاتات/.test(s) && /تقييم|اتقيم|اتقي[مّ]|متقيم|مراجع|عدد|كام|درج/.test(s);
}
export function conversationCyclePeriod(period: Period, today: string) {
  if (!validPeriod(period, today)) return false;
  const cycle = getPharmacyCycleRange(period.startDate);
  return period.startDate === cycle.start &&
    period.endDate === (cycle.end < today ? cycle.end : today);
}
export function planConversationReviews(input: string, history: Question[], preferred?: Branch, today = cairoToday()): AnswerPlan {
  const s = clean(input);
  if (!conversationReviewRequest(s)) return null;
  if (/(?:^| )(?:اعتمد|اعتماد|سجل|سجلي|اضف|ضيف|عدل|احذف|امسح|نفذ|ابعت|ارسل|انشر|اخصم|صرف)(?: |$)|راتب|مرتب|مكافا/.test(s))
    return { message: 'أقدر أعرض عدد تقييمات المحادثات فقط. أي اعتماد أو تعديل يتم من صفحة التقييم.' };
  const timing = when(s, today);
  if (timing.error) return { message: timing.error };
  const last = history[0];
  const period = timing.period || (last?.topic === 'conversationReviews' && last.period) || currentCycle(today);
  if (timing.against || !conversationCyclePeriod(period, today) || /قارن|مقارن|مقابل/.test(s))
    return { message: 'تقييم المحادثات هنا حسب دورة ٢٦ إلى ٢٥ كاملة أو الدورة الحالية لحد الآن، مش أيام منفصلة. حدّد الدورة.' };
  const picked = mentionedBranch(s);
  return { topic: 'conversationReviews', branch: picked === undefined ? (last?.topic === 'conversationReviews' ? last.branch : preferred ?? null) : picked, period, comparison: null };
}

export function planQuestion(input: string, history: Question[], preferred?: Branch): AnswerPlan {
  const s = clean(input);
  const conversation = planConversationReviews(input, history, preferred);
  if (conversation) return conversation;
  if (action.test(s) || creative.test(s)) return null;
  if (/ربح|ارباح|هامش|كسبانين|كسبت كام|تكلفه البيع|صافي الربح|كسبنا كام|المكسب/.test(s)) return { message: 'صافي المبيعات مختلف عن الربح. أقدر أطلع المبيعات والفواتير، وتكلفة البضاعة المباعة مش متاحة لي هنا.' };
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
  const branchSales = mentionedBranch(s) !== undefined && /(?:عمل|عامل|حقق|جبنا|عملت|جابت|باع) (?:ب)?كام/.test(s) && !/موظف|دكتور|صنف|مورد|مشتريات/.test(s);
  const found = branchSales ? 'sales' : commercial(s, last) || identify(s);
  if (found==='sales' && yesterday.test(s) && /(?:نفس اليوم|نفس يوم).*الاسبوع (?:اللي |الي )?(?:فات|السابق|الماضي)/.test(s) && !/\d/.test(s)) {
    const branch = mentionedBranch(s);
    return {topic:'sales', branch:branch===undefined?preferred??null:branch,
      period:day(shift(today,-1)),comparison:day(shift(today,-8))};
  }
  if (found==='sales' && /(?:قلت|انخفض|زادت|نزلت|مقارنه).*الاسبوع (?:اللي |الي )?فات/.test(s)) {
    const startDate=shift(today,-((new Date(today).getUTCDay()+1)%7));
    if (startDate===today) return {message:'الأسبوع بدأ النهارده. مفيش يوم كامل للمقارنة لسه.'};
    return {topic:'sales',branch:mentionedBranch(s)===undefined?preferred??null:mentionedBranch(s),
      period:{startDate,endDate:shift(today,-1)},comparison:{startDate:shift(startDate,-7),endDate:shift(today,-8)}};
  }
  if (soldWords.test(s) && /صنف|الاصناف|منتج|كود |مرتجع|ربحيه|بالشيفت|شيفت|ورديه/.test(s)) {
    return { message: 'تقرير المبيعات المتصل فيه إجماليات الفرع واليوم والفواتير والدكاترة. مش متاح منه مبيعات صنف أو شيفت أو تفصيل مرتجعات البيع.' };
  }
  if (soldWords.test(s) && /نقدي|اجل|كاش|فيزا|طريقه الدفع|خصومات/.test(s)) return { message: 'المتاح من المبيعات هنا صافي البيع وعدد الفواتير ومتوسطها. تفاصيل طرق الدفع والخصومات مش متاحة في الملخص.' };
  if (found === 'returns' && /صنف|كود|مورد(?!ين)/.test(s)) return { message: 'بنود المرتجعات هنا للشهر والفرع كله. للتفصيل حسب صنف أو مورد افتح متابعة المشتريات.' };
  if (found === 'vendors' && /(?:^| )(?:ال)?مورد(?: |$)/.test(s) && !/اكبر|اكتر|اعلي|افضل|اهم|مين|كام مورد/.test(s)) {
    return { message: 'عشان أحدد مورد بعينه، اكتب «مشتريات مورد» وبعدها الكود من «أكبر الموردين».' };
  }
  if ((found === 'item' && /صنف|كود/.test(s) || found === 'vendor' && /كود/.test(s)) && !referenceCode(s)) {
    return { message: found === 'item' ? 'حدّد كود الصنف زي «مشتريات صنف ٧١٢٧٦ الشهر ده».' : 'حدّد كود المورد من «أكبر الموردين».' };
  }
  if (found === 'payables' && /مورد(?!ين)/.test(s)) return { message: 'عشان أراجع حساب مورد بعينه، اكتب «حساب المورد» وبعدها الكود من «أكبر الموردين».' };
  const picked = mentionedBranch(s);
  const timing = when(s, today);
  const follow = /^(?:و(?:ال|شكري|شامي|مبيعات|كام|عدد|عملاء|حضور|دكاتر|دليفري|استوري|مشتريات)|(?:طب|طيب) و|نفس |كمل$|ليه|الفرق|ايه السبب|باللي قبل|زادت|قلت|اكتر|اقل|هات كمان|بدل |اعرض تاني|عيد$|تاني$)|الفتره (?:دي|اللي فاتت|السابقه)|الفرع التاني/.test(s);
  const contextual = !found && (follow || picked !== undefined || timing.period || timing.error || compare.test(s));
  let topic = found || (contextual ? last?.topic : null) || (compare.test(s) && picked === null ? 'sales' : null);
  if (!found && topic === 'purchases' && timing.period) topic = 'reviewBuys';
  if (!found && explicitCompare.test(s) && topic === 'buyDays') topic = 'reviewBuys';
  if (!found && explicitCompare.test(s) && topic === 'trend') topic = 'sales';
  if (!topic) {
    if ((picked !== undefined || timing.period) && !last) return { message: 'تقصد مبيعات ولا حضور ولا مشتريات؟ اكتب مثلًا «مبيعات شكري امبارح».' };
    return null;
  }
  if (timing.error) return { message: timing.error };
  const drill = ['trend', 'buyDays', 'vendors', 'vendor', 'trade', 'payable'].includes(topic) || (topic === 'payables' && last && purchaseTopics.includes(last.topic)) || /^(?:طب |طيب )?(?:وال|و |كام فاتوره|متوسط الفاتوره|نسبه|كام كاش|كام نقدي|كام اجل|كاش|اجل|مين|وايه|والاجل|النقدي|تفاصيل|نفس)/.test(s);
  const useLast = last && (contextual || follow || drill || /نفس الفتره|نفس الفرع|نفس المده|نفس اليوم/.test(s));
  let branch = picked !== undefined ? picked : useLast ? last.branch : preferred ?? null;
  if (/الفرع التاني/.test(s)) {
    if (!last?.branch) return { message: 'تقصد شكري ولا الشامي؟' };
    branch = last.branch === branches[0] ? branches[1] : branches[0];
  }
  const sales = calendarReports.includes(topic);
  const supportsCompare = ['sales', 'buyers', 'reviewBuys', 'vendors', 'vendor'].includes(topic);
  const compared = topic === 'trade' ? false : purchaseTopics.includes(topic) || topic === 'trend'
    ? explicitCompare.test(s) || /ليه|السبب|فرق/.test(s) : compare.test(s);
  const otherBranch = !found && last?.branch && picked && last.branch !== picked && /قارن|مقارن|مقابل|الفرق/.test(s);
  const split = (otherBranch || picked === null && (compared || /كل فرع|فرع بفرع|انهي فرع|اي فرع/.test(s)))
    && !timing.against && !/السابقه|اللي قبل|الفتره اللي فاتت/.test(s);
  let period: Period | null = null;
  let comparison: Question['comparison'] = null;
  if (sales) {
    const past = useLast && last.period && calendarReports.includes(last.topic) ? last.period : null;
    period = timing.period || past || (purchaseTopics.includes(topic) ? calendarMonth(monthStart(today), today) : currentCycle(today));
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
    if (!supportsCompare && comparison && (topic !== 'trade' || timing.against) && /قارن|مقارن|مقابل/.test(s)) return { message: 'التفصيل ده متاح لفترة واحدة. حدّد الفترة أو اطلب مقارنة إجماليات المبيعات أو المشتريات.' };
    if (!supportsCompare) comparison = null;
    if (topic === 'trade' && timing.against) return { message: 'أقدر أقارن المبيعات بالمشتريات لنفس الفترة. اكتب تاريخ البداية والنهاية لفترة واحدة.' };
    if (comparison && comparison !== 'branches' && comparison.startDate === period.startDate && comparison.endDate === period.endDate) {
      return { message: 'الفترتان متطابقتان. اكتب فترتين مختلفتين أو «قارن بالفترة السابقة».' };
    }
  } else if (topic === 'returns' || topic === 'item') {
    const month = timing.period || (useLast && (!found || /نفس الفتره|نفس الشهر/.test(s)) && last.period ? last.period : calendarMonth(monthStart(today), today));
    const full = calendarMonth(monthStart(month.startDate), today);
    if (month.startDate !== full.startDate || month.endDate !== full.endDate || timing.against || explicitCompare.test(s)) {
      return { message: 'بنود الأصناف والمرتجعات بتتقرأ لشهر ميلادي واحد. حدّد شهر زي «مرتجعات ديسمبر» أو «مشتريات صنف ٧١٢٧٦ الشهر ده».' };
    }
    period = full;
  } else if (topic === 'buyIssues') {
    period = day(shift(today, -1));
    if (timing.period && (timing.period.startDate !== period.startDate || timing.period.endDate !== period.endDate)) return { message: 'مراجعة مشاكل فواتير الشراء متاحة لأمس فقط، من ٩ الصبح إلى ٩ الصبح.' };
  } else if (topic === 'payables' || topic === 'payable') {
    if (timing.against || timing.period && (timing.period.startDate !== today || timing.period.endDate !== today)) return { message: 'أرصدة الموردين معروضة حسب آخر تسوية حالية فقط. اسألني «علينا كام للموردين؟».' };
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
  if (topic === 'conversationReviews' && (!period || !conversationCyclePeriod(period, today))) return { message: 'تقييم المحادثات هنا لدورة ٢٦ إلى ٢٥ كاملة أو الدورة الحالية لحد الآن.' };
  if (topic === 'buyers' && !timing.period && !useLast && picked === undefined && !/اشتري|اشتروا|اشترو|مشتر|فريد|كام|عدد/.test(s)) {
    return { topic: 'customers', branch: null, period: null, comparison: null };
  }
  return { topic, branch, period, comparison };
}
