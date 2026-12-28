import { normalizeBranchName } from '@/lib/branch';
import { loadSalesAnalyticsSummary } from '@/lib/salesAnalyticsSummaryService';
import { loadGmPurchaseDay, loadPurchaseReview } from '@/lib/purchaseReview/api';
import {
  cashPlan, monthSummary, supplierBalances, uploadFreshness, type PurchaseReviewData,
} from '@/lib/purchaseReview/ledger';
import { branches, cairoToday, periodDays, periodLabel, uneven, type Period, type Question } from './youssefConversation';

const num = (value?: number | null) => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('ar-EG', { maximumFractionDigits: 2 }) : 'غير متاح';
const cash = (value?: number | null) => typeof value === 'number' && Number.isFinite(value) ? num(value) + ' ج.م' : 'غير متاح';
const pct = (value: number, base: number) => base > 0 && Number.isFinite(value) ? num(value * 100 / base) + '٪' : 'غير متاحة';
const branchLabel = (q: Question) => q.branch || 'الفرعين';
const isScope = (q: Question, branch: string) => !q.branch || normalizeBranchName(branch) === q.branch;
const join = (lines: string[]) => lines.filter(Boolean).join('\n');

function difference(first: number, second: number, labels = ['الفترة المطلوبة', 'فترة المقارنة']) {
  const delta = first - second;
  if (!Number.isFinite(delta)) return 'الفرق غير متاح.';
  if (delta === 0) return 'القيمتان متساويتان.';
  return labels[0] + (delta > 0 ? ' أعلى من ' : ' أقل من ') + labels[1] + ' بـ' + cash(Math.abs(delta))
    + (second > 0 ? ' (' + pct(Math.abs(delta), second) + ').' : '. مفيش أساس موجب لحساب النسبة.');
}

type Daily = { date: string; amount: number; invoices?: number; average?: number; customers?: number };

function dayDetails(rows: Daily[], period: Period) {
  const today = cairoToday();
  const available = rows.filter(row => row.date >= period.startDate && row.date <= period.endDate && Number.isFinite(row.amount));
  if (!available.length || new Set(available.map(r => r.date)).size !== available.length) return 'التفصيل اليومي غير متاح بشكل موثوق.';
  const days = available.filter(r => r.date < today).sort((a,b) => a.date.localeCompare(b.date));
  const expected = periodDays(period) - Number(period.endDate === today);
  const describeDay = (d: Daily) => d.date + ' · ' + cash(d.amount)
    + (d.invoices == null ? '' : ' · ' + num(d.invoices) + ' فاتورة · متوسط ' + cash(d.average) + ' · ' + num(d.customers) + ' عميل');
  const byValue = [...days].sort((a,b) => b.amount - a.amount);
  const current = available.find(r => r.date === today);
  const lines = ['أيام مكتملة فيها بيانات ' + num(days.length) + ' من ' + num(expected) + '.'];
  if (days.length) {
    lines.push('متوسط اليوم المسجّل ' + cash(days.reduce((sum, r) => sum + r.amount, 0) / days.length));
    if (days.length > 1) {
      const best = byValue[0];
      const worst = byValue[byValue.length - 1];
      if (best.amount === worst.amount) lines.push('إجماليات الأيام المسجّلة متساوية.');
      else lines.push('أعلى يوم مسجّل · ' + describeDay(best), 'أقل يوم مسجّل · ' + describeDay(worst));
    }
    lines.push(days.length > 10 ? 'آخر ١٠ أيام متاحة' : 'الأيام المتاحة', ...days.slice(-10).map(describeDay));
  }
  if (current) lines.push('النهارده لسه مفتوح · ' + describeDay(current));
  if (expected > days.length) lines.push('فيه أيام بلا بيانات. ما حسبتهاش بصفر، وده ممكن يغيّر الترتيب.');
  return join(lines);
}

async function sales(q: Question) {
  const data = await loadSalesAnalyticsSummary({ ...q.period, ...(q.branch ? { branch: q.branch } : {}) }, true, { includeCustomerCards: false });
  if (data.errorsBySection.sales || !data.sourceHealth.some(x => x.status === 'ready')) throw new Error('Sales unavailable');
  return data;
}

