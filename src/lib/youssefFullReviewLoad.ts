import { loadSalesAnalyticsSummary } from './salesAnalyticsSummaryService';
import { getPharmacyCycleRange } from './pharmacy-cycle';
import { normalizeBranchName } from './branch';
import { branches, cairoToday, type Branch } from './youssefConversation';
import { addDays, buildFullReview, type FullReview, type ReviewInput } from './youssefFullReview';
import { listItems, reviewSalesDays } from './youssefWorkspaceStore';

/** الأقسام اللي الحساب مسموح له يقراها. غير المسموح بيبان «ماقدرتش أقرا»، مش سليم. */
export type ReviewAccess = {
  sales: boolean;
  customers: boolean;
  purchases: boolean;
  stock: boolean;
};
const WAIT = 30000;

export async function loadFullReview(
  branch: Branch,
  access: ReviewAccess,
  signal: AbortSignal,
  wait = WAIT
): Promise<FullReview> {
  const day = cairoToday();
  const yesterday = addDays(day, -1);
  // قسم بطيء أو واقع مايوقفش باقي التقرير.
  const part = async <T>(allowed: boolean, job: () => Promise<T>): Promise<T | null> => {
    if (!allowed) return null;
    let timer: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        job(),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), wait);
        }),
      ]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  const [items, sales, evidence, targets, purchaseDay, ledger, stock, tasks] = await Promise.all([
    part(true, async () => {
      const { loadGmDailyReview, withOperationalReviewTasks } = await import('./gmDailyReview');
      const review = await loadGmDailyReview();
      if (review?.day !== day || !review.items?.length) throw Error('stale review');
      // الترتيب هناك بيشيل بند «العملاء»، وإحنا محتاجينه.
      const customers = access.customers ? review.items.filter((i) => i.key === 'customers') : [];
      return [...(await withOperationalReviewTasks(review)).items.filter(i=>i.key!=='customers'), ...customers];
    }),
    part(access.sales, async () => {
      const data = await loadSalesAnalyticsSummary(
        { startDate: addDays(day, -14), endDate: yesterday },
        false,
        { includeCustomerCards: access.customers }
      );
      if (data.errorsBySection.sales || !data.dailySales.length) throw Error('no sales');
      const days = new Map<string, ReviewInput['sales'][number]>();
      for (const r of data.dailySales) {
        const name = normalizeBranchName(r.branch);
        const key = r.saleDate + '|' + name;
        const row = days.get(key) ?? { date: r.saleDate, branch: name, net: 0, invoices: 0 };
        row.net += r.netTotal;
        row.invoices += r.invoicesCount;
        days.set(key, row);
      }
      return {
        days: [...days.values()],
        cards: data.errorsBySection.customerCards ? null : data.customerCards,
      };
    }),
    part(access.sales, () => reviewSalesDays()),
    part(access.sales, async () => {
      const { loadTargetPaces } = await import('./doctorCompetitionDesignPack');
      const paces = await loadTargetPaces(getPharmacyCycleRange(day), null, null);
      return [...paces].map(([name, pace]) => ({ branch: name, pace }));
    }),
    part(access.purchases, async () => (await import('./purchaseReview/api')).loadGmPurchaseDay()),
    part(access.purchases, async () => {
      const [{ loadPurchaseReviewShared }, { monthSummary, supplierBalances, uploadFreshness }] =
        await Promise.all([import('./purchaseReview/api'), import('./purchaseReview/ledger')]);
      const data = await loadPurchaseReviewShared();
      if (data.today !== day || !data.lines.length) throw Error('stale ledger');
      return {
        balances: supplierBalances(data),
        behind: uploadFreshness(data.uploads, day)
          .filter((s) => !s.upload?.last_day || s.upload.last_day < yesterday)
          .map((s) => ({ store: s.store, branch: s.branch, last: s.upload?.last_day ?? null })),
        week: monthSummary(data, { from: addDays(day, -7), to: yesterday }).branches.map((b) => ({
          branch: b.branch,
          net: b.net,
        })),
      };
    }),
    part(access.stock, async () => {
      const { loadLiberation, libTotals } = await import('./inventory/liberation');
      const data = await loadLiberation(branch);
      if (data.empty) throw Error('no stock');
      const totals = libTotals(data);
      const soon = data.near_expiry.filter((x) => x.days <= 60 && x.risk_value > 0);
      return {
        day: data.upload.day,
        expired: totals.expiredShelf,
        expiredRows:
          data.totals?.expired_shelf_rows ?? data.expired.filter((x) => x.kind !== 'expiry').length,
        soonRisk: data.totals?.near60_risk ?? soon.reduce((t, x) => t + x.risk_value, 0),
        soonRows: data.totals?.near60_rows ?? soon.length,
        dead: totals.dead,
        top: soon
          .sort((a, b) => b.risk_value - a.risk_value)
          .slice(0, 3)
          .map(
            (x) =>
              (x.name || x.code) + ' (' + x.branch.replace(/^فرع\s*/, '') + ') · ينتهي ' + x.expiry
          ),
      };
    }),
    part(true, () => listItems(false)),
  ]);
  signal.throwIfAborted();
  const uploads = evidence ? branches.map(branch=>{
    const rows=evidence.filter(x=>x.branch===branch);
    return {branch,complete:rows.some(x=>x.day===yesterday && x.complete===true),
      allDays:rows.length===14 && rows.every(x=>x.complete===true)};
  }):null;
  for (const r of sales?.days??[]) {
    const check=evidence?.find(x=>x.day===r.date&&x.branch===r.branch);
    if(check?.complete && check.invoices===r.invoices && Number.isFinite(check.top) &&
      Number.isFinite(check.net) && Math.abs(check.net-r.net)<0.005) r.top=check.top;
  }
  return buildFullReview({
    day,
    hour: Number(
      new Intl.DateTimeFormat('en-US', {
        hour: 'numeric',
        hourCycle: 'h23',
        timeZone: 'Africa/Cairo',
      }).format(new Date())
    ),
    branch,
    items,
    sales: sales?.days ?? null,
    uploads,
    targets,
    customers: sales?.cards ?? null,
    purchaseDay,
    ledger,
    stock,
    tasks,
  });
}
