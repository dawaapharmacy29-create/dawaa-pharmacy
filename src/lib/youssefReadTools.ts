import { loadSalesAnalyticsSummary } from '@/lib/salesAnalyticsSummaryService';
import { loadLiberation, libTotals } from '@/lib/inventory/liberation';
import { loadCampaignAdminState } from '@/lib/campaignStories';
import { getAttendanceDashboardDailySummary } from '@/lib/attendance/attendanceOperationsService';
import { formatCycleDate, getCurrentCycle } from '@/lib/pharmacy-cycle';
import { supabase } from '@/lib/supabase';

export type YoussefReadIntent = {
  kind: 'sales' | 'customers' | 'doctors' | 'purchases' | 'stock' | 'stories' | 'attendance';
  permission: string;
};

type DateRange = { startDate: string; endDate: string; label: string };

type PurchaseRow = {
  branch?: string | null;
  invoice_count?: number | string | null;
  gross_purchases?: number | string | null;
  approved_returns?: number | string | null;
  net_purchases?: number | string | null;
  avg_invoice_value?: number | string | null;
};

function normalizeArabic(value: string) {
  return value.toLocaleLowerCase('ar-EG').replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي');
}

function asciiDigits(value: string) {
  return value
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
}

function number(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function money(value: unknown) {
  return `${Math.round(number(value)).toLocaleString('ar-EG')} ج.م`;
}

function count(value: unknown) {
  return number(value).toLocaleString('ar-EG');
}

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function shiftDay(iso: string, offset: number) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
}

function isValidDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function explicitDates(text: string) {
  const ascii = asciiDigits(text);
  const dates: string[] = [];
  for (const match of ascii.matchAll(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g)) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (isValidDate(year, month, day)) dates.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  for (const match of ascii.matchAll(/(?:^|\D)(\d{1,2})[/.](\d{1,2})(?:[/.](20\d{2}))?(?=\D|$)/g)) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3] || cairoToday().slice(0, 4));
    if (isValidDate(year, month, day)) dates.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return [...new Set(dates)].sort();
}

function salesRange(text: string): DateRange {
  const dates = explicitDates(text);
  if (dates.length >= 2) return { startDate: dates[0], endDate: dates[dates.length - 1], label: `من ${dates[0]} إلى ${dates[dates.length - 1]}` };
  if (dates.length === 1) {
    if (/من|بدايه|بداية/.test(normalizeArabic(text))) {
      const endDate = cairoToday();
      if (dates[0] <= endDate) return { startDate: dates[0], endDate, label: `من ${dates[0]} إلى ${endDate}` };
    }
    return { startDate: dates[0], endDate: dates[0], label: dates[0] };
  }

  const today = cairoToday();
  const value = normalizeArabic(text);
  if (/امبارح|مبارح|البارحه/.test(value)) {
    const yesterday = shiftDay(today, -1);
    return { startDate: yesterday, endDate: yesterday, label: 'أمس' };
  }
  if (/النهارده|اليوم/.test(value)) return { startDate: today, endDate: today, label: 'اليوم' };
  if (/اخر 30|آخر 30|30 يوم|شهر مضى/.test(asciiDigits(text)) || /اخر شهر|الشهر اللي فات/.test(value)) {
    const startDate = shiftDay(today, -29);
    return { startDate, endDate: today, label: 'آخر 30 يومًا' };
  }
  if (/اخر 7|آخر 7|7 ايام|اسبوع/.test(asciiDigits(text)) || /اخر اسبوع|الأسبوع اللي فات|الاسبوع اللي فات/.test(value)) {
    const startDate = shiftDay(today, -6);
    return { startDate, endDate: today, label: 'آخر 7 أيام' };
  }

  const cycle = getCurrentCycle();
  const startDate = formatCycleDate(cycle.start);
  const endDate = formatCycleDate(cycle.end);
  return { startDate, endDate, label: 'دورة الصيدلية الحالية' };
}

function branchIn(text: string) {
  const value = normalizeArabic(text);
  if (value.includes('شكري')) return 'فرع شكري';
  if (value.includes('الشامي') || value.includes('شامي')) return 'فرع الشامي';
  return null;
}