async function salesDays(q: Question) {
  const data = await sales(q);
  return join([
    'حركة المبيعات · ' + branchLabel(q) + ' · ' + periodLabel(q.period),
    'الإجمالي ' + cash(data.kpis.netSales) + ' · ' + num(data.kpis.invoicesCount) + ' فاتورة · متوسط الفاتورة ' + cash(data.kpis.avgInvoice),
    dayDetails(data.dailyTrend.map(d => ({ date: d.date, amount: d.netSales, invoices: d.invoicesCount,
      average: d.avgInvoice, customers: d.uniqueCustomers })), q.period),
    data.dataHealth.invoicesWithoutCustomer > 0 ? 'فواتير بدون بيانات عميل · ' + num(data.dataHealth.invoicesWithoutCustomer) : '',
  ]);
}

function uploadWarning(data: PurchaseReviewData, q: Question, endDate: string) {
  const missing = uploadFreshness(data.uploads, data.today).filter(s => isScope(q, s.branch)
    && (!s.upload?.last_day || s.upload.last_day < endDate));
  return missing.length ? 'التغطية محتاجة مراجعة · ' + missing.map(s => s.store + ' حتى ' + (s.upload?.last_day || 'غير متاح')).join('، ') + '.' : '';
}

async function balances(q: Question, code: string) {
  const single = q.topic === 'payable';
  if (single && !code) return 'اكتب كود المورد عشان أراجع رصيده.';
  const data = await loadPurchaseReview(null);
  if (data.today !== cairoToday() || !data.lines.some(r => isScope(q, r.branch))) throw new Error('No current ledger');
  const accounts = supplierBalances(data).filter(a => isScope(q, a.branch) && (!single || String(a.code).toLowerCase() === code));
  if (!accounts.length) return 'مفيش حسابات موردين موثوقة في النطاق ده.';
  const plan = cashPlan(accounts, data.today);
  const list = accounts.filter(row => single || row.balance > 0).sort((a,b) => b.overdue - a.overdue || b.balance - a.balance).slice(0, 5);
  const yesterday = new Date(Date.parse(data.today) - 86400000).toISOString().slice(0,10);
  return join([
    (single ? 'حساب المورد ' + code + ' · ' : 'حساب الموردين · ') + branchLabel(q) + ' · ' + data.today,
    'علينا ' + cash(plan.owed) + ' · متأخر ' + cash(plan.overdue) + ' · مستحق خلال ٧ أيام ' + cash(plan.dueSoon),
    'لاحقًا ' + cash(plan.later) + ' · دورات لسه مفتوحة ' + cash(plan.running) + ' · أرصدة لينا ' + cash(plan.credits),
    uploadWarning(data, q, yesterday),
    !single && list.length ? 'أهم الأرصدة حسب المتأخر ثم الرصيد' : '',
    ...list.map(a => a.name + ' (كود ' + a.code + ') · ' + a.branch + (a.balance < 0 ? ' · لينا ' : ' · علينا ') + cash(Math.abs(a.balance))
      + ' · متأخر ' + cash(a.overdue) + ' · قريب ' + cash(a.dueSoon) + (a.nextDue ? ' · أقرب استحقاق ' + a.nextDue : '')),
    'راجع آخر المدفوعات وربط الخزنة قبل أي قرار سداد.',
  ]);
}

async function checkIssues(q: Question) {
  const report = await loadGmPurchaseDay();
  const rows = report.branches.filter(r => isScope(q, r.branch));
  if (report.day !== q.period.startDate || !rows.length) throw new Error('Purchase audit not available');
  return join(['مراجعة فواتير الشراء · ' + report.day + ' · ٩ صباحًا إلى ٩ صباحًا',
    ...rows.map(r => !r.last_upload && !r.invoices ? r.branch + ' · مفيش رفع مؤكد للمراجعة.' : r.branch + ' · ' + num(r.invoices) + ' فاتورة · صافي ' + cash(r.net)
      + '\nسليمة ' + num(r.ok) + ' · اتصلحت ' + num(r.fixed) + ' · مشاكل ' + num(r.problem) + ' · مستنية ' + num(r.pending)
      + '\nآخر رفع ' + (r.last_upload || 'غير متاح')),
  ]);
}

