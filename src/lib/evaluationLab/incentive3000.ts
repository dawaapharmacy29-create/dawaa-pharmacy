import { clamp100, type AxisResult } from './scoring';
import type { LabAxisKey } from './catalog';
import type { EarnedIncentive } from './earnedIncentive';
import { branchKey, cairoWallMs } from './hourlyTarget';

// v8.0 (owner decision 2026-12-27): the doctor's incentive is 3000 EGP at most, five items paid in EGP by
// their own tiers, all multiplied by the days he really attended. No personal sales target: the sales item is
// the branch's, so doctors do not compete for customers. The doctor's own selling is his average invoice
// against the same branch and hours in the two cycles before. Lateness, absence and uniform are deductions in
// payroll, never here. Customer requests left the scheme the same day (most are posted without a doctor's
// name) and their 300 EGP went to the other items. Pure: no I/O. Applies from the cycle that opened on 2026-12-26.

export const INCENTIVE_3000_MAX = 3000;

interface Tier { min: number; amount: number }
const TIERS = {
  sales: [{ min: 100, amount: 1000 }, { min: 95, amount: 600 }, { min: 90, amount: 400 }],
  review: [{ min: 90, amount: 600 }, { min: 85, amount: 400 }, { min: 80, amount: 200 }],
  followups: [{ min: 100, amount: 400 }, { min: 95, amount: 300 }, { min: 90, amount: 200 }, { min: 85, amount: 100 }],
  avgInvoice: [{ min: 100, amount: 400 }, { min: 95, amount: 300 }, { min: 90, amount: 200 }, { min: 85, amount: 100 }],
} as const satisfies Record<string, readonly Tier[]>;

/** Days attended in the cycle, approved leave included, → share of the incentive. */
export const PRESENCE_TIERS: ReadonlyArray<{ min: number; factor: number }> = [
  { min: 22, factor: 1 },
  { min: 18, factor: 0.8 },
  { min: 15, factor: 0.6 },
  // 40% for 12–14 days is what the owner approved for December 2026.
  { min: 12, factor: 0.4 },
  { min: 0, factor: 0 },
];

/** Below this share of the branch's follow-up target nobody is paid for follow-ups. */
export const BRANCH_FOLLOWUP_FLOOR = 75;

/** One invoice counts in the average up to this much, so a few big ones do not decide the item. */
export const AVG_INVOICE_CAP = 3000;
/** An hour with fewer earlier invoices than this is read from the whole branch. */
const MIN_HOUR_INVOICES = 20;

export interface Incentive3000Rules {
  /** Follow-up requests the whole branch must post in the cycle. */
  branchFollowups: number;
  /** Follow-up requests per shift the doctor worked. */
  followupsPerShift: number;
  /** December 2026 only: the cameras were not reviewed, so their money sits on the conversations. */
  camerasOnConversations?: boolean;
}
const STANDARD_RULES: Incentive3000Rules = { branchFollowups: 1300, followupsPerShift: 10 };
/** December 2026 targets, to try the items on a full real cycle. It was paid by hand on the earlier item values. */
export const DECEMBER_2026_RULES: Incentive3000Rules = { branchFollowups: 1000, followupsPerShift: 7, camerasOnConversations: true };
export const incentive3000RulesFor = (cycleStart: string | null | undefined): Incentive3000Rules =>
  cycleStart === '2026-11-26' ? DECEMBER_2026_RULES : STANDARD_RULES;

/** Paid outside this scheme: د علياء (customer-service lead) and محمد عمر (assistant scored with the doctors). */
export const OUTSIDE_INCENTIVE_3000_IDS: ReadonlySet<string> = new Set([
  '43c5a028-9fcc-419b-8453-2ae0b43a9707',
  '819cd80a-4105-41c6-899f-d4def52c9510',
]);

export type Incentive3000Key = Extract<LabAxisKey, 'branch_target' | 'conversation_quality' | 'invoice_review' | 'followup_requests' | 'avg_invoice_target'>;

export interface Incentive3000Input {
  /** Share of the cycle the evidence covers; counts and days are projected to its end. */
  cycleShare: number;
  /** Branch sales against its target so far (%), null without a target. */
  branchSalesPct: number | null;
  /** Averages out of 100; null when not enough was reviewed. */
  conversations: number | null;
  cameras: number | null;
  /** The doctor's own follow-ups and the whole branch's; null when unreadable. */
  followups: number | null;
  branchFollowups: number | null;
  /** His average invoice and what the same branch and hours averaged before; null when unreadable or too few. */
  avgInvoice: { average: number; expected: number } | null;
  avgInvoiceMissing?: string;
  workedDays: number;
  /** Approved leave days without a punch: they count for attendance, not for the follow-up target. */
  leaveDays?: number;
}