export function resolveYoussefReadIntent(text: string): YoussefReadIntent | null {
  const value = normalizeArabic(text);
  if (/سجل|اعمل|اضف|نفذ/.test(value) && /بصمه|حضور|انصراف/.test(value)) return null;
  if (/عميل|عملاء|زبون|زبائن|متوقف|مهدد/.test(value)) return { kind: 'customers', permission: 'view_customers' };
  if (/بصمه|حضور|انصراف|تأخير|متأخر/.test(value)) return { kind: 'attendance', permission: 'view_attendance_leaves' };
  if (/دكتور|دكاتره|دكاترة|طبيب|اطباء|أطباء|تقييم/.test(value)) return { kind: 'doctors', permission: 'view_doctor_dashboard' };
  if (/مشتريات|مورد|مرتجع/.test(value)) return { kind: 'purchases', permission: 'view_purchases' };
  if (/راكد|رواكد|اكسبير|صلاحية|انتهاء|مخزون/.test(value)) return { kind: 'stock', permission: 'view_purchases' };
  if (/استوري|عروض|تسويق|سوشيال|صفحه|صفحة/.test(value)) return { kind: 'stories', permission: 'manage_operations' };
  if (/مبيعات|فاتوره|فواتير|ايراد|تحليل|قارن|مقارنه|تقرير/.test(value)) return { kind: 'sales', permission: 'view_sales_reports' };
  return null;
}

function previousRange(range: DateRange): DateRange {
  const days = Math.max(1, Math.round((Date.parse(range.endDate + 'T00:00:00Z') - Date.parse(range.startDate + 'T00:00:00Z')) / 86400000) + 1);
  const endDate = shiftDay(range.startDate, -1);
  const startDate = shiftDay(endDate, -(days - 1));
  return { startDate, endDate, label: `الفترة السابقة ${startDate} إلى ${endDate}` };
}