async function lines(q: Question, code: string) {
  const { purchaseItems } = await import('@/lib/purchaseReview/workspaceApi');
  const returns = q.topic === 'returns';
  const month = q.period.startDate.slice(0, 7);
  if (!returns && !code) return 'حدد كود الصنف مثل «مشتريات صنف ٧١٢٧٦ الشهر ده».';
  const result = await purchaseItems(month, q.branch || '', returns, returns ? '' : code, 0);
  const title = (returns ? 'بنود المرتجعات' : 'مشتريات صنف ' + code) + ' · ' + branchLabel(q) + ' · ' + month;
  const rows = result.rows.filter(r => isScope(q,r.branch) && (returns || String(r.code).toLowerCase() === code));
  if (!rows.length) return title + '\nمفيش بنود مطابقة في النتائج المتاحة. راجع الكود ورفع الملفات قبل اعتبار الكمية صفر.';
  return join([
    title,
    returns ? num(result.count) + ' بند في ' + num(result.invoices) + ' فاتورة · تقدير المرتجع بسعر الشراء ' + (result.estimate == null ? 'غير متاح' : cash(result.estimate))
      : 'آخر توريد ظاهر · ' + rows[0].day + ' · سعر الشراء ' + cash(rows[0].buy_price),
    'عرض أحدث ' + num(Math.min(5, rows.length)) + ' بنود مطابقة من الصفحة الأولى',
    ...rows.slice(0, 5).map(r => r.day + ' · ' + r.branch + ' · ' + r.name + ' · ' + r.supplier_name
      + (returns ? ' · مرتجع ' + num(r.return_qty) : ' · كمية ' + num(r.qty) + ' · بونص ' + num(r.bonus) + ' · سعر ' + cash(r.buy_price))),
    returns ? 'قيمة تقديرية للبنود وليست تأكيد تحصيل. ما تخصمهاش مرة تانية من الصافي.' : 'التفصيل ده مش إجمالي الشهر.',
  ]);
}

type Totals = { net: number; credit: number; cash: number; invoices: number };
function summary(row: Totals) {
  return 'صافي ' + cash(row.net) + ' · نقدي ' + cash(row.cash) + ' · آجل ' + cash(row.credit)
    + ' · ' + num(row.invoices) + ' فاتورة' + (row.invoices > 0 ? ' · متوسط ' + cash(row.net / row.invoices) : '');
}

function windowOf(data: PurchaseReviewData, q: Question, p: Period, code: string) {
  if (data.from > p.startDate || data.today < p.endDate) throw new Error('Outside purchase history');
  const scoped = data.lines.filter(l => isScope(q,l.branch) && (q.topic !== 'vendor' || String(l.supplier_code).toLowerCase() === code));
  const report = monthSummary({ ...data, lines: scoped }, { from: p.startDate, to: p.endDate });
  const complete = report.branches.every(row => !isScope(q, row.branch) || row.invoices > 0);
  return { ...report, complete, warning: uploadWarning(data, q, p.endDate) };
}

type Review = ReturnType<typeof windowOf>;

function topVendors(report: Review) {
  const grouped = new Map<string, { name: string; net: number; invoices: number }>();
  for (const row of report.suppliers) {
    const item = grouped.get(row.code) || { name: row.name, net: 0, invoices: 0 };
    item.net += row.net;
    item.invoices += row.invoices;
    grouped.set(row.code, item);
  }
  return [...grouped.entries()].sort((a,b) => b[1].net - a[1].net).slice(0, 5)
    .map(([key, row]) => row.name + ' (كود ' + key + ') · ' + cash(row.net) + ' · ' + num(row.invoices) + ' فاتورة');
}

async function trade(q: Question, review: Review) {
  const data = await sales(q);
  const net = data.kpis.netSales;
  const expected = periodDays(q.period);
  const scoped = branches.filter(branch => !q.branch || branch === q.branch);
  const stats = scoped.map(branch => {
    const rows = data.branchRows.filter(r => normalizeBranchName(r.branch) === branch && r.invoicesCount > 0);
    const days = new Set(data.dailySales.filter(r => r.branch && normalizeBranchName(r.branch) === branch
      && r.saleDate >= q.period.startDate && r.saleDate <= q.period.endDate && r.invoicesCount > 0).map(r => r.saleDate)).size;
    const purchases = review.branches.find(b => b.branch === branch && b.invoices > 0);
    const sale = rows.length === 1 ? rows[0] : null;
    return {
      full: Boolean(sale && purchases && days === expected),
      text: branch + ' · البيع ' + cash(sale?.netSales) + ' · الشراء ' + cash(purchases?.net)
        + ' · أيام البيع ' + num(days) + ' من ' + num(expected),
    };
  });
  const full = !review.warning && review.complete && stats.every(s => s.full)
    && data.branchRows.length === scoped.length;
  return join([
    'المبيعات والمشتريات · ' + branchLabel(q) + ' · ' + periodLabel(q.period),
    'صافي البيع ' + cash(net) + ' · صافي الشراء ' + cash(review.total.net),
    full ? 'نسبة الشراء إلى البيع ' + pct(review.total.net, net) : 'النسبة غير متاحة لعدم اكتمال دليل تغطية الطرفين لنفس الفترة.',
    ...stats.map(s => s.text), review.warning,
    'دي حركة بيع وشراء. الربح محتاج تكلفة البضاعة المباعة، والمشتريات ممكن تفضل في المخزون.',
    q.period.endDate === cairoToday() ? 'اليوم الحالي لسه ما اكتملش.' : '',
  ]);
}

