import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, LogOut, RefreshCw, Trophy } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  getDoctorCompetitionMetrics,
  normalizeDoctorName,
  rangeForDoctorCompetition,
  type DoctorCompetitionPeriod,
  type DoctorCompetitionScore,
} from '@/lib/doctorCompetitionMetrics';
import { useAuth } from '@/hooks/useAuth';
import { BRANCHES } from '@/lib/constants';
import { rowMatchesCurrentDoctor, canViewAllBranches } from '@/lib/security/userDataScope';
import { normalizeBranchName } from '@/lib/branch';
import { loadSalesAnalyticsSummary } from '@/lib/salesAnalyticsSummaryService';
import { supabase } from '@/lib/supabase';
import { calculateCompositeScore } from '@/lib/incentives/compositeScoreService';
import { monthCycleFromDate } from '@/lib/conversationReviews';
import { conversationReviewScore100, isOfficialConversationReview, OFFICIAL_REVIEW_COLUMNS } from '@/lib/evaluations/officialConversationReview';
import { cairoDateBoundaryIso } from '@/lib/time/cairoDateBoundary';
import { fetchAllOrderedPages } from '@/lib/fetchAllOrderedPages';
import CompetitionDesignPackPanel from '@/components/competition/CompetitionDesignPackPanel';
import FollowupRequestsPanel from '@/components/competition/FollowupRequestsPanel';
import { loadFollowupRequestCounts, type FollowupRequestCount } from '@/lib/followupRequests/followupRequestService';
import { getPharmacyCycleRange } from '@/lib/pharmacy-cycle';
import { hasPermission } from '@/lib/core/permissionSystem';
import { loadDesignPack, type DesignPack, type PackDoctor } from '@/lib/doctorCompetitionDesignPack';
import { competitionStanding } from '@/lib/competitionStanding';
import CompetitionStandingCard from '@/components/competition/CompetitionStandingCard';
import CompetitionPodium, { type PodiumWinner } from '@/components/competition/CompetitionPodium';

const ALL_BRANCHES = 'كل الفروع';
type PackEntry = { doctor: PackDoctor; branch: string; doctors: PackDoctor[] };

