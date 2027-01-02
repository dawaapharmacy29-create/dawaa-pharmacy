import type { Table } from './youssefLookup';
import { loadSalesAnalyticsSummary } from '@/lib/salesAnalyticsSummaryService';
import { loadLiberation, libTotals } from '@/lib/inventory/liberation';
import { loadCampaignAdminState } from '@/lib/campaignStories';
import { getAttendanceDashboardDailySummary } from '@/lib/attendance/attendanceOperationsService';
import { supabase } from '@/lib/supabase';
import { normalizeBranchName } from '@/lib/branch';
import { branches as operatingBranches, subjects, cairoToday, periodDays, periodLabel, conversationCyclePeriod, uneven, type Clarification, type Question } from './youssefConversation';

type PurchaseRow = {
  branch?: string | null;
  invoice_count?: number | string | null;
  gross_purchases?: number | string | null;
  approved_returns?: number | string | null;
  net_purchases?: number | string | null;
  avg_invoice_value?: number | string | null;
};

function count(value: unknown) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return 'غير متاح';
  return Number(value).toLocaleString('ar-EG', { maximumFractionDigits: 2 });
}

function money(value: unknown) {
  const amount = count(value);
  return amount === 'غير متاح' ? amount : amount + ' ج.م';
}

function change(now: number, prior: number) {
  if (prior <= 0) return 'لا يوجد أساس موجب لحساب النسبة';
  return count((now - prior) * 100 / prior) + '٪';
}

type Indicators = { netSales: number; invoicesCount: number; avgInvoice: number; uniqueCustomers: number };

export type Explanation = Record<Clarification, string>;

