import { buildActionWorkbook, type ActionWorkbook, type XCol } from './actionExcel';
import {
  BRANCH_OWNER,
  download,
  loadActionList,
  type ActionList,
  type ActionListRow,
  type InvDead,
  type InvExpiryStore,
  type InvNearExpiry,
  type InvOver,
} from './stock';
import {
  decideDead,
  decideExpiryStore,
  decideNearExpiry,
  decideOver,
  realSupplier,
  type Decision,
  type DecisionKey,
} from './stockDecisions';

// تعريف كل قايمة من الأربعة للإكسيل: الأعمدة، والقرار، والفلوس اللي بتتجمع، والقواعد اللي بتتكتب في «إزاي اتحسب».

type Spec<T> = Omit<ActionWorkbook<T>, 'day' | 'branchLabel' | 'salesSince' | 'rows' | 'decide'> & {
  decide: (r: T, salesSince?: string | null) => Decision;
  text: (r: T) => string;
  transferStock?: (r: T) => {
    sourceBranch: string; targetBranch: string;
    sourceMain: number | null; sourceWarehouseName: string; sourceWarehouse: number | null; sourceTotal: number;
    targetMain: number | null; targetWarehouseName: string; targetWarehouse: number | null; targetTotal: number;
  };
};

const branch = <T extends { branch: string }>(): XCol<T> => ({
  header: 'الفرع',
  width: 11,
  type: 'text',
  value: (r) => r.branch,
});
const name = <T extends { name: string | null; code: string }>(): XCol<T> => ({
  header: 'الصنف',
  width: 36,
  type: 'text',
  value: (r) => r.name ?? r.code,
});
const code = <T extends { code: string }>(): XCol<T> => ({
  header: 'الكود',
  width: 9,
  type: 'text',
  value: (r) => r.code,
});

const otherBranch = (branchName: string) =>
  branchName.includes('شكري') ? 'فرع الشامي' : 'فرع شكري';
const warehouseName = (branchName: string) =>
  'مخزن ' + (BRANCH_OWNER[branchName] || branchName.replace('فرع ', ''));

const dead: Spec<InvDead> = {
  title: 'الرواكد',
  definition:
    'عليه رصيد ومااتباعش ولا مرة في ٩٠ يوم (ومادخلش جديد آخر ٣٠ يوم). مترتبة بالأولوية وبعدين بالقيمة.',
  moneyLabel: 'القيمة (تكلفة)',
  money: (r) => Number(r.value) || 0,
  branch: (r) => r.branch,
  supplier: (r) => realSupplier(r.supplier),
  expiryDays: (r) => r.expiry_days,
  item: (r) => ({ name: r.name, code: r.code, qty: r.qty, expiry: r.nearest_expiry }),
  transferStock: (r) => ({ sourceBranch:r.branch,targetBranch:otherBranch(r.branch),sourceMain:r.main_qty??null,sourceWarehouseName:warehouseName(r.branch),sourceWarehouse:r.doctor_qty??null,sourceTotal:r.qty,targetMain:r.other_main_qty??null,targetWarehouseName:warehouseName(otherBranch(r.branch)),targetWarehouse:r.other_doctor_qty??null,targetTotal:r.other_qty }),
  decide: (r, since) => decideDead(r, since),
  text: (r) => `${r.code} ${r.name} ${r.company ?? ''} ${r.supplier ?? ''}`,
  cols: [
    branch(),
    name(),
    code(),
    { header: 'الشركة', width: 16, type: 'text', value: (r) => r.company },
    { header: 'إجمالي الفرع', width: 10, type: 'qty', value: (r) => r.qty, sum: true },
    { header: 'رصيد الصيدلية', width: 10, type: 'qty', value: (r) => r.main_qty ?? null, sum: true },
    { header: 'رصيد مخزن الفرع', width: 12, type: 'qty', value: (r) => r.doctor_qty ?? null, sum: true },
    { header: 'الفرع الآخر', width: 13, type: 'text', value: (r) => otherBranch(r.branch) },
    { header: 'إجمالي الفرع الآخر', width: 12, type: 'qty', value: (r) => r.other_qty, sum: true },
    { header: 'سعر التكلفة', width: 10, type: 'money', value: (r) => r.cost },
    { header: 'القيمة (تكلفة)', width: 12, type: 'money', value: (r) => r.value, sum: true },
    { header: 'آخر بيع', width: 11, type: 'date', value: (r) => r.last_sale },
    { header: 'واقف من (يوم)', width: 9, type: 'days', value: (r) => r.idle_days },
    { header: 'آخر شرا', width: 11, type: 'date', value: (r) => r.last_buy },
    { header: 'أقرب صلاحية', width: 11, type: 'date', value: (r) => r.nearest_expiry },
    { header: 'باقي (يوم)', width: 8, type: 'days', value: (r) => r.expiry_days },
    { header: 'المورد', width: 18, type: 'text', value: (r) => r.supplier },
    { header: 'المكان', width: 10, type: 'text', value: (r) => r.location },

    {
      header: 'الفرع التاني: بيبيع في الشهر',
      width: 10,
      type: 'num',
      value: (r) => r.other_rate30,
    },

    { header: 'الفرع التاني: آخر بيع', width: 11, type: 'date', value: (r) => r.other_last_sale },
  ],
  rules: [
    'الراكد = عليه رصيد في المخزن الرئيسي أو مخزن الدكتور، ومااتباعش ولا علبة في آخر ٩٠ يوم، ومادخلوش شرا جديد في آخر ٣٠ يوم.',
    '«آخر بيع» من بيانات البيع بالصنف (من غير التحويلات ١٧٠/١٠). لو فاضي يبقى مااتباعش من أول البيانات.',
    'القرار بالترتيب: صلاحيته خلصت ← اسحبيه. عليه طلب عميل ← كلّمي العميل. الفرع التاني بيبيعه ← حوّلي اللي يكفيه شهرين. صلاحيته في ٦ شهور ← مرتجع. مااتباعش خالص وقيمته ٣٠٠ ج أو أكتر ← مرتجع أو تبديل. اتباع قبل كده وقيمته ٣٠٠ ج أو أكتر ← أولوية صرف. أقل من ٣٠٠ ج ← سيبيه على الرف وماتطلبيهوش.',
  ],
};

