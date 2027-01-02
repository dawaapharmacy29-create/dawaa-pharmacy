import { branches, cairoToday, type Branch } from './youssefConversation';
import { auditMonths } from './purchaseReview/dailyCashAudit';
import { accountantSyncStale, loadAccountantReport } from './accountantReport';
import { addDays } from './shiftHandoverLedger';
import { getPharmacyCycleRange } from './pharmacy-cycle';
import {
  moneyReport,
  supplierReport,
  teamReport,
  week,
  type FollowTab,
  type WatchReport,
} from './youssefFollow';

export type FollowResult = { branch: NonNullable<Branch>; report: WatchReport | null };
const optional = <T>(p: Promise<T>) => p.catch(() => null);

// Only the open section reads its sources. Share the same accounting snapshot across branches.
export async function loadFollow(tab: FollowTab, branch: Branch): Promise<FollowResult[]> {
  const today = cairoToday(),
    chosen = branches.filter((b) => !branch || b === branch);
  const collect = (read: (b: NonNullable<Branch>) => WatchReport | Promise<WatchReport>) =>
    Promise.all(
      chosen.map(async (b) => ({
        branch: b,
        report: await optional(Promise.resolve().then(() => read(b))),
      })),
    );
  if (tab === 'team') {
    const [{ getBranchAttendanceRoster }, { loadBranchPerformanceWindow }] = await Promise.all([
      import('./attendance/attendanceBreakdownService'),
      import('./evaluations/doctorDecisionDataService'),
    ]);
    return collect(async (b) => {
      const roster = (day: string) =>
        optional(getBranchAttendanceRoster(b, week(day).from, week(day).to));
      const [current, previous, performance] = await Promise.all([
        roster(today),
        roster(addDays(today, -7)),
        optional(
          loadBranchPerformanceWindow({
            branch: b,
            cycleLabel: getPharmacyCycleRange(today).end.slice(0, 7),
            force: true,
          }),
        ),
      ]);
      return teamReport(
        current,
        previous,
        performance?.status === 'available' ? performance.value : null,
        b,
        today,
      );
    });
  }
  // Previous dates provide settlement context for tracked days at a month boundary.
  const months = auditMonths(addDays(today, -24).slice(0, 7), week(today).to.slice(0, 7));
  const ledger = () =>
    Promise.all(
      months.map(async (m) => {
        const r = await loadAccountantReport(m);
        if (r.month !== m || r.today !== today) throw Error('unexpected period');
        return r;
      }),
    );
  if (tab === 'vendors') {
    const { loadPurchaseReview } = await import('./purchaseReview/api');
    const [data, reports] = await Promise.all([loadPurchaseReview(null), optional(ledger())]);
    const stale = reports?.some((r) => !!r.last_error || accountantSyncStale(r.synced_at)) ?? false;
    return collect((b) => supplierReport(data, reports, b, today, stale));
  }
  const [{ loadCashAuditMonth }, { fetchReviews }] = await Promise.all([
    import('./purchaseReview/dailyCashAuditService'),
    import('./purchaseReview/cashReviewService'),
  ]);
  const [data, reviews] = await Promise.all([
    ledger().then((reports) =>
      Promise.all(reports.map((r) => loadCashAuditMonth(r.month, r, true))),
    ),
    optional(fetchReviews(months[0], months[months.length - 1])),
  ]);
  const stale = data.some(({ report: r }) => !!r.last_error || accountantSyncStale(r.synced_at));
  return collect((b) => moneyReport(data, reviews, b, today, stale));
}