const meanings: Record<Question['topic'], [string, string]> = {
  trend: ['الترتيب بيحسب الأيام المكتملة اللي فيها فواتير فقط. متوسط اليوم مختلف عن متوسط الفاتورة.', 'قارن عدد الفواتير ومتوسط الفاتورة في أقوى وأضعف يوم بعد مراجعة رفع الملفات.'],
  reviewBuys: ['ده صافي النقدي والآجل حسب فواتير الفترة بعد الاستبعادات. الآجل مش بالضرورة مستحق حاليًا.', 'راجع «أكبر الموردين» ثم «علينا كام للموردين؟» لتحديد الالتزامات.'],
  buyDays: ['اليوم بيتحدد بتاريخ فاتورة الشراء. أيام بلا فواتير مش محسوبة كصفر في المتوسط.', 'طابق الأيام الأعلى مع الطلبيات ومواعيد التوريد.'],
  vendors: ['الترتيب بصافي مشتريات كل كود مورد داخل الفترة والفرع، مش برصيد المديونية.', 'اكتب «مشتريات مورد» وبعدها كود من القائمة لتفصيل النقدي والآجل.'],
  vendor: ['التفصيل مقصور على كود المورد المطلوب والفترة المحددة.', 'راجع النقدي والآجل وآخر تاريخ توريد.'],
  payable: ['الرصيد مبني على فواتير الآجل والتسويات والمدفوعات للمورد ده حسب آخر تحديث.', 'راجع تاريخ الاستحقاق وآخر دفعة قبل قرار السداد.'],
  payables: ['المتأخر والمستحق قريبًا جزء من المبالغ اللي علينا. الأرصدة لصالحنا معروضة لوحدها.', 'راجع المدفوعات وربطها بالفواتير قبل اعتماد سداد.'],
  buyIssues: ['اليوم التشغيلي للمراجعة بيبدأ ٩ صباحًا وينتهي ٩ صباح اليوم التالي. ممكن يختلف عن فواتير اليوم الميلادي.', 'راجع الفواتير المعلقة واللي عليها مشاكل من المراجعة اليومية.'],
  returns: ['الكميات المرتجعة مسجلة على بنود الشراء. قيمتها بسعر الشراء تقديرية ومش دليل إن المورد سددها.', 'طابق إشعارات الخصم مع المورد قبل اعتبار القيمة مستردة.'],
  item: ['دي بنود الشراء المطابقة لكود الصنف في أول صفحة من نتائج الشهر، مش جرد ولا تقرير مبيعات.', 'طابق سعر الشراء والكمية والبونص مع الفاتورة.'],
  trade: ['النسبة بتحسب صافي الشراء مقسوم على صافي المبيعات لنفس الفترة. ده مش هامش الربح.', 'راجع حركة المخزون وشروط دفع الموردين قبل تغيير خطة الشراء.'],
  buyers: ['العميل الفريد بيتحسب مرة واحدة في الفترة حتى لو اشترى أكتر من مرة. مجموع الفرعين ممكن يكون أكبر من الإجمالي لو عميل اشترى في الاتنين.', 'قارن بعدد أيام متساوٍ قبل تقييم نمو عدد المشترين.'],
  sales: ['صافي المبيعات هو قيمة البيع في التقرير. متوسط الفاتورة بيوضح قيمة الفاتورة الواحدة في المتوسط. الربح محتاج بيانات التكلفة كمان.', 'راجع عدد الفواتير ومتوسطها كل واحد لوحده.'],
  customers: ['التصنيف الحالي للفرعين بيخص حالة العملاء. فرق عدد المشترين بين فترتين ما يحددش لوحده مين انقطع أو رجع.', 'ابدأ بمراجعة متابعات العملاء المعرّضين للتوقف في شاشة العملاء.'],
  conversationReviews: ['العدد المكتمل حسب قاعدة التقييم الشهري للمحادثات اللي تعامل معاها كل دكتور بنفسه. البشري جزء من العدد المكتمل، والمنتظر مراجعة سريرية منفصل.', 'راجع أصحاب العينات القليلة والحالات المنتظرة من التقييم الشهري. العدد وحده مش مقياس الجودة.'],
  doctors: ['الترتيب حسب صافي المبيعات المسندة لكل دكتور. عدد الساعات والشيفتات والتقييم المعتمد عوامل منفصلة.', 'قارن شيفتات متشابهة وراجع ربط الأسماء قبل تقييم الأداء.'],
  attendance: ['البصمة الناقصة محتاجة مراجعة قبل اعتبارها غياب. خروج الشيفت الليلي ممكن يظهر في اليوم التالي.', 'طابق بداية الشيفت ونهايته مع البصمتين وراجع الحالات المعلّقة.'],
  stories: ['تأكيد النشر معناه إن الدفعة اتعلّمت منشورة على الموقع. مشاهدات واتساب وحجم الطلبات محتاجين قياس مستقل.', 'راجع الدفعات اللي موعدها فات والأصناف المخفية قبل تجهيز عرض جديد.'],
  purchases: ['الأرقام لدورة المشتريات الحالية. المرتجعات المعتمدة بتقلل صافي الشراء. صافي الشراء لوحده ما يقيسش الربح.', 'طابق الفواتير والمرتجعات المعتمدة مع الدورة والفرع.'],
  stock: ['قيمة المخزون بتوضح رأس المال المرتبط بالأصناف حسب آخر ملف. قيمة المخاطرة تقدير وليست خسارة مؤكدة.', 'تأكد من تاريخ آخر ملف وراجع الأعلى مخاطرة أولًا.'],
  dead: ['الراكد وبطيء الحركة تصنيفين مختلفين. القيمة المعروضة مرتبطة برصيد آخر ملف، مش خسارة نهائية.', 'ابدأ بأكبر قيمة راكدة وقارن حركة الصنف في الفرع التاني.'],
  expiry: ['قريب الانتهاء لسه له مدة صلاحية. المبلغ المعرّض للخطر تقدير للكمية المهددة حسب التحليل.', 'طابق التشغيلات والتواريخ الفعلية وراجع آخر موعد للمرتجع مع المورد.'],
  delivery: ['التسليمات تخص أمس، بينما المعلّق بيعكس وضع الطلبات وقت المزامنة. بعض الطلبات ممكن تكون من أيام أقدم.', 'راجع آخر مزامنة والطلبات العالقة قبل إعادة إسناد أي طلب.'],
  review: ['القائمة بتعرض أهم البنود المفتوحة من الأجزاء المتاحة. البند اللي عليه مشكلة مسجلة ممكن يكون اتراجع ولسه محتاج حل.', 'افتح أول بند معلّق وراجع مصدره قبل اتخاذ قرار.'],
};

function simpleExplanation(q: Question, answer: string): Explanation {
  const [meaning, next] = meanings[q.topic];
  const lines = answer.split('\n');
  const summary = lines.filter((line, i) => i < 2 || /التغطيه|التغطية|غير متاحة لعدم|اليوم الحالي|النهارده لسه|أيام بلا بيانات|ما تخصمهاش|مش إجمالي|^نسبة الشراء|^أعلى يوم|^أقل يوم|^الفترة المطلوبة|^المدتين|^مقابل |^مقارنة الفرعين|مقدرش أحكم/.test(line)).join('\n');
  if (/(?:^|\n)(?:مفيش|مش لاقي|مراجعة فواتير المشتريات هنا لآخر)/.test(answer)) {
    return { short: answer, explain: answer + '\nالبيانات دي لا تكفي للحكم على الأداء.', next: 'راجع رفع البيانات والفترة والفرع قبل تكرار الاستعلام.' };
  }
  return { short: summary, explain: summary + '\n' + meaning, next: summary + '\n' + next };
}