const over: Spec<InvOver> = {
  title: 'الأوفر ستوك',
  definition: 'الرصيد بيكفي أكتر من ٤ شهور على معدل البيع. «الزيادة» = اللي فوق شهرين بيع.',
  moneyLabel: 'قيمة الزيادة',
  money: (r) => Number(r.excess_value) || 0,
  branch: (r) => r.branch,
  supplier: (r) => realSupplier(r.supplier),
  expiryDays: (r) => r.expiry_days,
  item: (r) => ({ name: r.name, code: r.code, qty: r.qty, expiry: r.nearest_expiry }),
  transferStock: (r) => ({ sourceBranch:r.branch,targetBranch:otherBranch(r.branch),sourceMain:r.main_qty??null,sourceWarehouseName:warehouseName(r.branch),sourceWarehouse:r.doctor_qty??null,sourceTotal:r.qty,targetMain:r.other_main_qty??null,targetWarehouseName:warehouseName(otherBranch(r.branch)),targetWarehouse:r.other_doctor_qty??null,targetTotal:r.other_qty }),
  decide: (r) => decideOver(r),
  text: (r) => `${r.code} ${r.name} ${r.company ?? ''} ${r.supplier ?? ''}`,
  cols: [
    branch(),
    name(),
    code(),
    { header: 'الشركة', width: 16, type: 'text', value: (r) => r.company },
    { header: 'إجمالي الفرع', width: 10, type: 'qty', value: (r) => r.qty, sum: true },
    { header: 'رصيد الصيدلية', width: 10, type: 'qty', value: (r) => r.main_qty ?? null, sum: true },
    { header: 'رصيد مخزن الفرع', width: 12, type: 'qty', value: (r) => r.doctor_qty ?? null, sum: true },
    { header: 'الفرع الآخر', width: 13, type: 'text', value: (r) => otherBranch(r.branch) },
    { header: 'إجمالي الفرع الآخر', width: 12, type: 'qty', value: (r) => r.other_qty, sum: true },
    { header: 'بيتباع في الشهر', width: 9, type: 'num', value: (r) => r.rate30 },
    { header: 'بيكفي (يوم)', width: 9, type: 'days', value: (r) => r.cover_days },
    { header: 'الزيادة (علبة)', width: 9, type: 'qty', value: (r) => r.excess_qty, sum: true },
    { header: 'قيمة الزيادة', width: 12, type: 'money', value: (r) => r.excess_value, sum: true },
    { header: 'قيمة الرصيد كله', width: 12, type: 'money', value: (r) => r.value, sum: true },
    { header: 'آخر بيع', width: 11, type: 'date', value: (r) => r.last_sale },
    { header: 'آخر شرا', width: 11, type: 'date', value: (r) => r.last_buy },
    { header: 'أقرب صلاحية', width: 11, type: 'date', value: (r) => r.nearest_expiry },
    { header: 'مش هيخلص قبل الصلاحية', width: 10, type: 'qty', value: (r) => r.risk_qty || null },
    { header: 'المورد', width: 18, type: 'text', value: (r) => r.supplier },

    {
      header: 'الفرع التاني: بيبيع في الشهر',
      width: 10,
      type: 'num',
      value: (r) => r.other_rate30,
    },
    {
      header: 'الفرع التاني: بيكفي (يوم)',
      width: 10,
      type: 'days',
      value: (r) => r.other_cover_days,
    },
  ],
  rules: [
    'معدل البيع = ٦٠٪ من بيع آخر ٣٠ يوم + ٤٠٪ من متوسط آخر ٩٠ يوم (عشان الموسم ما يضحكش علينا).',
    'القرار بالترتيب: جزء مش هيخلص قبل الصلاحية بشهر ← حوّليه لو الفرع التاني بيبيعه، أو مرتجع. الفرع التاني رصيده أقل من شهر ← حوّلي اللي يكفيه شهر ونص. اتشرى في آخر ٣٠ يوم والزيادة ٥٠٠ ج أو أكتر ← راجعي الطلبية مع المشتريات. غير كده ← وقفي طلبه لحد التاريخ اللي الرصيد يرجع فيه لشهرين.',
  ],
};