export async function readCommercial(q: Question, code: string): Promise<string> {
  if (q.topic === 'trend') return salesDays(q);
  if (q.topic === 'buyIssues') return checkIssues(q);
  if (q.topic === 'payables' || q.topic === 'payable') return balances(q, code);
  if (q.topic === 'returns' || q.topic === 'item') return lines(q, code);
  if (q.topic === 'vendor' && !code) return 'حدد كود المورد من «أكبر الموردين» عشان أراجع مشترياته.';
  const prior = q.comparison && q.comparison !== 'branches' ? q.comparison : null;
  const from = prior && prior.startDate < q.period.startDate ? prior.startDate : q.period.startDate;
  // This RPC takes a lower bound and always reads through today. Bound that whole read as well.
  if (periodDays({ startDate: from, endDate: cairoToday() }) > 732) {
    return 'مراجعة فواتير المشتريات هنا لآخر سنتين. اختار فترة أقرب أو افتح أرشيف المشتريات.';
  }
  const data = await loadPurchaseReview(from);
  if (data.today !== cairoToday()) throw new Error('Purchase ledger date mismatch');
  const current = windowOf(data, q, q.period, code);
  const title = (q.topic === 'vendor' ? 'مشتريات مورد ' + code + ' · ' : 'مراجعة المشتريات · ') + branchLabel(q) + ' · ' + periodLabel(q.period);
  if (!current.total.invoices) return join([title, 'مفيش فواتير مشتريات مطابقة في البيانات المتاحة. راجع رفع الملفات قبل اعتبار الشراء صفر.', current.warning]);
  if (q.topic === 'trade') return trade(q, current);
  const out = [title, summary(current.total), current.warning];
  if (q.topic === 'vendor') {
    const vendor = current.suppliers[0];
    if (!vendor) throw new Error('Missing supplier');
    out.unshift('المورد ' + vendor.name + ' · كود ' + code);
    out.push(...current.suppliers.map(v => v.branch + ' · أول فاتورة ' + v.first + ' · آخر فاتورة ' + v.last));
  }
  if (!q.branch) out.push(...current.branches.map(b => b.branch + ' · ' + (b.invoices ? summary(b) : 'مفيش فواتير متاحة في النطاق ده.')));
  if (q.topic === 'buyDays') out.push(dayDetails(current.days.map(d => ({ date: d.day, amount: d.net })), q.period));
  if (q.topic === 'vendors' || q.topic === 'reviewBuys') {
    out.push('عدد أكواد الموردين ' + num(new Set(current.suppliers.map(s => s.code)).size), 'أكبر الموردين بصافي المشتريات', ...topVendors(current).slice(0, q.topic === 'vendors' ? 5 : 3));
  }
  if (q.comparison === 'branches') {
    const [a,b] = current.branches;
    out.push(current.complete && !current.warning && a && b
      ? difference(a.net, b.net, [a.branch,b.branch]) : 'مقارنة الفرعين محتاجة فواتير وملفات محدثة للفرعين.');
  }
  if (prior) {
    const past = windowOf(data, q, prior, code);
    out.push('مقابل ' + periodLabel(prior) + ' · ' + (past.total.invoices ? summary(past.total) : 'بيانات غير متاحة'), past.warning);
    const ready = current.complete && past.complete && !current.warning && !past.warning;
    out.push(ready ? difference(current.total.net, past.total.net) : 'التغطية غير مؤكدة، فمقدرش أحكم على نسبة التغير.');
    if (ready && !uneven(q) && prior.endDate<data.today && q.period.endDate<data.today && past.total.net>0 && current.total.net>past.total.net){
      out.push('إشارة للمراجعة · زيادة الشراء '+pct(current.total.net-past.total.net,past.total.net)+' عن المدة المقارنة. راجع أكبر الموردين ومواعيد التوريد قبل اعتبارها زيادة غير مبررة.');
    }
    if (uneven(q)) out.push('المدتين مختلفتين. اكتب «قارن نفس عدد الأيام».');
  }
  if (q.period.endDate === data.today || prior?.endDate === data.today) out.push('اليوم الحالي لسه ما اكتملش.');
  return join(out);
}