function explainMetrics(q: Question, a: Indicators, b?: Indicators): Explanation {
  const buyers = q.topic === 'buyers';
  const cross = q.comparison === 'branches';
  const other = q.comparison && q.comparison !== 'branches' ? q.comparison : null;
  const title = (q.branch || 'الفرعين') + ' · ' + periodLabel(q.period);
  const first = cross ? 'شكري' : 'الفترة المطلوبة';
  const second = cross ? 'الشامي' : 'فترة المقارنة';
  const n = (k: Indicators) => buyers ? k.uniqueCustomers : k.netSales;
  const unit = (v: number) => buyers ? count(v) + ' عميل' : money(v);
  const [meaning, suggestion] = meanings[q.topic];
  const partial = [q.period.endDate, other?.endDate].includes(cairoToday());
  const caveat = partial ? 'اليوم الحالي لسه ما اكتملش.' : '';
  if (!b) {
    const missing = q.comparison ? 'الطرف التاني مش متاح، فمقدرش أحكم على الفرق.' : 'محتاجين فترة تانية عشان نقيس التغيّر.';
    const summary = title + '\n' + (buyers ? 'اشترى ' : 'صافي المبيعات ') + unit(n(a)) + ' في ' + count(a.invoicesCount) + ' فاتورة.';
    return { short: [summary, caveat].filter(Boolean).join('\n'), explain: [summary, meaning, missing, caveat].filter(Boolean).join('\n'),
      next: q.comparison ? 'راجع اكتمال رفع فواتير الطرفين الأول.' : 'اكتب «قارن بالفترة السابقة» للمقارنة بنفس عدد الأيام.' };
  }
  const different = uneven(q);
  const delta = n(a) - n(b);
  const direction = delta === 0 ? 'الرقمان متساويان.' : first + (delta > 0 ? ' أعلى من ' : ' أقل من ') + second + ' بـ' + unit(Math.abs(delta)) + '.';
  const percent = n(b) > 0 ? 'فرق ' + unit(Math.abs(delta)) + ' على أساس ' + unit(n(b)) + '، يعني ' + change(n(a), n(b)) + '.' : 'مينفعش أحسب نسبة تغير على أساس صفر أو سالب.';
  const periods = other ? periodLabel(q.period) + ' (' + count(periodDays(q.period)) + ' يوم) مقابل ' + periodLabel(other) + ' (' + count(periodDays(other)) + ' يوم).' : title;
  const warning = different ? 'عدد الأيام مختلف. طول الفترة ممكن يغيّر الإجمالي، فمينفعش نحكم على تحسّن الأداء من الفرق ده وحده.' : '';
  const short = [cross ? periods : title + ' مقابل ' + periodLabel(other), direction, warning, caveat].filter(Boolean).join('\n');
  let reason = buyers
    ? 'لو نفس العميل اشترى ٣ مرات بيتحسب مرة واحدة في كل فترة. فرق العدد ما يوضحش كام عميل جديد أو كام واحد رجع أو توقف.'
    : 'عدد الفواتير ' + count(a.invoicesCount) + ' مقابل ' + count(b.invoicesCount) + '، ومتوسط الفاتورة ' + money(a.avgInvoice) + ' مقابل ' + money(b.avgInvoice) + '.';
  if (buyers && cross) reason = 'نفس العميل ممكن يتحسب مرة في شكري ومرة في الشامي. فرق العدد بين الفرعين ما يبيّنش كام عميل جديد.';
  if (buyers && !cross && different) reason += 'وعشان العميل ممكن يشتري في أكتر من يوم، قسمة عدد العملاء الفريدين على الأيام مش هتدينا عدد العملاء الفريدين لكل يوم.';
  const next = other && (different || partial)
    ? 'اكتب «قارن نفس عدد الأيام» عشان أرجع للفواتير من بداية كل فترة وأحسب الأيام المكتملة بس.'
    : buyers ? 'راجع العملاء اللي اشتروا في الفترتين واللي ظهروا في واحدة بس قبل ما تنسب الفرق لحملة أو لتوقف عملاء.'
    : a.invoicesCount < b.invoicesCount ? 'راجع الطلبات اللي ما اكتملتش والشيفتات الأقل في عدد الفواتير.' : a.avgInvoice < b.avgInvoice ? 'راجع نواقص الأصناف ومزيج المبيعات لتفسير انخفاض المتوسط.' : suggestion;
  return {
    short, next,
    explain: [cross ? periods : (q.branch || 'الفرعين') + ' · ' + periods,
      first + ' ' + unit(n(a)) + '، و' + second + ' ' + unit(n(b)) + '.', direction, percent, reason, warning, caveat, next].filter(Boolean).join('\n'),
  };
}