export interface Incentive3000Item { key: Incentive3000Key; amount: number; max: number; value: number | null; basis: string; missing?: string;
  /** What was asked (follow-ups), and the average invoice as a share of what it is compared with: read by the statement. */
  target?: number; percent?: number }
export interface Incentive3000 {
  items: Incentive3000Item[];
  /** Sum of the items before the attendance factor. */
  beforePresence: number;
  presence: { days: number; leaveDays: number; projectedDays: number; factor: number };
  total: number;
}

// Tiers are read on the one-decimal number people see, so 84.97 (shown 85.0) is paid as 85.
const shown = (value: number) => Math.round(value * 10) / 10;
const amountOf = (tiers: readonly Tier[], value: number) => tiers.find((tier) => value >= tier.min)?.amount ?? 0;
const ar = (value: number) => Math.round(value).toLocaleString('ar-EG');
export const presenceFactorFor = (days: number) => PRESENCE_TIERS.find((tier) => days >= tier.min)?.factor ?? 0;

interface AvgInvoiceRow { branch: string | null; net: number; at?: string | null }
const hourOf = (at: string | null | undefined) => { const wall = at ? cairoWallMs(at) : null; return wall === null ? null : new Date(wall).getUTCHours(); };

/** The doctor's average invoice against what the same branches averaged at the same hours in `earlier`. */
export function avgInvoiceAgainstHours(own: readonly AvgInvoiceRow[], earlier: readonly AvgInvoiceRow[]): { average: number; expected: number } | null {
  const sums = new Map<string, { sum: number; count: number }>();
  const add = (key: string, net: number) => { const row = sums.get(key) || { sum: 0, count: 0 }; row.sum += net; row.count += 1; sums.set(key, row); };
  for (const inv of earlier) {
    if (inv.net <= 0) continue;
    const net = Math.min(inv.net, AVG_INVOICE_CAP);
    const hour = hourOf(inv.at);
    add(branchKey(inv.branch), net);
    if (hour !== null) add(`${branchKey(inv.branch)}|${hour}`, net);
  }
  let average = 0, expected = 0, count = 0;
  for (const inv of own) {
    if (inv.net <= 0) continue;
    const branch = sums.get(branchKey(inv.branch));
    if (!branch) continue;
    const hour = sums.get(`${branchKey(inv.branch)}|${hourOf(inv.at)}`);
    const base = hour && hour.count >= MIN_HOUR_INVOICES ? hour : branch;
    average += Math.min(inv.net, AVG_INVOICE_CAP);
    expected += base.sum / base.count;
    count += 1;
  }
  return count ? { average: average / count, expected: expected / count } : null;
}

