import { describe, expect, it } from 'vitest';
import { buildCycleScores, type LabEvidence } from '../buildCycleScores';
import { labVersionForCycle } from '../catalog';
import { approveEvaluationCycle, buildApprovalRows } from '../cycleApproval';
import { avgInvoiceAgainstHours, DECEMBER_2026_RULES, incentive3000, presenceFactorFor, type Incentive3000Input } from '../incentive3000';

const base: Incentive3000Input = {
  cycleShare: 1, branchSalesPct: 100, conversations: 90, cameras: 90, followups: 220, branchFollowups: 1300, avgInvoice: { average: 300, expected: 300 }, workedDays: 22,
};
const amount = (input: Partial<Incentive3000Input>, key: string) => incentive3000({ ...base, ...input }).items.find((item) => item.key === key)!.amount;

describe('3000 EGP scheme', () => {
  it('pays 3000 when every item is full', () => expect(incentive3000(base).total).toBe(3000));

  it('reads each item from its own tiers', () => {
    expect([100, 99.9, 95, 90, 89.9].map((v) => amount({ branchSalesPct: v }, 'branch_target'))).toEqual([1000, 600, 600, 400, 0]);
    expect([90, 85, 84.97, 84.9, 80, 79.9].map((v) => amount({ conversations: v }, 'conversation_quality'))).toEqual([600, 400, 400, 200, 200, 0]);
    expect([220, 209, 198, 187, 186].map((v) => amount({ followups: v }, 'followup_requests'))).toEqual([400, 300, 200, 100, 0]);
    expect([300, 285, 270, 255, 254].map((average) => amount({ avgInvoice: { average, expected: 300 } }, 'avg_invoice_target'))).toEqual([400, 300, 200, 100, 0]);
  });

  it('scales follow-ups with the branch and pays none under 75%', () => {
    expect(amount({ branchFollowups: 1040 }, 'followup_requests')).toBeCloseTo(320);
    expect(amount({ branchFollowups: 970 }, 'followup_requests')).toBe(0);
    expect(amount({ branchFollowups: 975 }, 'followup_requests')).toBeCloseTo(300);
    expect(amount({ branchFollowups: 3000 }, 'followup_requests')).toBe(400);
  });

  it('multiplies by attended days', () => {
    expect([22, 21, 18, 17, 15, 14, 12, 11].map(presenceFactorFor)).toEqual([1, 0.8, 0.8, 0.6, 0.6, 0.4, 0.4, 0]);
  });

  it('counts approved leave as attendance without raising the follow-up target', () => {
    const result = incentive3000({ ...base, conversations: 82.96, cameras: null, branchSalesPct: 89, followups: 277, branchFollowups: 919, avgInvoice: { average: 121.7, expected: 100 }, workedDays: 19, leaveDays: 5 }, DECEMBER_2026_RULES);
    expect(result.presence).toMatchObject({ days: 19, leaveDays: 5, factor: 1 });
    expect(result.total).toBe(1168);
    expect(result.items.find((item) => item.key === 'followup_requests')!.basis).toContain('١٣٣');
  });

  it('an item nobody reviewed is worth 0 and says so', () => {
    const camera = incentive3000({ ...base, cameras: null }).items.find((item) => item.key === 'invoice_review')!;
    expect(camera).toMatchObject({ amount: 0, value: null });
    expect(camera.missing).toBeTruthy();
  });

  it('projects a running cycle', () => {
    expect(incentive3000({ ...base, cycleShare: 0.5, followups: 110, branchFollowups: 650, workedDays: 11 }).total).toBe(3000);
  });

  // December 2026's real numbers on these items: [sales %, branch follow-ups, conversations, own follow-ups, average invoice %, days, total].
  const december: Array<[number, number, number, number, number, number, number]> = [
    [103.5, 875, 86.94, 355, 119.8, 23, 2550], [103.5, 875, 86.49, 187, 111.8, 25, 2550], [103.5, 875, 84.97, 140, 93.1, 23, 2088],
    [103.5, 875, 81.57, 178, 104.8, 23, 2150], [103.5, 875, 83.42, 0, 85.5, 14, 600], [89, 919, 84.4, 242, 94.6, 24, 968],
    [89, 919, 85.3, 69, 84.4, 25, 800], [89, 919, 84.28, 154, 94, 22, 968], [89, 919, 83.96, 90, 100.1, 27, 800],
  ];
  it.each(december)('December 2026 numbers (%d%% sales, %d branch follow-ups, %d chats)', (sales, branchFollowups, conversations, followups, invoicePct, workedDays, total) => {
    expect(incentive3000({ cycleShare: 1, branchSalesPct: sales, conversations, cameras: null, followups, branchFollowups, avgInvoice: { average: invoicePct, expected: 100 }, workedDays }, DECEMBER_2026_RULES).total).toBe(total);
  });
});