// يوم خلص لكن آخر رفع لفواتيره كان في نفس اليوم. من غير التنبيه الرقم بيبان كأن المبيعات وقعت.
async function incompleteUpload(end: string, branch: string | null): Promise<string[]> {
  try {
    const { salesUploadState } = await import('./youssefWorkspaceStore');
    const late = (await salesUploadState(end)).filter(x => !x.complete && (!branch || x.branch === branch));
    return late.length ? ['⚠️ فواتير يوم ' + end + ' غالبًا ناقصة في ' + late.map(x => x.branch).join(' و')
      + '. ' + (late.every(x => !x.uploaded_at) ? 'مفيش فواتير مرفوعة لليوم ده.' : 'آخر رفع كان في نفس اليوم.')
      + ' ارفع باقي اليوم قبل ما تحكم على الرقم.'] : [];
  } catch {
    return ['ماقدرتش أتأكد إن فواتير يوم ' + end + ' مرفوعة كاملة.'];
  }
}

function comparison(a: Indicators, b: Indicators, buyers: boolean, across: boolean) {
  const first = across ? 'شكري' : 'الفترة المطلوبة';
  const second = across ? 'الشامي' : 'فترة المقارنة';
  const delta = buyers ? a.uniqueCustomers - b.uniqueCustomers : a.netSales - b.netSales;
  const amount = buyers ? count(Math.abs(delta)) + ' عميل' : money(Math.abs(delta));
  const direction = delta === 0 ? 'القيمتان متساويتان' : first + (delta > 0 ? ' أعلى من ' : ' أقل من ') + second + ' بـ ' + amount;
  const notice = buyers
    ? 'العملاء الفريدون بيتحسبوا لكل نطاق لوحده. نفس العميل ممكن يكون اشترى في الاتنين.'
    : 'عدد الفواتير ' + change(a.invoicesCount, b.invoicesCount) + '، ومتوسط الفاتورة ' + change(a.avgInvoice, b.avgInvoice) + '.';
  const advice = a.invoicesCount < b.invoicesCount && a.avgInvoice >= b.avgInvoice
    ? 'ابدأ بمراجعة عدد الطلبات اللي اكتملت ومتابعات العملاء، لأن عدد الفواتير أقل رغم إن المتوسط مش أقل.'
    : a.avgInvoice < b.avgInvoice && a.invoicesCount >= b.invoicesCount
      ? 'راجع توفر الأصناف المطلوبة ومزيج المبيعات. متوسط الفاتورة أقل رغم إن عدد الفواتير مش أقل.'
      : a.avgInvoice < b.avgInvoice && a.invoicesCount < b.invoicesCount
        ? 'راجع الطلبات غير المكتملة ونواقص المخزون، لأن عدد الفواتير ومتوسطها أقل.'
        : 'راجع توزيع الفواتير على الشيفتات قبل ما تعمّم النتيجة.';
  return [
    direction + ' · التغير ' + (buyers ? change(a.uniqueCustomers, b.uniqueCustomers) : change(a.netSales, b.netSales)),
    notice,
    buyers ? 'الفرق في العدد لوحده ما يحددش مين توقف عن الشراء.' : 'اقتراحي — ' + advice,
  ].join('\n');
}