export async function answerYoussefReadRequest(intent: YoussefReadIntent, text: string): Promise<string> {
  const branch = branchIn(text);
  const branchLabel = branch || 'الفرعين';
  if (intent.kind === 'sales' || intent.kind === 'customers' || intent.kind === 'doctors') {
    const range = salesRange(text);
    const includeCustomerCards = intent.kind === 'customers';
    const filter = { startDate: range.startDate, endDate: range.endDate, ...(intent.kind === 'customers' || !branch ? {} : { branch }) };
    const current = await loadSalesAnalyticsSummary(filter, false, { includeCustomerCards });
    if (intent.kind === 'customers') {
      const cards = current.customerCards;
      if (current.errorsBySection.customerCards) return 'تعذرت قراءة تصنيفات العملاء من المصدر المعتمد.';
      return [
        'لقطة حالية إجمالية للعملاء في الفرعين (المصدر لا يقسم هذه المؤشرات حسب الفرع أو الفترة):',
        `• عملاء مهمون: ${cards.important == null ? 'البيانات غير متاحة' : count(cards.important)}`,
        `• توقفوا عن الشراء: ${cards.stopped == null ? 'البيانات غير متاحة' : count(cards.stopped)}`,
        `• معرضون للتوقف: ${cards.threatened == null ? 'البيانات غير متاحة' : count(cards.threatened)}`,
        `• سجلات بلا رقم صالح: ${cards.invalidPhone == null ? 'البيانات غير متاحة' : count(cards.invalidPhone)}`,
      ].join('\n');
    }
    if (current.errorsBySection.sales) return 'تعذرت قراءة المبيعات من المصدر المعتمد؛ ما حولتش العطل إلى أرقام صفرية.';
    if (intent.kind === 'doctors' && current.errorsBySection.staffIdentity) return 'أرقام المبيعات موجودة، لكن ربطها بهوية الدكاترة تعذّر. افتح تقرير الدكاترة للمراجعة.';
    if (!current.sourceHealth.some((source) => source.status === 'ready')) {
      return `مصدر المبيعات جاهز لكنه لا يحتوي فواتير في الفترة ${range.label} لـ${branchLabel}.`;
    }
    if (intent.kind === 'doctors') {
      const rows = current.doctorRows.filter((row) => !branch || row.branch === branch).sort((a, b) => b.netSales - a.netSales).slice(0, 5);
      if (!rows.length) return `مش لاقي بيانات دكاترة موثوقة لـ${branchLabel} خلال ${range.label}.`;
      return [
        `مبيعات الدكاترة في ${branchLabel} خلال ${range.label}:`,
        ...rows.map((row, index) => `${index + 1}. ${row.doctor}: ${money(row.netSales)} من ${count(row.invoicesCount)} فاتورة`),
      ].join('\n');
    }
    const currentSales = current.kpis.netSales;
    const lines = [
      `مبيعات ${branchLabel} خلال ${range.label}:`,
      `• صافي المبيعات: ${money(currentSales)}`,
      `• الفواتير: ${count(current.kpis.invoicesCount)}`,
      `• متوسط الفاتورة: ${money(current.kpis.avgInvoice)}`,
      `• العملاء الفريدون: ${count(current.kpis.uniqueCustomers)}`,
    ];
    if (/قارن|مقارنه/.test(normalizeArabic(text))) {
      const prior = await loadSalesAnalyticsSummary({ ...previousRange(range), ...(branch ? { branch } : {}) }, false, { includeCustomerCards: false });
      if (prior.errorsBySection.sales || !prior.sourceHealth.some((source) => source.status === 'ready')) {
        lines.push('• المقارنة بالفترة السابقة غير متاحة من مصدر موثوق.');
        return lines.join('\n');
      }
      const delta = currentSales - prior.kpis.netSales;
      const percent = prior.kpis.netSales > 0 ? (delta / prior.kpis.netSales) * 100 : null;
      lines.push(`• الفترة السابقة: ${money(prior.kpis.netSales)}`);
      lines.push(percent == null ? '• المقارنة النسبية غير متاحة لعدم وجود أساس موثوق.' : `• التغير: ${delta >= 0 ? '+' : ''}${money(delta)} (${delta >= 0 ? '+' : ''}${percent.toFixed(1)}٪)`);
    }
    return lines.join('\n');
  }

  if (intent.kind === 'attendance') {
    const value = normalizeArabic(text);
    const dates = explicitDates(text);
    const date = /امبارح|مبارح|البارحه/.test(value) ? shiftDay(cairoToday(), -1) : dates[dates.length - 1] || cairoToday();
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

  if (intent.kind === 'purchases') {
    const { data, error } = await supabase.rpc('get_purchase_cycle_report_v2', { p_default_cycle_day: 1 });
    if (error) throw new Error('تعذّر تحميل تقرير المشتريات.');
    const rows = (Array.isArray(data) ? data : []) as PurchaseRow[];
    const visible = rows.filter((row) => !branch || row.branch === branch);
    if (!visible.length) return `مفيش بيانات مشتريات متاحة لـ${branchLabel} في الدورة المعروضة.`;
    return [
      `المشتريات في ${branchLabel} حسب دورة المشتريات الحالية:`,
      ...visible.map((row) => `• ${row.branch || branchLabel}: صافي ${money(row.net_purchases)}، إجمالي ${money(row.gross_purchases)}، مرتجعات ${money(row.approved_returns)}، ${count(row.invoice_count)} فاتورة`),
    ].join('\n');
  }

  if (intent.kind === 'stock') {
    const data = await loadLiberation(branch);
    if (data.empty) return `مفيش ملف مخزون متاح للتحليل لـ${branchLabel}.`;
    const totals = libTotals(data);
    const topNear = data.near_expiry.slice().sort((a, b) => b.risk_value - a.risk_value).slice(0, 3);
    const topDead = data.dead.slice().sort((a, b) => b.value - a.value).slice(0, 3);
    const value = normalizeArabic(text);
    const lines = [`ملخص المخزون في ${branchLabel}، آخر ملف مرفوع ${data.upload.day || 'تاريخه غير متاح'}:`];
    if (/راكد|رواكد/.test(value)) {
      lines.push(`• قيمة الراكد: ${money(totals.dead)}؛ بطيء الحركة: ${money(totals.slow)}`);
      lines.push(...topDead.map((row) => `• ${row.name || row.code}: ${money(row.value)} — ${row.branch}`));
    } else if (/اكسبير|صلاحية|انتهاء/.test(value)) {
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
  const branches = state.branches.filter((item) => !branch || item.name === branch);
  if (!branches.length) return `مفيش حالة استوريز متاحة لـ${branchLabel}.`;
  return [
    `حالة الاستوريز والعروض — ${state.day}:`,
    `• خطة النشر حتى: ${state.plan_until || 'غير متاحة'}`,
    ...branches.map((item) => {
      const done = item.slots.filter((slot) => slot.at).length;
      const all = item.slots.length;
      return `• ${item.name}: ${all ? `${count(done)} من ${count(all)} دفعات منشورة` : 'مفيش جدول نشر اليوم'}؛ أصناف مخفية من الموقع: ${count(item.out.length)}`;
    }),
  ].join('\n');
}