export function incentive3000(input: Incentive3000Input, rules: Incentive3000Rules = STANDARD_RULES): Incentive3000 {
  const share = Math.min(1, Math.max(0.01, input.cycleShare));
  const expected = share < 1 ? ' (متوقع لآخر الدورة)' : '';
  const reviewScale = rules.camerasOnConversations ? 2 : 1;
  const items: Incentive3000Item[] = [];

  const sales = input.branchSalesPct === null ? null : shown(input.branchSalesPct);
  items.push(sales === null
    ? { key: 'branch_target', amount: 0, max: 1000, value: null, basis: '', missing: 'مفيش تارجت مبيعات متسجل للفرع' }
    : { key: 'branch_target', amount: amountOf(TIERS.sales, sales), max: 1000, value: sales, basis: `مبيعات الفرع ${sales}٪ من التارجت · ٩٠٪ = ٤٠٠ ج، ٩٥٪ = ٦٠٠ ج، ١٠٠٪ = ١٬٠٠٠ ج` });

  const review = (key: 'conversation_quality' | 'invoice_review', average: number | null, scale: number, missing: string): Incentive3000Item => {
    const max = 600 * scale;
    if (average === null) return { key, amount: 0, max, value: null, basis: '', missing };
    const value = shown(average);
    return { key, amount: amountOf(TIERS.review, value) * scale, max, value, basis: `متوسط ${value} من ١٠٠ · ٨٠ = ${ar(200 * scale)} ج، ٨٥ = ${ar(400 * scale)} ج، ٩٠ = ${ar(max)} ج` };
  };
  items.push(review('conversation_quality', input.conversations, reviewScale, 'لسه ما اتراجعش عدد محادثات كفاية'));
  if (!rules.camerasOnConversations) items.push(review('invoice_review', input.cameras, 1, 'لسه ما اتراجعش بيع كفاية على الكاميرات'));

  if (input.followups === null || input.branchFollowups === null) {
    items.push({ key: 'followup_requests', amount: 0, max: 400, value: null, basis: '', missing: 'سجل طلبات المتابعة مش متاح للقراءة' });
  } else {
    const target = rules.followupsPerShift * input.workedDays;
    const own = target > 0 ? shown((input.followups / target) * 100) : 0;
    const branch = shown((input.branchFollowups / share / rules.branchFollowups) * 100);
    const branchShare = branch < BRANCH_FOLLOWUP_FLOOR ? 0 : Math.min(1, input.branchFollowups / share / rules.branchFollowups);
    items.push({
      key: 'followup_requests', amount: amountOf(TIERS.followups, own) * branchShare, max: 400, value: input.followups, target,
      basis: `${ar(input.followups)} متابعة من ${ar(target)} المطلوبة في ${ar(input.workedDays)} شيفت (${own}٪) · الفرع حقق ${branch}٪ من ${ar(rules.branchFollowups)}${expected}`
        + (branchShare ? '' : ` · الفرع أقل من ${BRANCH_FOLLOWUP_FLOOR}٪ فالبند صفر`),
    });
  }

  if (!input.avgInvoice || input.avgInvoice.expected <= 0) {
    items.push({ key: 'avg_invoice_target', amount: 0, max: 400, value: null, basis: '', missing: input.avgInvoiceMissing || 'فواتير الدورتين اللي فاتوا مش متاحة للقراءة' });
  } else {
    const { average, expected } = input.avgInvoice;
    const pct = shown((average / expected) * 100);
    items.push({
      key: 'avg_invoice_target', amount: amountOf(TIERS.avgInvoice, pct), max: 400, value: Math.round(average), percent: pct,
      basis: `متوسط فاتورتك ${ar(average)} ج، ومتوسط الفرع في نفس ساعاتك آخر دورتين ${ar(expected)} ج (${pct}٪) · أي فاتورة فوق ${ar(AVG_INVOICE_CAP)} ج بتتحسب ${ar(AVG_INVOICE_CAP)}`,
    });
  }

  const leaveDays = input.leaveDays ?? 0;
  const projectedDays = Math.round((input.workedDays + leaveDays) / share);
  const factor = presenceFactorFor(projectedDays);
  const beforePresence = items.reduce((sum, item) => sum + item.amount, 0);
  return { items, beforePresence, presence: { days: input.workedDays, leaveDays, projectedDays, factor }, total: Math.round(beforePresence * factor) };
}

/** The scheme in the shape payroll approval saves: branch sales as the bonus, everything else as performance. */
export function earnedFrom3000(result: Incentive3000, branchSalesPct: number | null, absenceDays: number): EarnedIncentive {
  const sales = result.items.find((item) => item.key === 'branch_target')?.amount ?? 0;
  const bonus = Math.round(sales * result.presence.factor);
  const percent = Math.round((result.total / INCENTIVE_3000_MAX) * 1000) / 10;
  return {
    score: percent, tierLabel: 'نظام الـ3000', tierPercent: percent, branchAchievement: branchSalesPct, branchFactor: sales / 1000,
    absenceDays, absenceCut: 0, performance: result.total - bonus, bonus, total: result.total, next: null, hours: null, scheme3000: result,
  };
}

/** The five paid axes read as their money: score = paid ÷ the item's maximum. */
export function axesFrom3000(axes: readonly AxisResult[], result: Incentive3000): AxisResult[] {
  return axes.map((axis) => {
    const item = result.items.find((row) => row.key === axis.key);
    if (!item) return axis;
    if (item.missing) return { ...axis, status: 'not_measurable', value: null, score: null, basis: '', reason: item.key !== 'branch_target' && item.key !== 'avg_invoice_target' && axis.reason ? axis.reason : item.missing };
    return { ...axis, status: 'measured', value: item.value, score: Math.round(clamp100((item.amount / item.max) * 100) * 10) / 10,
      basis: `${ar(item.amount)} من ${ar(item.max)} ج · ${item.basis}`, reason: undefined };
  });
}
