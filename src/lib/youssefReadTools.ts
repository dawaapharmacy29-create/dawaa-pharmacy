import { loadSalesAnalyticsSummary } from '@/lib/salesAnalyticsSummaryService';
import { loadLiberation, libTotals } from '@/lib/inventory/liberation';
import { loadCampaignAdminState } from '@/lib/campaignStories';
import { getAttendanceDashboardDailySummary } from '@/lib/attendance/attendanceOperationsService';
import { supabase } from '@/lib/supabase';
import { normalizeBranchName } from '@/lib/branch';
import { branches as operatingBranches, cairoToday, periodLabel, type Question } from './youssefConversation';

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
  const pending = result.items.filter(i => !i.info && (!i.done || i.state === 'issue'));
  const missing = ['held_invoices', 'owner_samples', 'decisions'].some(key => !result.items.some(i => i.key === key));
  return [
    'مراجعة الفرعين · ' + result.day + ' — تمّت مراجعة ' + count(result.done) + ' من ' + count(result.total) + ' بند متاح.',
    ...(pending.length ? pending.slice(0, 5).map((i, index) => {
      const label = GM_REVIEW_LABELS[i.key];
      return (index === 0 ? 'ابدأ هنا — ' : '• ') + label.title + (i.state === 'issue' ? ' (مشكلة مسجّلة)' : '') + ' · ' + label.question;
    }) : ['مفيش بنود مفتوحة ظاهرة في الجزء المتاح.']),
    ...(missing ? ['جزء من بنود قرارات الإدارة غير متاح.'] : []),
  ].join('\n');
}

export async function answerYoussefReadRequest(q: Question): Promise<string> {
  const { topic, branch, period, comparison: against } = q;
  const branchLabel = branch || 'الفرعين';
  if (topic === 'review' || topic === 'delivery') return daily(q);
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
      const rows = current.doctorRows.filter(row => !branch || normalizeBranchName(row.branch) === branch).slice(0, 5);
      if (!rows.length) return 'مش لاقي مبيعات مرتبطة بدكاترة في ' + label;
      return ['أعلى مبيعات الدكاترة · ' + label, ...rows.map((row, i) =>
        count(i + 1) + '. ' + row.doctor + ' — ' + money(row.netSales) + ' من ' + count(row.invoicesCount) + ' فاتورة'
        + (row.duplicateWarning ? ' · راجع ربط الاسم' : ''))].join('\n');
    }
    const buyers = topic === 'buyers';
    const format = (k: Indicators) => buyers ? count(k.uniqueCustomers) + ' عميل فريد'
      : 'صافي ' + money(k.netSales) + ' · ' + count(k.invoicesCount) + ' فاتورة · متوسط ' + money(k.avgInvoice);
    const k = current.kpis;
    const lines = [(buyers ? 'العملاء اللي اشتروا في ' : 'مبيعات ') + label, format(k)];
    if (!buyers) lines.push('العملاء الفريدون ' + count(k.uniqueCustomers));
    if (!branch) {
      const [a, b] = operatingBranches.map(name => {
        const rows = current.branchRows.filter(row => normalizeBranchName(row.branch) === name);
        const row = rows.length === 1 && rows[0].invoicesCount > 0 ? rows[0] : null;
        lines.push('• ' + name + ' — ' + (row ? format(row) : 'غير متاح'));
        return row;
      });
      if (against === 'branches') lines.push(a && b ? comparison(a, b, buyers, true) : 'محتاج فواتير للفرعين عشان أقارن.');
    }
    if (against && against !== 'branches') {
      try {
        const prior = await loadSalesAnalyticsSummary({ ...against, ...(branch ? { branch } : {}) }, true, { includeCustomerCards: false });
        if (prior.errorsBySection.sales || !prior.sourceHealth.some(source => source.status === 'ready')) throw new Error('Comparison unavailable');
        lines.push('مقابل ' + periodLabel(against) + ' — ' + format(prior.kpis), comparison(k, prior.kpis, buyers, false));
        if (Date.parse(period.endDate) - Date.parse(period.startDate) !== Date.parse(against.endDate) - Date.parse(against.startDate)) {
          lines.push('خد بالك إن عدد أيام الفترتين مختلف.');
        }
      } catch {
        lines.push('المقارنة مع ' + periodLabel(against) + ' غير متاحة حاليًا.');
      }
    }
    if (period.endDate === cairoToday()) lines.push('اليوم لسه ما خلصش. الأرقام حسب الفواتير المرفوعة لحد دلوقتي.');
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