describe('average invoice against the same hours', () => {
  const rows = (count: number, net: number, at: string, branch = 'فرع شكري') => Array.from({ length: count }, () => ({ branch, net, at }));
  // Cairo is UTC+2 in winter: 10:00 → noon, 23:00 → 1 am.
  const noon = '2026-12-01T10:00:00Z', night = '2026-12-01T23:00:00Z';
  const earlier = [...rows(30, 400, noon), ...rows(30, 100, night), ...rows(30, 999, noon, 'فرع الشامي')];

  it('reads a night doctor against the night, in his own branch', () => {
    expect(avgInvoiceAgainstHours(rows(5, 110, night), earlier)).toEqual({ average: 110, expected: 100 });
    expect(avgInvoiceAgainstHours(rows(5, 300, noon), earlier)).toEqual({ average: 300, expected: 400 });
  });
  it('counts one invoice up to 3000 and skips returns', () => {
    expect(avgInvoiceAgainstHours([...rows(1, 50000, noon), ...rows(1, 1000, noon), ...rows(1, -500, noon)], earlier)!.average).toBe(2000);
  });
  it('falls back to the branch for a rare hour, and to nothing without a base', () => {
    expect(avgInvoiceAgainstHours(rows(2, 250, '2026-12-01T05:00:00Z'), earlier)!.expected).toBe(250);
    expect(avgInvoiceAgainstHours(rows(2, 250, noon), [])).toBeNull();
  });
  it('is zero and says so when there is nothing to compare with', () => {
    const item = incentive3000({ ...base, avgInvoice: null }).items.find((row) => row.key === 'avg_invoice_target')!;
    expect(item).toMatchObject({ amount: 0, max: 400 });
    expect(item.missing).toBeTruthy();
  });
});

describe('v8.0 in the monthly evaluation', () => {
  const days = Array.from({ length: 22 }, (_, i) => new Date(Date.UTC(2026, 11, 27 + i)).toISOString().slice(0, 10));
  const evidence: LabEvidence = {
    staff: [
      { id: 'd1', name: 'د ١', role: 'pharmacist', branch: 'فرع شكري' },
      { id: '43c5a028-9fcc-419b-8453-2ae0b43a9707', name: 'خدمة العملاء', role: 'pharmacist', branch: 'فرع شكري' },
    ],
    cycle: { start: '2026-12-26', endExclusive: '2027-01-26' },
    invoices: days.flatMap((date) => [500, 500].map((net) => ({ staffId: 'd1', net, date, coded: true, branch: 'فرع شكري', deliveryStaffId: null, at: `${date}T10:00:00Z` }))),
    previousInvoices: days.map((date) => ({ staffId: 'd1', net: 500, branch: 'فرع شكري', at: `${date}T10:00:00Z` })),
    earlierInvoices: days.map((date) => ({ staffId: 'x', net: 550, branch: 'فرع شكري', at: `${date}T10:00:00Z` })),
    reviews: [], requests: [], purchases: [], dormantSources: [], violations: [],
    attendance: days.map((date) => ({ staffId: 'd1', date, status: 'manager_approved_actual_punches', hasFirstIn: true, scheduled: true, lateMinutes: 0, approved: true })),
    targets: [{ branch: 'فرع شكري', targetAmount: 22000 }],
    followupRequests: [{ staffId: 'd1', requests: 220, branch: 'فرع شكري' }, { staffId: 'x', requests: 1080, branch: 'فرع شكري' }],
    ownConversations: [{ staffId: 'd1', reviews: 100, human: 0, awaiting: 0, average: 86 }],
    reviewScores: [{ staffId: 'd1', invoiceReviews: 8, invoiceAvg: 91, conversationReviews: 0, conversationMissing: 0, conversationAvg: null }],
  };

  it('starts with the cycle of 26/12/2026', () => {
    expect(labVersionForCycle('2026-11-26')).toBe('v7.1');
    expect(labVersionForCycle('2026-12-26')).toBe('v8.0');
    expect(labVersionForCycle(undefined)).toBe('v7.1');
  });

  it('scores the doctor by his incentive, and leaves the customer-service lead out', () => {
    const scores = buildCycleScores(evidence);
    const d1 = scores.find((row) => row.staffId === 'd1')!;
    // 1000 sales + 400 chats + 600 cameras + 400 follow-ups + 300 average invoice (500 against 525 = 95.2%).
    expect(d1.earned).toMatchObject({ total: 2700, bonus: 1000, performance: 1700 });
    expect(d1.total).toBe(90);
    expect(d1.readiness).toBe('ready');
    expect(d1.star).toBeUndefined();
    expect(scores.find((row) => row.staffId !== 'd1')!.earned).toBeUndefined();
    const rows = buildApprovalRows(scores, '2026-12-26');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model_version: 'v8.0', performance_egp: 1700, bonus_egp: 1000, star_egp: 0 });
  });

  it('refuses to approve December 2026, which was paid by hand', async () => {
    await expect(approveEvaluationCycle('2026-12', [])).rejects.toThrow();
  });
});
