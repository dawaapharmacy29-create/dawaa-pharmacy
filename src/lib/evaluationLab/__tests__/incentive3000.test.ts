import { describe, expect, it } from 'vitest';
import { buildCycleScores, type LabEvidence } from '../buildCycleScores';
import { labVersionForCycle } from '../catalog';
import { approveEvaluationCycle, buildApprovalRows } from '../cycleApproval';
import { DECEMBER_2026_RULES, incentive3000, presenceFactorFor, type Incentive3000Input } from '../incentive3000';

const base: Incentive3000Input = {
  cycleShare: 1, branchSalesPct: 100, conversations: 90, cameras: 90, followups: 220, branchFollowups: 1500, workedDays: 22,
};
const amount = (input: Partial<Incentive3000Input>, key: string) => incentive3000({ ...base, ...input }).items.find((item) => item.key === key)!.amount;

describe('3000 EGP scheme', () => {
  it('pays 3000 when every item is full', () => expect(incentive3000(base).total).toBe(3000));

  it('reads each item from its own tiers', () => {
    expect([100, 99.9, 95, 90, 89.9].map((v) => amount({ branchSalesPct: v }, 'branch_target'))).toEqual([1100, 650, 650, 450, 0]);
    expect([90, 85, 84.97, 84.9, 80, 79.9].map((v) => amount({ conversations: v }, 'conversation_quality'))).toEqual([700, 450, 450, 225, 225, 0]);
    expect([220, 209, 198, 187, 186].map((v) => amount({ followups: v }, 'followup_requests'))).toEqual([500, 375, 250, 125, 0]);
  });

  it('scales follow-ups with the branch and pays none under 75%', () => {
    expect(amount({ branchFollowups: 1200 }, 'followup_requests')).toBeCloseTo(400);
    expect(amount({ branchFollowups: 1110 }, 'followup_requests')).toBe(0);
    expect(amount({ branchFollowups: 3000 }, 'followup_requests')).toBe(500);
  });

  it('multiplies by attended days', () => {
    expect([22, 21, 18, 17, 15, 14, 12, 11].map(presenceFactorFor)).toEqual([1, 0.8, 0.8, 0.6, 0.6, 0.4, 0.4, 0]);
  });

  it('counts approved leave as attendance without raising the follow-up target', () => {
    const result = incentive3000({ ...base, conversations: 82.96, cameras: null, branchSalesPct: 89, followups: 277, branchFollowups: 919, workedDays: 19, leaveDays: 5 }, DECEMBER_2026_RULES);
    expect(result.presence).toMatchObject({ days: 19, leaveDays: 5, factor: 1 });
    expect(result.total).toBe(910);
    expect(result.items.find((item) => item.key === 'followup_requests')!.basis).toContain('١٣٣');
  });

  it('an item nobody reviewed is worth 0 and says so', () => {
    const camera = incentive3000({ ...base, cameras: null }).items.find((item) => item.key === 'invoice_review')!;
    expect(camera).toMatchObject({ amount: 0, value: null });
    expect(camera.missing).toBeTruthy();
  });

  it('projects a running cycle', () => {
    expect(incentive3000({ ...base, cycleShare: 0.5, followups: 110, branchFollowups: 750, workedDays: 11 }).total).toBe(3000);
  });

  // December 2026's real numbers on these items: [sales %, branch follow-ups, conversations, own follow-ups, days with leave, total].
  const december: Array<[number, number, number, number, number, number]> = [
    [103.5, 875, 86.94, 355, 23, 2438], [103.5, 875, 86.49, 187, 25, 2438], [103.5, 875, 84.97, 140, 23, 2109],
    [103.5, 875, 81.57, 178, 23, 1988], [103.5, 875, 83.42, 0, 14, 620], [89, 919, 84.4, 242, 24, 910],
    [89, 919, 85.3, 69, 25, 900], [89, 919, 84.28, 154, 22, 910], [89, 919, 83.96, 90, 27, 450],
  ];
  it.each(december)('December 2026 numbers (%d%% sales, %d branch follow-ups, %d chats)', (sales, branchFollowups, conversations, followups, workedDays, total) => {
    expect(incentive3000({ cycleShare: 1, branchSalesPct: sales, conversations, cameras: null, followups, branchFollowups, workedDays }, DECEMBER_2026_RULES).total).toBe(total);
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
    invoices: days.map((date) => ({ staffId: 'd1', net: 1000, date, coded: true, branch: 'فرع شكري', deliveryStaffId: null })),
    reviews: [], requests: [], purchases: [], dormantSources: [], violations: [],
    attendance: days.map((date) => ({ staffId: 'd1', date, status: 'manager_approved_actual_punches', hasFirstIn: true, scheduled: true, lateMinutes: 0, approved: true })),
    targets: [{ branch: 'فرع شكري', targetAmount: 22000 }],
    followupRequests: [{ staffId: 'd1', requests: 220, branch: 'فرع شكري' }, { staffId: 'x', requests: 1280, branch: 'فرع شكري' }],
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
    // 1100 sales + 450 chats + 700 cameras + 500 follow-ups.
    expect(d1.earned).toMatchObject({ total: 2750, bonus: 1100, performance: 1650 });
    expect(d1.total).toBe(91.7);
    expect(d1.readiness).toBe('ready');
    expect(d1.star).toBeUndefined();
    expect(scores.find((row) => row.staffId !== 'd1')!.earned).toBeUndefined();
    const rows = buildApprovalRows(scores, '2026-12-26');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model_version: 'v8.0', performance_egp: 1650, bonus_egp: 1100, star_egp: 0 });
  });

  it('refuses to approve December 2026, which was paid by hand', async () => {
    await expect(approveEvaluationCycle('2026-12', [])).rejects.toThrow();
  });
});
