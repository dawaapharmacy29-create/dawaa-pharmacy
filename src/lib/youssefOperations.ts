import { branches, cairoToday, clean, type Branch } from './youssefConversation';
import { sections, type Choice, type Section } from './youssefIntent';
import { getPharmacyCycleRange } from './pharmacy-cycle';
import { branchStock, type Candidate, type Outcome, type Table } from './youssefLookup';
import type { StaffDirectoryIdentity } from './readModels/staffDirectoryReadModel';
import { normalizeBranchName } from './branch';
import { namedStaff } from './youssefIdentity';
import { canAccessAccountRoute, normalizeRole } from './core/permissionSystem';
import { effectivePurchaseGroup } from './inventory/purchasePlan';

type Scope = {
  id: string;
  role: string;
  branch?: string;
  check: (key: string) => boolean;
  staff: StaffDirectoryIdentity[];
  signal: AbortSignal;
};
const stamp = () => new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' });
const fmt = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n)
    ? n.toLocaleString('ar-EG', { maximumFractionDigits: 2 })
    : 'غير متاح';
const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 'غير متاح');
const requireData = (ok: unknown) => {
  if (!ok) throw new Error('Missing evidence');
};
const table = (headers: string[], rows: Table['rows'], metric?: number) => ({
  headers,
  rows,
  metric,
});
const scopeLabel = (b: Branch) => b || 'الفرعين';
const inScope = (b: Branch, v: unknown) =>
  b ? normalizeBranchName(v) === b : branches.some((name) => name === normalizeBranchName(v));

export async function idleReport(q: Choice, design: boolean): Promise<Outcome> {
  const { loadActionList, loadPurchaseCategories } = await import('./inventory/stock');
  const [report, groups] = await Promise.all([
    loadActionList('dead', q.branch, 400),
    q.cosmetics ? loadPurchaseCategories() : Promise.resolve({}),
  ]);
  requireData(report?.day && report.day <= cairoToday() && Array.isArray(report.rows));
  const covers =
    report.sales_since &&
    Date.parse(report.sales_since) <= Date.parse(cairoToday()) - (q.days || 0) * 86400000;
  if (q.days && !covers)
    return {
      text: 'فترة البيع المرفوعة مش كفاية لإثبات الركود المطلوب. راجع تاريخ أول ملف مبيعات.',
    };
  const matching = report.rows
    .filter(
      (r) =>
        r.name &&
        r.code &&
        inScope(q.branch, r.branch) &&
        (!q.days || (Number.isFinite(r.idle_days) && r.idle_days >= q.days)) &&
        (!q.cosmetics || effectivePurchaseGroup(r, groups) === 'الإكسسوارات والعناية') &&
        (!design ||
          (Number.isFinite(r.qty) &&
            r.qty >= q.minimum &&
            (!r.nearest_expiry || r.nearest_expiry > cairoToday())))
    )
    .slice(0, design ? q.limit : 30);
  // Recheck all selected codes in one stock read, including mixed-price batches.
  const candidates = design && report.day === cairoToday() ? matching : [];
  const details = candidates.length
    ? await (await import('./inventory/stock')).searchInventoryItems([...new Set(candidates.map(r => r.code))])
    : null;
  const products: Candidate[] = candidates.map((r) => {
    const branch = normalizeBranchName(r.branch) as Branch;
    const hits = details?.rows.filter(item => item.code === r.code);
    if (details?.day !== report.day || hits?.length !== 1 || !branch) throw Error('Stock evidence unavailable');
    const stock = branchStock(hits[0], branch);
    if (!stock.verified || stock.qty !== r.qty || hits[0].name?.trim() !== r.name.trim() ||
        (stock.expiry && stock.expiry <= cairoToday())) throw Error('Inventory changed');
    return {
      name: r.name, code: r.code, qty: r.qty, branch,
      price: stock.price, day: report.day, expiry: stock.expiry,
    };
  });
  return {
    text: [
      matching.length
        ? 'مرشحين للمراجعة حسب قائمة الرواكد · ' + scopeLabel(q.branch)
        : 'مفيش ترشيحات مطابقة في الجزء المتاح من قائمة الرواكد.',
      'أيام الركود حسب التقرير من آخر بيع أو شراء لو مفيش بيع مسجّل.',
      q.cosmetics ? 'التصنيف المبدئي عناية وإكسسوارات. أكّد النوع والحجم قبل التصميم.' : '',
      design && report.day !== cairoToday() ? 'حدّث ملف الرصيد قبل تجهيز الصور.' : '',
    ]
      .filter(Boolean)
      .join('\n'),
    source: 'رواكد المخازن · ' + report.day + ' · من أول ' + report.rows.length + ' سجل بالقائمة',
    table: matching.length
      ? table(
          [
            'الكود',
            'الصنف',
            'الفرع',
            'الرئيسي',
            'مخزن الدكتور',
            'الرصيد',
            'أيام الركود',
            'آخر بيع',
          ],
          matching.map((r) => [
            r.code,
            r.name,
            r.branch,
            num(r.main_qty),
            num(r.doctor_qty),
            num(r.qty),
            num(r.idle_days),
            r.last_sale || 'غير مسجل',
          ]),
          5
        )
      : undefined,
    products: design && report.day === cairoToday() ? products : undefined,
    choice: q,
  };
}