async function daily(q: Question) {
  const { loadGmDailyReview, withOperationalReviewTasks, GM_REVIEW_LABELS } = await import('@/lib/gmDailyReview');
  const review = await loadGmDailyReview();
  if (!review?.items?.length || review.day !== cairoToday()) throw new Error('Review unavailable');
  if (q.topic === 'delivery') {
    const entry = review.items.find(item => item.key === 'delivery');
    const detail = entry?.detail as { branches?: Record<string, unknown>[]; synced_at?: string };
    if (!detail?.branches?.length || review.yesterday !== q.period?.startDate) throw new Error('Delivery unavailable');
    const rows = detail.branches.filter(r => !q.branch || normalizeBranchName(r.branch) === q.branch);
    if (!rows.length) throw new Error('Delivery branch unavailable');
    const synced = Date.parse(detail.synced_at || '');
    const syncLine = !Number.isFinite(synced) ? 'وقت المزامنة غير متاح.'
      : 'آخر مزامنة ' + new Date(synced).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }) +
        (Date.now() - synced > 3600000 ? ' — راجع حداثة البيانات.' : '');
    return [
      'الدليفري · تسليمات ' + review.yesterday + ' والمعلّق وقت المراجعة',
      ...rows.map(r => '• ' + normalizeBranchName(r.branch) + ' — تم تسليم ' + count(r.delivered) +
        '، فشل ' + count(r.failed) + '، طلبات عالقة من قبل اليوم ' + count(r.stuck) + '، مشاوير تنتظر الاعتماد ' + count(r.pending_errands)),
      syncLine,
      ...(rows.some(r => Number(r.stuck) > 0) ? ['ابدأ بالطلبات العالقة وتحقق من حالة التسليم قبل إعادة التوجيه.'] : []),
    ].join('\n');
  }
  const result = await withOperationalReviewTasks(review);
  const pending = result.items.filter(i => !i.info && (!i.done || i.state === 'issue')).sort((a,b)=>Number(b.state==='issue')-Number(a.state==='issue'));
  const missing = ['held_invoices', 'owner_samples', 'decisions'].some(key => !result.items.some(i => i.key === key));
  return [
    'صباح الخير يا دكتور',
    'مراجعة الفرعين · ' + result.day + ' — تمّت مراجعة ' + count(result.done) + ' من ' + count(result.total) + ' بند متاح.',
    ...(pending.length ? pending.slice(0, 5).map((i, index) => {
      const label = GM_REVIEW_LABELS[i.key];
      return (index === 0 ? 'ابدأ هنا — ' : '• ') + label.title + (i.state === 'issue' ? ' (مشكلة مسجّلة)' : '') + ' · ' + label.question;
    }) : ['مفيش بنود مفتوحة ظاهرة في الجزء المتاح.']),
    ...(missing ? ['جزء من بنود قرارات الإدارة غير متاح.'] : []),
  ].join('\n');
}

export async function answerYoussefReadRequest(q: Question, code = '', input='') {
  let table: Table | undefined;
  const source=()=>'المصدر · '+subjects[q.topic][0]+' · قراءة '+new Date().toLocaleString('ar-EG',{timeZone:'Africa/Cairo'});
  if(q.topic==='attendance' && /تأخر|تاخر|متأخر|متاخر|تأخير|تاخير/.test(input)){
    const {getAttendanceDailyCommand}=await import('./attendance/attendanceOperationsService');
    if (!q.period || q.period.startDate !== q.period.endDate) {
      const text = 'حدّد يوم واحد لمراجعة التأخير حسب تصنيف مركز الحضور.';
      return { text, table, source: source(), details: simpleExplanation(q, text) };
    }
    const day = q.period.startDate;
    const records = await getAttendanceDailyCommand(day, q.branch);
    const scoped = records.filter(r => r.work_date === day &&
      (!q.branch || normalizeBranchName(r.branch) === q.branch));
    if (!scoped.length || scoped.some(r => typeof r.attendance_status !== 'string' || !r.attendance_status.trim()))
      throw Error('Attendance status unavailable');
    // The attendance command applies the official grace, exception and sync policies.
    // Minutes alone can be positive even when the employee is on time.
    const rows = scoped.filter(r => r.attendance_status === 'late' || r.attendance_status === 'very_late');
    if (rows.some(r => typeof r.late_minutes !== 'number' || !Number.isFinite(r.late_minutes) || r.late_minutes < 0))
      throw Error('Late minutes unavailable');
    table={headers:['الاسم','الفرع','دقائق التأخير','استثناء معتمد'],rows:rows.slice(0,40).map(r=>[String(r.staff_name||'غير متاح'),String(r.branch||'غير متاح'),Number(r.late_minutes),String(r.approved_exception_type||'—')]),metric:2};
    const text='مراجعة التأخير · '+(q.branch||'الفرعين')+' · '+q.period.startDate+'\n'+(rows.length?'عدد المتأخرين حسب مركز الحضور '+count(rows.length)+(rows.length>40?' · أول ٤٠ سجل':'')+'، راجع الاستثناءات قبل أي إجراء.':'مفيش تأخير ظاهر في السجلات المتاحة. راجع البصمات الناقصة.');
    return {text,table,source:source(),details:simpleExplanation(q,text)};
  }
  if(q.topic==='buyIssues' && /صغير/.test(input)){
    const { smallInvoices } = await import('./youssefSmallInvoices');
    const result = await smallInvoices(q.period, q.branch);
    const audit = await readReport(q, code, () => {}, () => {});
    const text = audit + '\n' + result.text;
    table = result.table;
    return {text,table,source:source(),details:simpleExplanation(q,text)};
  }
  let details: Explanation | undefined;
  const text = await readReport(q, code, value => { details = value; },data=>{table=data});
  return { text, table, source:source(), details: details || simpleExplanation(q, text) };
}