const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const dayShift = (day: string, days: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** The points are counted up to yesterday (today is still selling), or today on a cycle's first day. */
function competitionAnchor() {
  const today = cairoToday();
  const yesterday = dayShift(today, -1);
  return yesterday < getPharmacyCycleRange(`${today}T12:00:00`).start ? today : yesterday;
}
type RankingMode = 'points' | 'sales' | 'invoices' | 'average' | 'requests';
type IdentityLookup = Map<string, string>;
type ReviewRow = {
  staff_id?: string | null;
  doctor_id?: string | null;
  staff_name?: string | null;
  doctor_name?: string | null;
  branch?: string | null;
  final_score?: number | string | null;
  total_score?: number | string | null;
  score?: number | string | null;
};

function money(value: number) {
  return `${Number(value || 0).toLocaleString('ar-EG', { maximumFractionDigits: 0 })} ج`;
}

const surface = { background: 'var(--dawaa-theme-surface)', borderColor: 'var(--dawaa-theme-border)' };
const surfaceSoft = { background: 'var(--dawaa-theme-bg-soft)', borderColor: 'var(--dawaa-theme-border)' };
const mutedText = { color: 'var(--dawaa-theme-muted)' };

function csvCell(value: unknown) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function currentDoctor(user: ReturnType<typeof useAuth>['user'], row: DoctorCompetitionScore) {
  if (user?.staffId && row.staffId === user.staffId) return true;
  return rowMatchesCurrentDoctor(user, { staff_id: row.staffId, doctor_name: row.name, branch: row.branch });
}

function normalizedIdentityName(name: string) {
  return normalizeDoctorName(name || '').trim();
}

function normalizedRowBranch(row: Pick<DoctorCompetitionScore, 'branch'>, fallback = '') {
  return normalizeBranchName(row.branch || fallback) || row.branch || fallback;
}

function buildUniqueStaffLookup(rows: Array<Pick<DoctorCompetitionScore, 'staffId' | 'name'>>) {
  const candidates = new Map<string, Set<string>>();
  rows.forEach((row) => {
    if (!row.staffId) return;
    const name = normalizedIdentityName(row.name);
    if (!name || name === 'غير محدد') return;
    const set = candidates.get(name) || new Set<string>();
    set.add(row.staffId);
    candidates.set(name, set);
  });

  const lookup: IdentityLookup = new Map();
  candidates.forEach((staffIds, name) => {
    if (staffIds.size === 1) lookup.set(name, [...staffIds][0]);
  });
  return lookup;
}

function identityKey(
  row: Pick<DoctorCompetitionScore, 'staffId' | 'name' | 'branch'>,
  lookup: IdentityLookup,
  mergeAllBranches: boolean,
  branchFallback = ''
) {
  const normalizedName = normalizedIdentityName(row.name);
  const resolvedStaffId = row.staffId || lookup.get(normalizedName) || '';
  const personKey = resolvedStaffId ? `staff:${resolvedStaffId}` : `name:${normalizedName}`;
  if (mergeAllBranches) return personKey;
  return `${personKey}|branch:${normalizedRowBranch(row, branchFallback)}`;
}

function scoreKey(row: Pick<DoctorCompetitionScore, 'staffId' | 'name' | 'branch'>) {
  const personKey = row.staffId ? `staff:${row.staffId}` : `name:${normalizedIdentityName(row.name)}`;
  return `${personKey}|${row.branch}`;
}

function emptyCompetitionRow(input: {
  staffId?: string | null;
  name: string;
  branch: string;
  totalSales: number;
  invoices: number;
  avgInvoice: number;
}): DoctorCompetitionScore {
  return {
    name: normalizeDoctorName(input.name),
    branch: normalizeBranchName(input.branch) || input.branch,
    staffId: input.staffId || null,
    totalSales: input.totalSales,
    invoices: input.invoices,
    avgInvoice: input.avgInvoice,
    growthRate: null,
    growthRateStatus: 'unavailable',
    listItems: 0,
    stagnantItems: 0,
    stagnantStatus: 'disabled',
    incentiveValue: 0,
    totalQuantity: 0,
    linkedInvoiceCount: input.invoices,
    reviewCount: 0,
    reviewTotal: 0,
    excellentReviews: 0,
    negativeReviews: 0,
    followups: 0,
    completedFollowups: 0,
    recoveredCustomers: 0,
    followupSales: 0,
    satisfactionTotal: 0,
    satisfactionCount: 0,
    overallScore: 0,
    competitionPoints: 0,
    leaderboardEligible: true,
    avgInvoiceEligible: input.invoices > 0,
    ineligibleReasons: [],
    reviewIssues: [],
  };
}

function mergeRows(
  existing: DoctorCompetitionScore | undefined,
  incoming: DoctorCompetitionScore,
  mergeAllBranches: boolean
) {
  if (!existing) {
    return { ...incoming, branch: mergeAllBranches ? ALL_BRANCHES : incoming.branch };
  }

  const totalSales = existing.totalSales + incoming.totalSales;
  const invoices = existing.invoices + incoming.invoices;
  const preferred = incoming.staffId && !existing.staffId ? incoming : existing;

  return {
    ...existing,
    name: preferred.name,
    branch: mergeAllBranches ? ALL_BRANCHES : preferred.branch,
    staffId: existing.staffId || incoming.staffId || null,
    totalSales,
    invoices,
    avgInvoice: invoices > 0 ? totalSales / invoices : Math.max(existing.avgInvoice, incoming.avgInvoice),
    listItems: existing.listItems + incoming.listItems,
    stagnantItems: existing.stagnantItems + incoming.stagnantItems,
    incentiveValue: existing.incentiveValue + incoming.incentiveValue,
    totalQuantity: existing.totalQuantity + incoming.totalQuantity,
    linkedInvoiceCount: existing.linkedInvoiceCount + incoming.linkedInvoiceCount,
    reviewCount: existing.reviewCount + incoming.reviewCount,
    reviewTotal: existing.reviewTotal + incoming.reviewTotal,
    excellentReviews: existing.excellentReviews + incoming.excellentReviews,
    negativeReviews: existing.negativeReviews + incoming.negativeReviews,
    followups: existing.followups + incoming.followups,
    completedFollowups: existing.completedFollowups + incoming.completedFollowups,
    recoveredCustomers: existing.recoveredCustomers + incoming.recoveredCustomers,
    followupSales: existing.followupSales + incoming.followupSales,
    satisfactionTotal: existing.satisfactionTotal + incoming.satisfactionTotal,
    satisfactionCount: existing.satisfactionCount + incoming.satisfactionCount,
    leaderboardEligible: existing.leaderboardEligible || incoming.leaderboardEligible,
    avgInvoiceEligible: invoices > 0,
    ineligibleReasons: [...new Set([...existing.ineligibleReasons, ...incoming.ineligibleReasons])],
    reviewIssues: [...existing.reviewIssues, ...incoming.reviewIssues],
  };
}

function combineCompetitionWithSales(
  competition: DoctorCompetitionScore | undefined,
  sales: DoctorCompetitionScore,
  mergeAllBranches: boolean
) {
  if (!competition) return { ...sales, branch: mergeAllBranches ? ALL_BRANCHES : sales.branch };

  const totalSales = Math.max(competition.totalSales, sales.totalSales);
  const invoices = Math.max(competition.invoices, sales.invoices);
  const preferredName = competition.staffId ? competition.name : sales.name;

  return {
    ...competition,
    name: preferredName,
    branch: mergeAllBranches ? ALL_BRANCHES : sales.branch || competition.branch,
    staffId: competition.staffId || sales.staffId || null,
    totalSales,
    invoices,
    linkedInvoiceCount: Math.max(competition.linkedInvoiceCount, sales.linkedInvoiceCount),
    avgInvoice: invoices > 0 ? totalSales / invoices : Math.max(competition.avgInvoice, sales.avgInvoice),
    avgInvoiceEligible: invoices > 0,
  };
}

function recalculatePoints(rows: DoctorCompetitionScore[]) {
  const maxSales = Math.max(1, ...rows.map((row) => row.totalSales));
  const maxAverage = Math.max(1, ...rows.map((row) => row.avgInvoice));
  const maxIncentive = Math.max(1, ...rows.map((row) => row.incentiveValue + row.listItems * 20 + row.stagnantItems * 20));

  return rows.map((row) => {
    const salesScore = row.totalSales / maxSales * 50;
    const averageScore = row.avgInvoice / maxAverage * 20;
    const reviewScore = row.reviewCount ? row.reviewTotal / row.reviewCount / 100 * 15 : 0;
    const serviceScore = Math.min(10, row.completedFollowups * 2 + row.recoveredCustomers * 3);
    const incentiveScore = Math.min(5, (row.incentiveValue + row.listItems * 20 + row.stagnantItems * 20) / maxIncentive * 5);
    const overallScore = salesScore + averageScore + reviewScore + serviceScore + incentiveScore;
    return { ...row, overallScore, competitionPoints: Math.round(overallScore * 10) / 10 };
  });
}

function reviewAverage(row: DoctorCompetitionScore) {
  return row.reviewCount ? row.reviewTotal / row.reviewCount : null;
}

function applyLiveReviews(rows: DoctorCompetitionScore[], reviews: ReviewRow[]) {
  const byStaff = new Map<string, number>();
  const byBranchAndName = new Map<string, number>();
  const byUniqueName = new Map<string, number>();
  const nameCounts = new Map<string, number>();

  rows.forEach((row, index) => {
    if (row.staffId) byStaff.set(row.staffId, index);
    const name = normalizedIdentityName(row.name);
    const branch = normalizedRowBranch(row);
    byBranchAndName.set(`${branch}|${name}`, index);
    nameCounts.set(name, (nameCounts.get(name) || 0) + 1);
  });

  rows.forEach((row, index) => {
    const name = normalizedIdentityName(row.name);
    if (nameCounts.get(name) === 1) byUniqueName.set(name, index);
  });

  const aggregates = new Map<number, { count: number; total: number; excellent: number; negative: number }>();
  reviews.forEach((review) => {
    const directId = String(review.staff_id || review.doctor_id || '').trim();
    const name = normalizedIdentityName(String(review.staff_name || review.doctor_name || ''));
    const branch = normalizeBranchName(review.branch || '') || String(review.branch || '').trim();
    const index = (directId && byStaff.get(directId)) ?? byBranchAndName.get(`${branch}|${name}`) ?? byUniqueName.get(name);
    if (index === undefined) return;

    // Same official contract as doctorCompetitionMetrics: approved, current reviews on 0..100.
    if (!isOfficialConversationReview(review as Record<string, unknown>)) return;
    const score = conversationReviewScore100(review as Record<string, unknown>) ?? 0;
    if (score <= 0) return;

    const current = aggregates.get(index) || { count: 0, total: 0, excellent: 0, negative: 0 };
    current.count += 1;
    current.total += score;
    if (score >= 90) current.excellent += 1;
    if (score < 70) current.negative += 1;
    aggregates.set(index, current);
  });

  return rows.map((row, index) => {
    const review = aggregates.get(index);
    if (!review) return row;
    return {
      ...row,
      reviewCount: review.count,
      reviewTotal: review.total,
      excellentReviews: review.excellent,
      negativeReviews: review.negative,
    };
  });
}

export default function DoctorCompetition() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requestedBranch = params.get('branch') || (canViewAllBranches(user) ? ALL_BRANCHES : (normalizeBranchName(user?.branch || '') || ALL_BRANCHES));
  const [branchFilter, setBranchFilter] = useState(requestedBranch);
  const [period, setPeriod] = useState<DoctorCompetitionPeriod>('cycle');
  const [mode, setMode] = useState<RankingMode>('points');
  const [rows, setRows] = useState<DoctorCompetitionScore[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [compositeScores, setCompositeScores] = useState<Record<string, number>>({});
  const [requestCounts, setRequestCounts] = useState<FollowupRequestCount[] | null>(null);
  const [requestsVersion, setRequestsVersion] = useState(0);
  const [pack, setPack] = useState<DesignPack | null>(null);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const cyclePeriod = period === 'cycle' || period === 'previousCycle' || period === 'twoCyclesAgo';
  const { start: rangeStart, end: rangeEnd } = rangeForDoctorCompetition(period);
  const anchor = period === 'cycle' ? competitionAnchor() : rangeEnd;
  const pointsAvailable = cyclePeriod && !loading && pack !== null;
  const loadVersion = useRef(0);

  const effectiveBranch = branchFilter === ALL_BRANCHES ? '' : normalizeBranchName(branchFilter);
  const mergeAllBranches = !effectiveBranch;

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoading(true);
    setError('');
    setWarning('');

    try {
      const competitionRange = { start: rangeStart, end: rangeEnd };

      // The competition's points: the same eight-criterion scorecard as the star-of-the-month pack,
      // each doctor scored inside their own branch.
      const packPromise = cyclePeriod
        ? loadDesignPack({
            mode: 'cycle',
            anchor,
            branches: effectiveBranch ? [effectiveBranch] : BRANCHES,
            branch: effectiveBranch || null,
            userBranch: user?.branch,
          }).catch((packError) => {
            console.error('[DoctorCompetition] points failed', packError);
            return null;
          })
        : Promise.resolve(null);

      // The per-branch sales summaries depend only on the period and branch, so they run
      // alongside the eligibility/competition/review reads instead of after them. Only
      // doctorRows are used here, so the customer-card counts are not requested.
      const branchesToLoad = effectiveBranch ? [effectiveBranch] : BRANCHES;
      const summariesPromise = Promise.all(branchesToLoad.map(async (branch) => {
        try {
          return await loadSalesAnalyticsSummary({
            startDate: competitionRange.start,
            endDate: competitionRange.end,
            branch,
          }, true, { includeCustomerCards: false });
        } catch {
          return null;
        }
      }));

      // مصدر ثقة واحد بيقول مين فعلًا "دكتور مؤهل للمسابقة" — بيتطبق على كل
      // المصادر المدموجة (المسابقة نفسها + المبيعات المنفصلة) عشان عامل نظافة
      // أو مساعد أو أي حد تاني ميرجعش يظهر من مصدر تاني حتى لو اتفلتر صح من الأول.
      // staff_accounts محمي بـ RLS فمينفعش يتقرا مباشرة من هنا — استخدمنا دالة
      // آمنة بترجع الـ IDs المؤهلة بس.
      const eligibleAccountsResult = await supabase.rpc('get_eligible_doctor_staff_ids');
      if (eligibleAccountsResult.error) throw eligibleAccountsResult.error;
      const eligibleStaffIds = new Set(
        (eligibleAccountsResult.data || []).map((row: { staff_id: string }) => String(row.staff_id))
      );

      const buildReviewQuery = () => {
        let query = supabase
          .from('conversation_sales_reviews')
          .select(['staff_id', 'doctor_id', 'staff_name', 'doctor_name', 'branch', ...OFFICIAL_REVIEW_COLUMNS].join(','))
          .eq('is_current', true)
          .gte('conversation_date', cairoDateBoundaryIso(competitionRange.start))
          .lte('conversation_date', cairoDateBoundaryIso(competitionRange.end, true));
        if (effectiveBranch) query = query.eq('branch', effectiveBranch);
        return query;
      };

      const [competition, reviewResponse] = await Promise.all([
        getDoctorCompetitionMetrics({
          period,
          branch: effectiveBranch || ALL_BRANCHES,
          userBranch: user?.branch,
          canSeeAllBranches: true,
          includeActiveRoster: period === 'cycle',
        }),
        // Last 3 months held 1,566 current reviews on 2026-10-27 — above the 1000-row
        // response cap — so the former single `.limit(10000)` read was truncated.
        fetchAllOrderedPages<ReviewRow>(buildReviewQuery, {
          orderColumn: 'id',
          maxRows: 20000,
          limitError: 'conversation_reviews_competition_limit_reached',
        }),
      ]);

      const summaries = await summariesPromise;

      const salesRows = summaries.flatMap((summary, summaryIndex) => summary?.doctorRows
        .filter((doctor) => doctor.staffId && eligibleStaffIds.has(String(doctor.staffId)))
        .map((doctor) => emptyCompetitionRow({
          staffId: doctor.staffId,
          name: doctor.doctor,
          branch: doctor.branch || branchesToLoad[summaryIndex] || effectiveBranch || user?.branch || '',
          totalSales: doctor.netSales,
          invoices: doctor.invoicesCount,
          avgInvoice: doctor.avgInvoice,
        })) || []);

      const identityLookup = buildUniqueStaffLookup([...competition.rows, ...salesRows]);
      const competitionMerged = new Map<string, DoctorCompetitionScore>();
      competition.rows.forEach((row) => {
        const key = identityKey(row, identityLookup, mergeAllBranches, effectiveBranch);
        competitionMerged.set(key, mergeRows(competitionMerged.get(key), row, mergeAllBranches));
      });

      const salesMerged = new Map<string, DoctorCompetitionScore>();
      salesRows.forEach((row) => {
        const key = identityKey(row, identityLookup, mergeAllBranches, effectiveBranch);
        salesMerged.set(key, mergeRows(salesMerged.get(key), row, mergeAllBranches));
      });

      const merged = new Map(competitionMerged);
      salesMerged.forEach((salesRow, key) => {
        merged.set(key, combineCompetitionWithSales(merged.get(key), salesRow, mergeAllBranches));
      });

      const mergedRows = [...merged.values()]
        .filter((row) => row.name && row.name !== 'غير محدد')
        .filter((row) => !row.staffId || eligibleStaffIds.has(String(row.staffId)))
        .map((row) => ({ ...row, branch: mergeAllBranches ? ALL_BRANCHES : effectiveBranch || row.branch }));

      const reviewRows = reviewResponse.error ? [] : (reviewResponse.data || []) as ReviewRow[];
      const rowsWithLiveReviews = applyLiveReviews(mergedRows, reviewRows);
      const finalRows = recalculatePoints(rowsWithLiveReviews);
      const loadedPack = await packPromise;
      if (version !== loadVersion.current) return;
      setRows(finalRows);
      setPack(loadedPack);

      // الدرجة المركّبة (5 محاور موزونة) محسوبة على أساس شهري (month_cycle)، فبتتوفر
      // بس لما الفترة المختارة = الدورة الحالية، عشان النطاق الزمني يتطابق فعليًا.
      if (period === 'cycle') {
        const cycleLabel = monthCycleFromDate(new Date());
        const staffIds = [...new Set(finalRows.map((r) => r.staffId).filter((id): id is string => Boolean(id)))];
        const scores = await Promise.all(
          staffIds.map(async (id) => {
            try {
              const result = await calculateCompositeScore(id, cycleLabel);
              return [id, result.compositeScore] as const;
            } catch {
              return [id, null] as const;
            }
          })
        );
        if (version !== loadVersion.current) return;
        setCompositeScores(Object.fromEntries(scores.filter(([, score]) => score !== null)) as Record<string, number>);
      } else {
        setCompositeScores({});
      }

      const warnings: string[] = [];
      if (competition.errors.invoice_item_incentives) warnings.push('تعذر تحميل حوافز الأصناف من الفواتير.');
      if (competition.status === 'partial') warnings.push('تم استكمال قائمة الدكاترة من بيانات المبيعات.');
      if (reviewResponse.error) warnings.push('تعذر تحديث تقييمات المحادثات من المصدر الحي؛ تم استخدام البيانات المجمعة المتاحة.');
      if (cyclePeriod && !loadedPack) warnings.push('تعذر تحميل نقط المسابقة دلوقتي؛ الترتيب ظاهر بالمبيعات.');
      setWarning(warnings.join(' '));
    } catch (loadError) {
      if (version !== loadVersion.current) return;
      console.error('[DoctorCompetition] load failed', loadError);
      setRows([]);
      setPack(null);
      setError(loadError instanceof Error ? loadError.message : 'تعذر تحميل مسابقة الدكاترة.');
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [anchor, cyclePeriod, effectiveBranch, mergeAllBranches, period, rangeStart, rangeEnd, user?.branch]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let current = true;
    setRequestCounts(null);
    loadFollowupRequestCounts(rangeStart, rangeEnd)
      .then((counts) => { if (current) setRequestCounts(counts); })
      .catch((requestError) => {
        console.error('[DoctorCompetition] follow-up requests failed', requestError);
        if (current) setRequestCounts(null);
      });
    return () => { current = false; };
  }, [rangeStart, rangeEnd, requestsVersion]);

  const requestsByStaff = useMemo(() => {
    const totals = new Map<string, number>();
    (requestCounts || []).forEach((row) => {
      if (!effectiveBranch || normalizeBranchName(row.branch) === effectiveBranch) {
        totals.set(row.staffId, (totals.get(row.staffId) || 0) + row.requests);
      }
    });
    return totals;
  }, [effectiveBranch, requestCounts]);
  const requestsFor = useCallback((row: DoctorCompetitionScore) => (row.staffId ? requestsByStaff.get(row.staffId) || 0 : 0), [requestsByStaff]);

  // A doctor working in more than one branch is placed where they sold the most.
  const packEntries = useMemo(() => {
    const byStaff = new Map<string, PackEntry>();
    const byName = new Map<string, PackEntry>();
    const keep = (map: Map<string, PackEntry>, key: string, entry: PackEntry) => {
      const kept = map.get(key);
      if (!kept || entry.doctor.sales > kept.doctor.sales) map.set(key, entry);
    };
    (pack?.branches || []).forEach((branch) => branch.doctors.forEach((doctor) => {
      const entry = { doctor, branch: branch.branch, doctors: branch.doctors };
      if (doctor.staff_id) keep(byStaff, doctor.staff_id, entry);
      keep(byName, normalizedIdentityName(doctor.name), entry);
    }));
    return { byStaff, byName };
  }, [pack]);
  const entryFor = useCallback((row: DoctorCompetitionScore): PackEntry | null => {
    if (!pointsAvailable) return null;
    return (row.staffId ? packEntries.byStaff.get(row.staffId) : undefined)
      || packEntries.byName.get(normalizedIdentityName(row.name))
      || null;
  }, [packEntries, pointsAvailable]);
  const pointsOf = useCallback((row: DoctorCompetitionScore) => entryFor(row)?.doctor.competition_points ?? null, [entryFor]);

  const daysLeft = Math.max(0, daysBetween(anchor, getPharmacyCycleRange(`${anchor}T12:00:00`).end));
  const standingOf = useCallback((entry: PackEntry | null) => (entry ? competitionStanding(entry.doctor, entry.doctors, daysLeft) : null), [daysLeft]);
  const myEntry = pointsAvailable && user?.staffId ? packEntries.byStaff.get(user.staffId) ?? null : null;
  const myStanding = standingOf(myEntry);

  useEffect(() => {
    if (!cyclePeriod && mode === 'points') setMode('sales');
  }, [cyclePeriod, mode]);

  const visibleRows = useMemo(() => {
    const sorted = loading ? [] : [...rows];
    if (mode === 'points' && pointsAvailable) {
      return sorted.sort((a, b) => (pointsOf(b) ?? -1) - (pointsOf(a) ?? -1) || b.totalSales - a.totalSales);
    }
    if (mode === 'sales') return sorted.sort((a, b) => b.totalSales - a.totalSales || b.competitionPoints - a.competitionPoints);
    if (mode === 'invoices') return sorted.sort((a, b) => b.invoices - a.invoices || b.totalSales - a.totalSales);
    if (mode === 'average') return sorted.sort((a, b) => b.avgInvoice - a.avgInvoice || b.invoices - a.invoices);
    if (mode === 'requests') return sorted.sort((a, b) => requestsFor(b) - requestsFor(a) || b.competitionPoints - a.competitionPoints);
    return sorted.sort((a, b) => b.totalSales - a.totalSales);
  }, [loading, mode, pointsAvailable, pointsOf, requestsFor, rows]);

  // The top three of the ranking shown, with what each of them did.
  const podium = useMemo<PodiumWinner[]>(() => visibleRows.slice(0, 3).map((row) => {
    const entry = entryFor(row);
    const points = pointsOf(row);
    const review = reviewAverage(row);
    const requests = requestCounts === null ? null : requestsFor(row);
    const headline = mode === 'points' && points !== null ? { value: points.toFixed(1), label: 'نقطة من ١٠٠' }
      : mode === 'invoices' ? { value: row.invoices.toLocaleString('ar-EG'), label: 'فاتورة' }
      : mode === 'average' ? { value: money(row.avgInvoice), label: 'متوسط الفاتورة' }
      : mode === 'requests' ? { value: requests?.toLocaleString('ar-EG') ?? 'غير متاح', label: 'طلب متابعة' }
      : { value: money(row.totalSales), label: 'مبيعات' };
    const stats: PodiumWinner['stats'] = [
      { label: 'المبيعات', value: money(row.totalSales) },
      { label: 'الفواتير', value: row.invoices.toLocaleString('ar-EG') },
      { label: 'متوسط الفاتورة', value: money(row.avgInvoice) },
      ...(entry?.doctor.customer_requests != null ? [{ label: 'طلبات العملاء', value: entry.doctor.customer_requests.toLocaleString('ar-EG') }] : []),
      ...(requests != null ? [{ label: 'طلبات المتابعة', value: requests.toLocaleString('ar-EG') }] : []),
      ...(review !== null ? [{ label: 'تقييم المحادثات', value: `${review.toFixed(1)}/100` }] : []),
      ...(entry ? [{ label: 'متوسط الشيفت', value: money(entry.doctor.daily_average) }] : []),
      ...(entry?.doctor.commitment_percent != null ? [{ label: 'الالتزام', value: `${entry.doctor.commitment_percent.toLocaleString('ar-EG')}%` }] : []),
    ];
    return { key: scoreKey(row), name: row.name, branch: entry && mergeAllBranches ? entry.branch : row.branch, headline, stats, mine: currentDoctor(user, row) };
  }), [entryFor, mergeAllBranches, mode, pointsOf, requestCounts, requestsFor, user, visibleRows]);
  const podiumTitle = mode === 'points' && pointsAvailable ? (period === 'cycle' ? 'الأوائل بالنقط لحد امبارح' : 'الأوائل بنقط الدورة')
    : mode === 'sales' ? 'الأوائل بالمبيعات' : mode === 'invoices' ? 'الأوائل بعدد الفواتير'
    : mode === 'average' ? 'الأوائل بمتوسط الفاتورة' : mode === 'requests' ? 'الأوائل بطلبات المتابعة' : 'الأوائل';

  const pointsText = (row: DoctorCompetitionScore) => {
    const points = pointsOf(row);
    return points === null ? 'غير متاح' : points.toFixed(1);
  };

  const exportCsv = () => {
    const lines = [
      ['الترتيب', 'اسم الدكتور', 'نطاق الفرع', 'إجمالي المبيعات', 'عدد الفواتير', 'متوسط الفاتورة', 'تقييم المحادثات', 'عدد التقييمات', 'المتابعات المكتملة', 'نقاط المسابقة'].map(csvCell).join(','),
      ...visibleRows.map((row, index) => [
        index + 1,
        row.name,
        row.branch,
        row.totalSales.toFixed(2),
        row.invoices,
        row.avgInvoice.toFixed(2),
        reviewAverage(row)?.toFixed(1) ?? 'غير متاح',
        row.reviewCount,
        row.completedFollowups,
        pointsText(row),
      ].map(csvCell).join(',')),
    ];

    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `doctor-competition-${effectiveBranch || 'all'}-${period}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportXlsx = async () => {
    const rows = visibleRows.map((row, index) => ({
      الترتيب: index + 1,
      'اسم الدكتور': row.name,
      'نطاق الفرع': row.branch,
      'إجمالي المبيعات': Number(row.totalSales.toFixed(2)),
      'عدد الفواتير': row.invoices,
      'متوسط الفاتورة': Number(row.avgInvoice.toFixed(2)),
      'تقييم المحادثات': reviewAverage(row)?.toFixed(1) ?? 'غير متاح',
      'عدد التقييمات': row.reviewCount,
      'المتابعات المكتملة': row.completedFollowups,
      'نقاط المسابقة': pointsOf(row) ?? 'غير متاح',
    }));
    if (!rows.length) return;
    const { exportToExcel } = await import('@/lib/exportExcel');
    await exportToExcel(rows, `مسابقة_الدكاترة_${effectiveBranch || 'كل_الفروع'}_${period}`, 'الترتيب');
  };

  return <div className="space-y-4 pb-4" dir="rtl">
    <section className="relative overflow-hidden rounded-3xl border p-5" style={{ background: 'linear-gradient(135deg, #1B2B4B 0%, #243558 100%)', borderColor: 'var(--dawaa-theme-border)' }}>
      <div className="absolute left-4 top-4 flex items-center gap-2">
        <button type="button" onClick={() => void load()} disabled={loading} className="rounded-full p-2 text-amber-300 transition disabled:opacity-50" style={{ background: 'rgba(0,0,0,0.2)' }}>
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
        <button type="button" onClick={async () => { await logout(); navigate('/login'); }} className="rounded-full p-2 text-red-300 transition" style={{ background: 'rgba(0,0,0,0.2)' }} aria-label="تسجيل الخروج">
          <LogOut size={16} />
        </button>
      </div>
      <div className="flex items-center gap-2 text-amber-300"><Trophy size={20} /><span className="text-xs font-black uppercase tracking-wide">مسابقة الدكاترة</span></div>
      <h1 className="mt-1 text-xl font-black text-white">ترتيب جميع الدكاترة</h1>
      <p className="mt-2 text-xs font-bold text-slate-300">{mergeAllBranches ? 'يتم دمج مبيعات وفواتير نفس الدكتور في جميع الفروع ويظهر مرة واحدة.' : `يتم احتساب أداء كل دكتور داخل ${effectiveBranch} فقط.`}</p>
      <p className="mt-1 text-xs font-bold text-amber-200">
        {cyclePeriod
          ? `النقط من ١٠٠ ${period === 'cycle' ? 'لحد امبارح' : 'للدورة المختارة'}، وكل دكتور بيتقارن بزمايله في فرعه${mergeAllBranches ? ' (الدكتور اللي بيشتغل في فرعين بيظهر بنقط الفرع اللي باع فيه أكتر)' : ''}: ${(pack?.scoring || []).map((item) => `${item.label} ${item.weight.toLocaleString('ar-EG')}`).join(' · ')}`
          : 'اختار دورة عشان تظهر نقط المسابقة.'}
      </p>
      {period === 'cycle' && (
        <p className="mt-1 text-xs font-bold text-teal-300">
          «الدرجة المركّبة» الظاهرة تحت نقاط كل دكتور توزيع أدائه على 5 محاور (مبيعات، محادثات، خدمة عملاء، تصنيف بيانات، انضباط) —
          <button type="button" onClick={() => navigate('/performance-pillars')} className="mr-1 underline">التفاصيل الكاملة هنا</button>.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={exportCsv} disabled={!visibleRows.length} className="btn-secondary disabled:opacity-50"><Download className="ml-1 inline h-4 w-4" /> تصدير CSV</button>
        <button type="button" onClick={() => void exportXlsx()} disabled={!visibleRows.length} className="btn-secondary disabled:opacity-50"><Download className="ml-1 inline h-4 w-4" /> تصدير Excel</button>
      </div>
    </section>

    <section className="grid gap-2 rounded-3xl border p-3 sm:grid-cols-3" style={surface}>
      <select aria-label="الفترة" className="input-dark" value={period} onChange={(event) => setPeriod(event.target.value as DoctorCompetitionPeriod)}><option value="cycle">الدورة الحالية 26 إلى 25</option><option value="previousCycle">الدورة السابقة</option><option value="twoCyclesAgo">الدورة قبل السابقة</option><option value="last30">آخر 30 يومًا</option><option value="last90">آخر 3 شهور</option></select>
      {canViewAllBranches(user) ? (
        <select className="input-dark" value={branchFilter} onChange={(event) => setBranchFilter(event.target.value)}><option value={ALL_BRANCHES}>{ALL_BRANCHES}</option>{BRANCHES.map((branch) => <option key={branch} value={branch}>{branch}</option>)}</select>
      ) : (
        <div className="input-dark flex items-center text-slate-200">{branchFilter}</div>
      )}
      <select className="input-dark" value={mode} onChange={(event) => setMode(event.target.value as RankingMode)}>{cyclePeriod ? <option value="points">الترتيب حسب نقاط المسابقة</option> : null}<option value="sales">الترتيب حسب المبيعات</option><option value="invoices">الترتيب حسب عدد الفواتير</option><option value="average">الترتيب حسب متوسط الفاتورة</option><option value="requests">الترتيب حسب طلبات المتابعة</option></select>
      <p className="text-xs text-slate-300 sm:col-span-3">الفترة من {rangeStart} إلى {rangeEnd}</p>
    </section>

    {cyclePeriod && canViewAllBranches(user) && hasPermission(user, 'manage_staff_accounts') ? <FollowupRequestsPanel branches={BRANCHES} doctors={rows.filter((row) => row.staffId).map((row) => ({ staffId: String(row.staffId), name: row.name }))} counts={requestCounts} onImported={() => setRequestsVersion((version) => version + 1)} /> : null}

    {canViewAllBranches(user) ? <CompetitionDesignPackPanel branches={BRANCHES} branch={effectiveBranch || null} userBranch={user?.branch} /> : null}

    {myStanding && myEntry ? <CompetitionStandingCard standing={myStanding} name={myEntry.doctor.name} branch={myEntry.branch} daysLeft={daysLeft} own /> : null}

    {warning ? <div className="rounded-2xl border border-amber-300/25 bg-amber-400/10 p-4 text-sm font-bold text-amber-100">{warning}</div> : null}
    {error ? <div className="rounded-2xl border border-red-300/25 bg-red-500/10 p-4 text-sm font-bold text-red-100">{error}</div> : null}

    {!loading && !error ? <CompetitionPodium winners={podium} title={podiumTitle} /> : null}

    <section className="rounded-3xl border p-4" style={surface}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-black text-white">قائمة الدكاترة المؤهلين</h2>
        <span className="text-xs font-bold" style={mutedText}>{loading ? 'جارٍ التحميل…' : `${visibleRows.length} دكتور`}</span>
      </div>
      <div className="space-y-2">
        {loading && !visibleRows.length ? Array.from({ length: 6 }).map((_, index) => <div key={index} className="h-20 animate-pulse rounded-2xl" style={surfaceSoft} />) : null}
        {visibleRows.map((row, index) => {
          const mine = currentDoctor(user, row);
          const review = reviewAverage(row);
          const medal = index === 0 ? '#fbbf24' : index === 1 ? '#cbd5e1' : index === 2 ? '#d97757' : null;
          const entry = entryFor(row);
          const points = pointsOf(row);
          const rowKey = scoreKey(row);
          const canExpand = Boolean(entry) && !mine && canViewAllBranches(user);
          const expanded = canExpand && expandedKey === rowKey;
          const expandedStanding = expanded ? standingOf(entry) : null;
          return (
            <article key={rowKey} className="rounded-2xl border p-3" style={mine ? { borderColor: 'rgba(45,212,191,0.5)', background: 'rgba(45,212,191,0.1)' } : surfaceSoft}>
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black" style={{ background: medal || 'rgba(148,211,226,0.15)', color: medal ? '#1B2B4B' : 'var(--dawaa-theme-text)' }}>{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-black text-white">{row.name}</span>
                    {mine ? <span className="rounded-full bg-teal-400 px-2 py-0.5 text-[10px] font-black text-slate-950">أنت هنا</span> : null}
                  </div>
                  <div className="text-xs" style={mutedText}>{entry && mergeAllBranches ? `${row.branch} · النقط من ${entry.branch}` : row.branch}</div>
                </div>
                <div className="shrink-0 text-left">
                  <div className="text-lg font-black text-amber-200">{points === null ? '—' : points.toFixed(1)}</div>
                  <div className="text-[10px]" style={mutedText}>{points === null ? 'مفيش نقط' : 'نقطة من ١٠٠'}</div>
                  {row.staffId && compositeScores[row.staffId] !== undefined && (
                    <div
                      className="mt-1 rounded-full px-2 py-0.5 text-[10px] font-black"
                      style={{
                        background:
                          compositeScores[row.staffId] >= 80
                            ? 'rgba(52,211,153,0.15)'
                            : compositeScores[row.staffId] >= 60
                              ? 'rgba(251,191,36,0.15)'
                              : 'rgba(248,113,113,0.15)',
                        color:
                          compositeScores[row.staffId] >= 80
                            ? '#34d399'
                            : compositeScores[row.staffId] >= 60
                              ? '#fbbf24'
                              : '#f87171',
                      }}
                    >
                      الدرجة المركّبة: {compositeScores[row.staffId]}/100
                    </div>
                  )}
                </div>
              </div>
              <div className="mt-2 -mx-1 flex gap-3 overflow-x-auto px-1 text-xs font-bold" style={mutedText}>
                <span>المبيعات: {money(row.totalSales)}</span>
                <span>الفواتير: {row.invoices}</span>
                <span>متوسط: {money(row.avgInvoice)}</span>
                <span>تقييم: {review === null ? 'غير متاح' : `${review.toFixed(1)}/100`}</span>
                <span>متابعات: {row.completedFollowups}</span>
                <span>طلبات متابعة: {requestCounts === null ? 'غير متاح' : requestsFor(row).toLocaleString('ar-EG')}</span>
                {entry ? <>
                  <span>متوسط الشيفت: {money(entry.doctor.daily_average)}</span>
                  {entry.doctor.list_value !== null ? <span>حافز اللستة: {money(entry.doctor.list_incentive ?? 0)} ({(entry.doctor.list_units ?? 0).toLocaleString('ar-EG')} وحدة بـ {money(entry.doctor.list_value)})</span> : null}
                  {entry.doctor.customer_requests !== null ? <span>طلبات العملاء: {entry.doctor.customer_requests.toLocaleString('ar-EG')}</span> : null}
                  {entry.doctor.commitment_percent !== null ? <span>الالتزام: {entry.doctor.commitment_percent.toLocaleString('ar-EG')}%</span> : null}
                </> : null}
                {row.stagnantStatus === 'available' && <>
                  <span>وحدات اللستة: {row.listItems.toLocaleString('ar-EG')}</span>
                  <span>وحدات الرواكد: {row.stagnantItems.toLocaleString('ar-EG')}</span>
                  <span>حافز الأصناف: {row.incentiveValue.toLocaleString('ar-EG', { maximumFractionDigits: 2 })} جنيه</span>
                </>}
              </div>
              {canExpand ? (
                <button type="button" onClick={() => setExpandedKey(expanded ? null : rowKey)} aria-expanded={expanded} className="mt-2 text-xs font-black text-amber-300 underline">
                  {expanded ? 'إخفاء مكانه ووصوله' : 'مكانه ووصوله'}
                </button>
              ) : null}
              {expandedStanding && entry ? <div className="mt-2"><CompetitionStandingCard standing={expandedStanding} name={entry.doctor.name} branch={entry.branch} daysLeft={daysLeft} own={false} /></div> : null}
            </article>
          );
        })}
      </div>
      <p className="mt-2 px-4 text-xs" style={mutedText}>حافز الأصناف مبني على تفاصيل الفواتير المستوردة للفترة المختارة.</p>
      {!loading && !visibleRows.length ? <div className="p-8 text-center"><div className="text-lg font-black text-white">لا توجد بيانات للمسابقة</div><p className="mt-2 text-sm" style={mutedText}>لا توجد فواتير مرتبطة بالفترة المختارة.</p></div> : null}
    </section>
  </div>;
}