async function readOperations(
  key: Section,
  q: Choice,
  input: string,
  scope: Scope
): Promise<Outcome> {
  const today = cairoToday();
  const s = clean(input);
  const current = getPharmacyCycleRange(today);
  const prior = getPharmacyCycleRange(
    new Date(Date.parse(current.start) - 86400000).toISOString().slice(0, 10)
  );
  const prev = /السابقه|اللي فاتت|الماضيه|خلصت/.test(s);
  const cycle = prev ? prior : current;
  const anchor = prev ? prior.end : today;
  const month = cycle.end.slice(0, 7);
  const branch = q.branch;
  const label = scopeLabel(branch);
  if (key === 'small') {
    if (!scope.check('view_purchases') || !canAccessAccountRoute('/purchase-review', scope.id))
      throw Error('Denied');
    const { smallInvoices } = await import('./youssefSmallInvoices');
    scope.signal.throwIfAborted();
    return smallInvoices(q.purchasePeriod, branch, q.valueLimit);
  }
  if (key === 'idle') return idleReport(q, false);
  if (key === 'orders' || key === 'over') {
    const stock = await import('./inventory/stock');
    if (key === 'over') {
      const r = await stock.loadActionList('over', branch, 40);
      requireData(r?.day && r.rows.length);
      return {
        text: 'الأوفر ستوك · ' + label + ' · أول ' + r.rows.length + ' سجل',
        source: 'قائمة الزيادة · ' + r.day,
        table: table(
          ['كود', 'الصنف', 'الفرع', 'الرئيسي', 'مخزن الدكتور', 'الزيادة', 'قيمة الزيادة'],
          r.rows.map((x) => [
            x.code,
            x.name,
            x.branch,
            num(x.main_qty),
            num(x.doctor_qty),
            num(x.excess_qty),
            num(x.excess_value),
          ]),
          6
        ),
      };
    }
    const header = await stock.loadInventoryWorkspaceHeader(branch);
    requireData(header?.upload?.day && header.today === today);
    if (header.upload.day !== today)
      return {
        text:
          'آخر رصيد بتاريخ ' + header.upload.day + '. حدّث الرصيد قبل اقتراح كمية شراء أو تحويل.',
      };
    scope.signal.throwIfAborted();
    const coverDays = 21;
    const [plan, categories, { purchaseProposal, PURCHASE_DECISIONS }] = await Promise.all([
      stock.loadFullInventoryOrders({ branch, day: header.upload.day, budget: null, coverDays }),
      stock.loadPurchaseCategories(),
      import('./inventory/purchasePlan'),
    ]);
    const transfer = /تحويل/.test(s);
    const rows = plan.orders
      .filter((row) => inScope(branch, row.branch))
      .map((row) => ({ row, p: purchaseProposal(row, plan.cover_days, categories) }))
      .filter(({ row, p }) =>
        transfer
          ? row.verified_transfer_qty > 0
          : p.decision === 'buy' || p.decision === 'review' || p.decision === 'transfer'
      )
      .slice(0, 25);
    return {
      text:
        'اقتراح فقط · تغطية ' +
        fmt(plan.cover_days) +
        ' أيام بدون ميزانية محددة. ' +
        (rows.length
          ? 'أول ' + rows.length + ' قرار متاح. راجع التشغيلات والطلبات المفتوحة.'
          : 'مفيش قرارات مطابقة بالملف ده.'),
      source: 'الطلبية المرتبطة · ' + plan.day,
      table: rows.length
        ? table(
            [
              'كود',
              'الصنف',
              'الفرع',
              'المتاح',
              'تحويل وارد متحقق',
              'شراء مقترح',
              'القرار',
              'السبب',
            ],
            rows.map(({ row: r, p }) => [
              r.code,
              r.name,
              r.branch,
              num(r.usable_qty),
              num(r.verified_transfer_qty),
              p.decision === 'buy' ? num(p.qty) : '—',
              PURCHASE_DECISIONS[p.decision],
              p.reason,
            ]),
            transfer ? 4 : 5
          )
        : undefined,
    };
  }
  if (key === 'target' || key === 'ratings') {
    if (
      !scope.check('view_doctor_dashboard') ||
      !scope.check('view_sales_reports') ||
      !canAccessAccountRoute('/doctor-competition', scope.id)
    )
      return { text: 'القراءة دي محتاجة صلاحية تقارير المبيعات ومسابقة الدكاترة.' };
    if (key === 'target' && prev)
      return { text: 'توقع التارجت متاح للدورة الجارية بس. حدّد الدورة الحالية.' };
    const { loadDesignPack } = await import('./doctorCompetitionDesignPack');
    const pack = await loadDesignPack({
      mode: 'cycle',
      anchor,
      branches: branch ? [branch] : branches,
      branch,
      userBranch: scope.branch,
      includeTargetPace: key === 'target',
    });
    requireData(pack?.branches?.length && pack.period.start === cycle.start);
    const source =
      'تقرير مسابقة الدكاترة · آخر فاتورة ' +
      (pack.last_invoice_date || 'غير متاح') +
      ' · آخر استيراد ' +
      (pack.last_import_at || 'غير متاح');
    if (key === 'target') {
      const lines = pack.branches.map((x) => {
        const p = x.target_pace;
        if (
          !p ||
          !pack.last_invoice_date ||
          !Number.isFinite(p.sales) ||
          !p.target ||
          !p.elapsed_days ||
          !p.sales ||
          p.through >= today ||
          p.through > pack.last_invoice_date
        )
          return x.branch + ' · مفيش بيانات مؤكدة كافية للتوقع.';
        return (
          x.branch +
          ' حتى ' +
          p.through +
          ' · مبيعات ' +
          fmt(p.sales) +
          ' من ' +
          fmt(p.target) +
          ' ج (' +
          fmt(p.achieved_percent) +
          '٪)\nتوقع على الوتيرة الحالية ' +
          fmt(p.projected_percent) +
          '٪ · المطلوب يوميًا ' +
          fmt(p.required_daily) +
          ' ج'
        );
      });
      return { source, text: lines.join('\n\n') };
    }
    const rows = pack.branches.flatMap((x) =>
      x.doctors
        .filter((d) => d.staff_id && d.score_parts && d.competition_points != null)
        .slice()
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 5)
        .map((d) => [
          x.branch,
          d.name,
          num(d.rank),
          num(d.competition_points),
          num(d.sales_change_percent),
        ])
    );
    return {
      source,
      text:
        'ترتيب مسابقة الدكاترة داخل كل فرع · ' +
        cycle.start +
        ' إلى ' +
        anchor +
        '، للمراجعة فقط.' +
        (rows.length ? '' : ' النقاط المعتمدة غير متاحة.'),
      table: rows.length
        ? table(['الفرع', 'الاسم', 'الترتيب', 'النقاط', 'تغير البيع ٪'], rows, 3)
        : undefined,
    };
  }
  if (key === 'payroll' || key === 'overtime') {
    const people = namedStaff(input, scope.staff);
    if (people.length !== 1 || !people[0].id || (branch && !inScope(branch, people[0].branch)))
      return { text: 'اكتب الاسم الكامل زي دليل الموظفين وحدد الدورة. مش هخمن هوية الموظف.' };
    if (/شهر \d|20\d\d|شهر (?:اللي )?فات|يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر/.test(s))
      return { text: 'حدّد الدورة الحالية أو الدورة السابقة في طلب الراتب.' };
    const { getEmployeePayrollStatementV1 } = await import('./payroll/payrollStatementService');
    const record = await getEmployeePayrollStatementV1(people[0].id, month);
    requireData(record.staff?.id === people[0].id && record.cycle?.month_cycle === month);
    const source = 'بيان الموظف · ' + (record.generated_at || 'وقت الإصدار غير متاح');
    const title = people[0].name + ' · ' + record.cycle.start + ' إلى ' + record.cycle.end;
    if (key === 'overtime') {
      const ot = record.overtime;
      requireData(Number.isFinite(ot?.summary?.approved_hours) && Array.isArray(ot?.cases));
      const rows = ot.cases.filter((c) => c.status === 'approved');
      return {
        text: title + '\nالمعتمد ' + fmt(ot.summary.approved_hours) + ' ساعة',
        source,
        table: rows.length
          ? table(
              ['اليوم', 'الفرع', 'ساعات معتمدة', 'تاريخ الاعتماد'],
              rows.map((r) => [
                r.date,
                r.branch || 'غير متاح',
                num(r.overtime_hours),
                r.decided_at || 'غير متاح',
              ]),
              2
            )
          : undefined,
      };
    }
    const f = record.financial;
    requireData(f?.staff_id === people[0].id && f.month_cycle === month);
    return {
      text:
        title +
        '\nبيان الرواتب للمراجعة · الحالة ' +
        (f.ready_for_finalization ? 'جاهز للمراجعة النهائية' : 'راجع موانع الإقفال') +
        '\nالحوافز الآلية ' +
        fmt(f.earnings.automated_incentives_total) +
        ' ج · الخصومات ' +
        fmt(f.adjustments.deductions_total) +
        ' ج · الصافي المعروض ' +
        fmt(f.display_net_salary) +
        ' ج',
      source,
    };
  }
  if (key === 'held') {
    const { loadHeldInvoices, heldDeduction } = await import('./customerServiceTasks/heldInvoices');
    const report = await loadHeldInvoices();
    requireData(Array.isArray(report.rows));
    const rows = report.rows.filter(
      (x) =>
        x.state === 'open' &&
        inScope(branch, x.branch) &&
        Number.isFinite(x.hours) &&
        x.hours >= 24 &&
        !x.note?.trim()
    );
    return {
      text:
        'فواتير مفتوحة من ٢٤ ساعة كاملة بدون ملاحظة · ' +
        label +
        ' · ' +
        fmt(rows.length) +
        ' فاتورة. المبلغ حسب قرارات سجل المعلّقات فقط، وما اتسجلش خصم.',
      table: rows.length
        ? table(
            ['الفاتورة', 'الفرع', 'وقت البيع', 'الساعات', 'الصافي', 'المقترح بالسجل'],
            rows
              .slice(0, 40)
              .map((x) => [
                x.number,
                x.branch,
                x.at,
                num(x.hours),
                num(x.net),
                report.can_decide && Number.isFinite(x.pending) && Number.isFinite(x.deducted)
                  ? heldDeduction(x)
                  : 'يتطلب مراجعة',
              ]),
            3
          )
        : undefined,
    };
  }
  if (key === 'requests') {
    const { getCustomerRequestsCommandSummary } =
      await import('@/features/customer-requests/data/customerRequestsRepository');
    const r = await getCustomerRequestsCommandSummary(branch || 'all');
    requireData(Number.isFinite(r.open));
    return {
      text:
        'طلبات العملاء · ' +
        label +
        '\nمفتوحة ' +
        fmt(r.open) +
        ' · متأخرة ' +
        fmt(r.overdue) +
        ' · عاجلة ' +
        fmt(r.urgent) +
        ' · جاهزة ' +
        fmt(r.ready) +
        ' · غير متاح ' +
        fmt(r.not_available) +
        '\nابدأ بالعاجل ثم المتأخر. الحالات ممكن تتداخل.',
    };
  }
  if (key === 'followup') {
    const { loadOverview } = await import('./customerServiceTasks/api');
    const overview = await loadOverview(today, today);
    requireData(overview?.members?.length);
    return {
      text: 'متابعات خدمة العملاء لكل الفروع · ' + today,
      table: table(
        ['الاسم', 'المهام', 'تمت', 'بدون رد', 'شكاوى'],
        overview.members
          .slice(0, 30)
          .map((r) => [r.name, num(r.tasks), num(r.done), num(r.no_answer), num(r.complaints)]),
        2
      ),
    };
  }
  if (key === 'audits') {
    const api = await import('./inventory/weeklyInventoryCounts');
    const sessions = await api.listWeeklyCountSessions(branch);
    const latest = sessions.find((x) => x.status === 'submitted' || x.status === 'closed');
    if (!latest) return { text: 'مفيش جرد أسبوعي مُسلّم ظاهر ضمن آخر الجلسات.' };
    scope.signal.throwIfAborted();
    const rows = await api.listWeeklyCountItems(latest.id);
    requireData(rows.length);
    const diffs = rows
      .filter((r) => Number.isFinite(r.difference) && r.difference !== 0)
      .slice(0, 40);
    return {
      text:
        'آخر جرد أسبوعي مسلّم · ' +
        latest.branch +
        ' · ' +
        latest.week_start +
        ' · الموجب زيادة والسالب عجز.' +
        (diffs.length ? ' أول فروق مسجلة.' : ' مفيش فروق محددة في الجزء المتاح.'),
      table: diffs.length
        ? table(
            ['كود', 'الصنف', 'المتوقع', 'الفعلي', 'الفرق'],
            diffs.map((r) => [
              r.product_code || '—',
              r.item_name || '—',
              num(r.expected_qty),
              num(r.actual_qty),
              num(r.difference),
            ]),
            4
          )
        : undefined,
    };
  }
  if (key === 'medicines') {
    const { readIncentiveList } = await import('./readModels/youssefIncentiveList');
    const rows = await readIncentiveList(branch, today);
    return {
      text:
        'اللستة النشطة · ' +
        label +
        ' · أول ' +
        fmt(rows.length) +
        ' بند بالاسم. دي القواعد المسجلة، تسوية الموظف في بيان الراتب.',
      table: table(
        ['كود', 'الصنف', 'النطاق', 'الحافز المسجل'],
        rows.map((r) => [
          r.product_code || '—',
          r.product_name,
          r.branch || 'كل الفروع',
          r.incentive_type === 'percent'
            ? fmt(r.incentive_percent) + '٪'
            : fmt(r.incentive_value) + ' ج',
        ])
      ),
    };
  }
  const { loadOwnerTasks } = await import('./gmOwnerTasks');
  const tasks = await loadOwnerTasks(today);
  const decisions = tasks.find((t) => t.key === 'decisions');
  const pending = tasks.find((t) => t.key === 'held_invoices');
  requireData(decisions || pending);
  return {
    text:
      'المراجعة اليومية · ' +
      today +
      '\nإجازات تنتظر قرار ' +
      fmt(decisions?.detail.leaves) +
      ' · حركات موظفين ' +
      fmt(decisions?.detail.points) +
      '\nفواتير معلقة ' +
      fmt(pending?.detail.pending) +
      ' · تحتاج متابعة ' +
      fmt(pending?.detail.follow),
  };
}
export async function operations(
  key: Section,
  choice: Choice,
  input: string,
  scope: Scope
): Promise<Outcome> {
  const [title, permission, path] = sections[key];
  if (
    normalizeRole(scope.role) !== 'general_manager' ||
    !scope.check('view_executive_dashboard') ||
    !scope.check(permission) ||
    !canAccessAccountRoute(path, scope.id)
  )
    throw new Error('Denied');
  scope.signal.throwIfAborted();
  const result = await readOperations(key, choice, input, scope);
  scope.signal.throwIfAborted();
  return { ...result, source: (result.source || title) + ' · وقت القراءة ' + stamp() };
}