async function readReport(q: Question, code: string, explain: (details: Explanation) => void, grid:(table:Table)=>void): Promise<string> {
  const { topic, branch, period, comparison: against } = q;
  const branchLabel = branch || 'الفرعين';
  if (topic === 'conversationReviews') {
    if (!period || against || !conversationCyclePeriod(period, cairoToday())) throw Error('Conversation cycle unavailable');
    const [{ loadOwnConversations }, { readStaffDirectory, canonicalActiveStaff }, { canonicalStaffRole }] = await Promise.all([
      import('@/lib/evaluationLab/loadCycleEvidence'),
      import('@/lib/readModels/staffDirectoryReadModel'),
      import('@/lib/staff/staffRoleCapabilities'),
    ]);
    const [scores, directory] = await Promise.all([loadOwnConversations({ start: period.startDate }), readStaffDirectory({ requireComplete: true })]);
    if (scores == null) throw Error('Conversation scores unavailable');
    const doctors = canonicalActiveStaff(directory).filter(r =>
      (canonicalStaffRole(r.role) === 'doctor' || canonicalStaffRole(r.type) === 'doctor') &&
      operatingBranches.some(b => b === r.branch) && (!branch || r.branch === branch));
    if (!doctors.length) return 'مفيش دكاترة نشطين مرتبطين بالفرع في دليل الموظفين. راجع الدليل.';
    const byId = new Map(scores.map(r => [r.staffId, r]));
    const rows = doctors.map(r => {
      const score = byId.get(r.id!);
      return { name: r.name!, branch: r.branch!, reviews: score?.reviews ?? 0, human: score?.human ?? 0,
        awaiting: score?.awaiting ?? 0, average: score?.average ?? null };
    }).sort((a, b) => b.reviews - a.reviews || a.name.localeCompare(b.name, 'ar'));
    grid({ headers: ['الدكتور','الفرع الحالي','مكتمل','منهم بشري','بانتظار مراجعة','متوسط الدرجة'], rows: rows.map(r =>
      [r.name, r.branch, r.reviews, r.human, r.awaiting, r.average ?? '—']), metric: 2 });
    return ['تقييم محادثات الدكاترة · ' + branchLabel + ' · ' + periodLabel(period),
      'إجمالي المكتمل ' + count(rows.reduce((a,r)=>a+r.reviews,0)) + ' · بانتظار مراجعة ' + count(rows.reduce((a,r)=>a+r.awaiting,0)),
      ...rows.map(r => '• ' + r.name + ' — ' + count(r.reviews) + ' مكتمل، ' + count(r.awaiting) + ' منتظر'),
      'حسب مصدر التقييم الشهري وتوزيع الدكاترة النشطين الحالي، مش مكان كل محادثة. المراجعات البشرية داخلة في المكتمل. الدورة الحالية حسب ما تسجّل حتى الآن.'].join('\n');
  }
  if (topic === 'review' || topic === 'delivery') return daily(q);
  if (['trend', 'reviewBuys', 'buyDays', 'vendors', 'vendor', 'payables', 'payable', 'buyIssues', 'returns', 'item', 'trade'].includes(topic)) {
    const { readCommercial } = await import('./youssefCommercial');
    return readCommercial(q, code);
  }
  if (topic === 'sales' || topic === 'customers' || topic === 'buyers' || topic === 'doctors') {
    const includeCustomerCards = topic === 'customers';
    const filter = { ...(period || { startDate: cairoToday(), endDate: cairoToday() }), ...(branch ? { branch } : {}) };
    const current = await loadSalesAnalyticsSummary(filter, true, { includeCustomerCards });
    if (current.errorsBySection.sales) throw new Error('Sales unavailable');
    if (topic === 'customers') {
      const cards = current.customerCards;
      if (current.errorsBySection.customerCards) throw new Error('Customer segments unavailable');
      return [
        'تصنيفات العملاء الحالية للفرعين معًا. المصدر لا يقسّم التصنيفات حسب الفرع أو الفترة.',
        '• عملاء مهمون ' + count(cards.important),
        '• توقفوا عن الشراء ' + count(cards.stopped),
        '• معرضون للتوقف ' + count(cards.threatened),
        '• سجلات بلا رقم صالح ' + count(cards.invalidPhone),
      ].join('\n');
    }
    if (!period || current.errorsBySection.staffIdentity && topic === 'doctors') throw new Error('Identity unavailable');
    const label = branchLabel + ' · ' + periodLabel(period);
    if (!current.sourceHealth.some(source => source.status === 'ready')) {
      return 'مفيش فواتير متاحة في ' + label + '. راجع رفع البيانات قبل اعتبار المبيعات صفر.';
    }
    if (topic === 'doctors') {
      const available = current.doctorRows.filter(row => !branch || normalizeBranchName(row.branch) === branch);
      const rows = available.slice(0, 5);
      if(available.length) grid({headers:['الدكتور','الفرع','الصافي','الفواتير','متوسط الفاتورة','الهوية'],rows:available.map(r=>[r.doctor,r.branch||'غير محدد',r.netSales,r.invoicesCount,r.avgInvoice,r.staffId&&!r.duplicateWarning?'مربوط':'راجع الاسم']),metric:2});
      if (!rows.length) return 'مش لاقي مبيعات مرتبطة بدكاترة في ' + label;
      const linked=available.filter(r=>r.staffId&&!r.duplicateWarning&&Number.isFinite(r.netSales)&&r.invoicesCount>0);
      const low=linked.at(-1);
      const signal=linked.length>1&&low.netSales<linked[0].netSales?'للمراجعة · '+low.doctor+' أقل صافي بين الأسماء المرتبطة الظاهرة. قارن ساعات العمل وعدد الفواتير ومتوسطها قبل تقييم الأداء.':'صافي البيع وحده مش كفاية لتقييم الموظف.';
      return ['أعلى مبيعات الدكاترة · ' + label, ...rows.map((row, i) =>
        count(i + 1) + '. ' + row.doctor + ' — ' + money(row.netSales) + ' من ' + count(row.invoicesCount) + ' فاتورة'
        + (row.duplicateWarning ? ' · راجع ربط الاسم' : '')),signal].join('\n');
    }
    const buyers = topic === 'buyers';
    const format = (k: Indicators) => buyers ? count(k.uniqueCustomers) + ' عميل فريد'
      : 'صافي ' + money(k.netSales) + ' · ' + count(k.invoicesCount) + ' فاتورة · متوسط ' + money(k.avgInvoice);
    const k = current.kpis;
    const metrics:Table={headers:['النطاق','صافي البيع','الفواتير','المتوسط','عملاء'],rows:[],metric:buyers?4:1};
    const add=(name:string,x:Indicators)=>metrics.rows.push([name,...[x.netSales,x.invoicesCount,x.avgInvoice,x.uniqueCustomers].map(v=>Number.isFinite(v)?v:'غير متاح')]);
    add(label,k);
    grid(metrics);
    explain(explainMetrics(q, k));
    const lines = [(buyers ? 'العملاء اللي اشتروا في ' : 'مبيعات ') + label, format(k)];
    if (!buyers) lines.push('العملاء الفريدون ' + count(k.uniqueCustomers));
    if (!branch) {
      const [a, b] = operatingBranches.map(name => {
        const rows = current.branchRows.filter(row => normalizeBranchName(row.branch) === name);
        const row = rows.length === 1 && rows[0].invoicesCount > 0 ? rows[0] : null;
        lines.push('• ' + name + ' — ' + (row ? format(row) : 'غير متاح'));
        if(row)add(name,row);
        return row;
      });
      if (against === 'branches' && a && b) explain(explainMetrics(q, a, b));
      if (against === 'branches') lines.push(a && b ? comparison(a, b, buyers, true) : 'محتاج فواتير للفرعين عشان أقارن.');
    }
    if (against && against !== 'branches') {
      try {
        const prior = await loadSalesAnalyticsSummary({ ...against, ...(branch ? { branch } : {}) }, true, { includeCustomerCards: false });
        if (prior.errorsBySection.sales || !prior.sourceHealth.some(source => source.status === 'ready')) throw new Error('Comparison unavailable');
        add(periodLabel(against),prior.kpis);
        explain(explainMetrics(q, k, prior.kpis));
        lines.push('مقابل ' + periodLabel(against) + ' — ' + format(prior.kpis), comparison(k, prior.kpis, buyers, false));
        if (uneven(q)) {
          lines.push('المدة ' + count(periodDays(period)) + ' يوم مقابل ' + count(periodDays(against)) + ' يوم. لو عايز مقارنة متساوية اكتب «قارن نفس عدد الأيام».');
        }
      } catch {
        lines.push('المقارنة مع ' + periodLabel(against) + ' غير متاحة حاليًا.');
      }
    }
    if (period.endDate === cairoToday()) lines.push('اليوم لسه ما خلصش. الأرقام حسب الفواتير المرفوعة لحد دلوقتي.');
    else lines.push(...await incompleteUpload(period.endDate, branch));
    return lines.join('\n');
  }

  if (topic === 'attendance') {
    const date = period.startDate;
    const summary = await getAttendanceDashboardDailySummary(date, branch);
    return [
      `ملخص الحضور في ${branchLabel} ليوم ${date}:`,
      `• عدد الموظفين في النطاق: ${summary.staff == null ? 'غير متاح' : count(summary.staff)}`,
      `• في الموعد أو على رأس العمل: ${summary.on_time == null ? 'غير متاح' : count(summary.on_time)}`,
      `• متأخرون: ${summary.late == null ? 'غير متاح' : count(summary.late)}`,
      `• غياب أو بصمة ناقصة: ${summary.missing == null ? 'غير متاح' : count(summary.missing)}`,
      `• حالات تحتاج مراجعة: ${summary.issues == null ? 'غير متاح' : count(summary.issues)}`,
      'ده ملخص يومي؛ تسجيل أو تصحيح بصمة يتم من شاشة الحضور الرسمية.',
    ].join('\n');
  }

  if (topic === 'purchases') {
    const { data, error } = await supabase.rpc('get_purchase_cycle_report_v2', { p_default_cycle_day: 1 });
    if (error) throw new Error('تعذّر تحميل تقرير المشتريات.');
    const rows = (Array.isArray(data) ? data : []) as PurchaseRow[];
    const visible = rows.filter((row) => !branch || normalizeBranchName(row.branch) === branch);
    if (!visible.length) return `مفيش بيانات مشتريات متاحة لـ${branchLabel} في الدورة المعروضة.`;
    return [
      `المشتريات في ${branchLabel} حسب دورة المشتريات الحالية:`,
      ...visible.map((row) => `• ${row.branch || branchLabel}: صافي ${money(row.net_purchases)}، إجمالي ${money(row.gross_purchases)}، مرتجعات ${money(row.approved_returns)}، ${count(row.invoice_count)} فاتورة`),
    ].join('\n');
  }

  if (topic === 'stock' || topic === 'dead' || topic === 'expiry') {
    const data = await loadLiberation(branch);
    if (data.empty) return `مفيش ملف مخزون متاح للتحليل لـ${branchLabel}.`;
    const totals = libTotals(data);
    const topNear = data.near_expiry.slice().sort((a, b) => b.risk_value - a.risk_value).slice(0, 3);
    const topDead = data.dead.slice().sort((a, b) => b.value - a.value).slice(0, 3);
    const lines = [`ملخص المخزون في ${branchLabel}، آخر ملف مرفوع ${data.upload.day || 'تاريخه غير متاح'}:`];
    if (topic === 'dead') {
      lines.push(`• قيمة الراكد: ${money(totals.dead)}؛ بطيء الحركة: ${money(totals.slow)}`);
      lines.push(...topDead.map((row) => `• ${row.name || row.code}: ${money(row.value)} — ${row.branch}`));
    } else if (topic === 'expiry') {
      lines.push(`• أصناف قريبة الانتهاء حسب القائمة: ${count(data.totals?.near_rows ?? data.near_expiry.length)}؛ قيمة المخاطرة: ${money(totals.nearRisk)}`);
      lines.push(`• منتهي على الرف: ${money(totals.expiredShelf)}؛ في مخزن الإكسبير: ${money(totals.expiryStore)}`);
      lines.push(...topNear.map((row) => `• ${row.name || row.code}: ${count(row.risk_qty)} عبوة، مخاطرة ${money(row.risk_value)}، انتهاء ${row.expiry}`));
    } else {
      lines.push(`• رأس المال: ${money(totals.capital)}`);
      lines.push(`• قيمة الراكد: ${money(totals.dead)}؛ البطيء: ${money(totals.slow)}`);
      lines.push(`• قيمة مخاطرة القريب من الانتهاء: ${money(totals.nearRisk)}`);
      lines.push(`• المنتهي على الرف ومخزن الإكسبير: ${money(totals.expiredShelf + totals.expiryStore)}`);
    }
    return lines.join('\n');
  }

  const state = await loadCampaignAdminState();
  const branches = state.branches.filter((item) => !branch || normalizeBranchName(item.name) === branch);
  if (!branches.length) return `مفيش حالة استوريز متاحة لـ${branchLabel}.`;
  return [
    `حالة الاستوريز والعروض — ${state.day}:`,
    `• خطة النشر حتى: ${state.plan_until || 'غير متاحة'}`,
    ...branches.map((item) => {
      const done = item.slots.filter((slot) => slot.at).length;
      const all = item.slots.length;
      return `• ${item.name}: ${all ? `${count(done)} من ${count(all)} دفعات تم تأكيد نشرها` : 'مفيش جدول نشر اليوم'}؛ أصناف مخفية من الموقع: ${count(item.out.length)}`;
    }),
  ].join('\n');
}