const nearExpiry: Spec<InvNearExpiry> = {
  title: 'قرب الانتهاء',
  definition:
    'التشغيلات اللي صلاحيتها في ٦ شهور في المخزن الرئيسي ومخزن الدكتور. «مش هيتباع» = الكمية اللي فوق معدل البيع لحد قبل الانتهاء بشهر.',
  moneyLabel: 'قيمة اللي مش هيتباع',
  money: (r) => Number(r.risk_value) || 0,
  branch: (r) => r.branch,
  supplier: (r) => realSupplier(r.supplier),
  expiryDays: (r) => r.days,
  item: (r) => ({ name: r.name, code: r.code, qty: r.qty, expiry: r.expiry }),
  decide: (r) => decideNearExpiry(r),
  text: (r) => `${r.code} ${r.name} ${r.supplier ?? ''} ${r.store} ${r.company ?? ''}`,
  cols: [
    branch(),
    name(),
    code(),
    { header: 'المخزن', width: 14, type: 'text', value: (r) => r.store },
    { header: 'المكان', width: 10, type: 'text', value: (r) => r.location },
    { header: 'الصلاحية', width: 11, type: 'date', value: (r) => r.expiry },
    { header: 'باقي (يوم)', width: 8, type: 'days', value: (r) => r.days },
    { header: 'كمية التشغيلة', width: 9, type: 'qty', value: (r) => r.qty, sum: true },
    { header: 'رصيد الفرع كله', width: 9, type: 'qty', value: (r) => r.branch_qty },
    { header: 'بيتباع في الشهر', width: 9, type: 'num', value: (r) => r.rate30 },
    { header: 'آخر بيع', width: 11, type: 'date', value: (r) => r.last_sale },
    { header: 'مش هيتباع (علبة)', width: 9, type: 'qty', value: (r) => r.risk_qty, sum: true },
    {
      header: 'قيمة اللي مش هيتباع',
      width: 12,
      type: 'money',
      value: (r) => r.risk_value,
      sum: true,
    },
    { header: 'قيمة التشغيلة', width: 12, type: 'money', value: (r) => r.value, sum: true },
    { header: 'المورد', width: 18, type: 'text', value: (r) => r.supplier },
    {
      header: 'الفرع التاني: بيبيع في الشهر',
      width: 10,
      type: 'num',
      value: (r) => r.other_rate30,
    },
    { header: 'رصيد الفرع الآخر', width: 12, type: 'qty', value: (r) => r.other_qty },

  ],
  rules: [
    'كل سطر تشغيلة (صلاحية) لوحدها. «مش هيتباع» = كمية التشغيلة ناقص (معدل البيع × الأيام اللي فاضلة لحد قبل الانتهاء بشهر).',
    'القرار بالترتيب: خلصت ← اسحبيها. هتتباع في ميعادها ← اصرفيها الأول (FEFO). الفرع التاني يقدر يبيعها قبل ما تخلص ← حوّليها. فاضل شهرين أو أكتر ← مرتجع للمورد. أقل من شهرين ← صرف فوري (عرض أو خصم وأولوية للدكاترة).',
  ],
};

const expiryStore: Spec<InvExpiryStore> = {
  title: 'مخزن الإكسبير',
  definition: 'اللي في مخزن الإكسبير بقيمته ومورده، عشان يرجع للمورد أو يتعدم.',
  moneyLabel: 'القيمة (تكلفة)',
  money: (r) => Number(r.value) || 0,
  branch: (r) => r.branch,
  supplier: (r) => realSupplier(r.supplier),
  item: (r) => ({ name: r.name, code: r.code, qty: r.qty, expiry: r.expiry }),
  decide: (r) => decideExpiryStore(r),
  text: (r) => `${r.code} ${r.name} ${r.supplier ?? ''} ${r.company ?? ''}`,
  cols: [
    branch(),
    name(),
    code(),
    { header: 'المخزن', width: 14, type: 'text', value: (r) => r.store },
    { header: 'الشركة', width: 16, type: 'text', value: (r) => r.company },
    { header: 'الكمية', width: 8, type: 'qty', value: (r) => r.qty, sum: true },
    { header: 'القيمة (تكلفة)', width: 12, type: 'money', value: (r) => r.value, sum: true },
    { header: 'أقدم صلاحية', width: 11, type: 'date', value: (r) => r.expiry },
    { header: 'أحدث صلاحية', width: 11, type: 'date', value: (r) => r.max_expiry },
    { header: 'آخر شرا', width: 11, type: 'date', value: (r) => r.last_buy },
    { header: 'المورد', width: 22, type: 'text', value: (r) => r.supplier },
    { header: 'رصيده على الرف', width: 9, type: 'qty', value: (r) => r.shelf_qty },
    { header: 'بيتباع في الشهر', width: 9, type: 'num', value: (r) => r.rate30 },
    { header: 'آخر بيع', width: 11, type: 'date', value: (r) => r.last_sale },
  ],
  rules: [
    'القرار بالترتيب: فيه تشغيلة صلاحيتها لسه بعد ٣ شهور ← اتأكدي، ممكن تكون اتحطت في مخزن الإكسبير غلط وترجع للبيع. ليه مورد مسجل ← مرتجع للمورد. من غير مورد ← كلّمي الشركة أو اعدميه بمحضر.',
  ],
};

export const SPECS: { [L in ActionList]: Spec<ActionListRow[L]> } = {
  dead,
  over,
  near_expiry: nearExpiry,
  expiry_store: expiryStore,
};

const cairoToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

export function matchesActionDecision(decision: Decision, filter: DecisionKey | 'urgent') {
  return filter === 'urgent' ? decision.urgency === 1 : decision.key === filter;
}

/** بيجيب القايمة كلها من السيرفر (لو التحديث متطبق) وبيعمل الإكسيل. */
export async function exportActionList<L extends ActionList>(opts: {
  list: L;
  branch: string | null;
  day: string | null;
  q: string;
  decisionFilter?: DecisionKey | 'urgent' | null;
  /** اللي في الصفحة: بيستخدم لو القايمة الكاملة مش متاحة. */
  fallbackRows: ActionListRow[L][];
  salesSince?: string | null;
}): Promise<{ rows: number; full: boolean }> {
  const spec = SPECS[opts.list] as unknown as Spec<ActionListRow[L]>;
  const full = await loadActionList(opts.list, opts.branch);
  const since = full?.sales_since ?? opts.salesSince ?? null;
  const term = opts.q.trim().toLowerCase();
  const filter = opts.decisionFilter;
  const rows = (full?.rows ?? opts.fallbackRows).filter((r) => {
    if (!term && !filter) return true;
    const decision = spec.decide(r, since);
    return (
      (!filter || matchesActionDecision(decision, filter)) &&
      (!term || `${spec.text(r)} ${decision.label}`.toLowerCase().includes(term))
    );
  });
  const blob = await buildActionWorkbook<ActionListRow[L]>({
    ...spec,
    day: opts.day,
    branchLabel: (opts.branch ?? 'الفرعين') + (term ? ` · بحث: «${opts.q.trim()}»` : ''),
    salesSince: since,
    rows,
    decide: (r) => spec.decide(r, since),
  });
  download(
    blob,
    `${spec.title}${opts.branch ? `-${opts.branch.replace('فرع ', '')}` : ''}-${cairoToday()}.xlsx`
  );
  return { rows: rows.length, full: !!full };
}
