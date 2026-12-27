import { describe, expect, it } from 'vitest';
import { buildCycleScores, type LabEvidence } from '../buildCycleScores';
import { labVersionForCycle } from '../catalog';
import { approveEvaluationCycle, buildApprovalRows } from '../cycleApproval';
import { DECEMBER_2026_RULES, incentive3000, presenceFactorFor, type Incentive3000Input } from '../incentive3000';

const base: Incentive3000Input = {
  cycleShare: 1, branchSalesPct: 100, conversations: 90, cameras: 90, followups: 220, branchFollowups: 1500, completeRequests: 25, workedDays: 22,
};
const amount = (input: Partial<Incentive3000Input>, key: string) => incentive3000({ ...base, ...input }).items.find((item) => item.key === key)!.amount;

describe('3000 EGP scheme', () => {
  it('pays 3000 when every item is full', () => expect(incentive3000(base).total).toBe(3000));

  it('reads each item from its own tiers', () => {
    expect([100, 99.9, 95, 90, 89.9].map((v) => amount({ branchSalesPct: v }, 'branch_target'))).toEqual([1000, 600, 600, 400, 0]);
    expect([90, 85, 84.97, 84.9, 80, 79.9].map((v) => amount({ conversations: v }, 'conversation_quality'))).toEqual([650, 400, 400, 200, 200, 0]);
    expect([220, 209, 198, 187, 186].map((v) => amount({ followups: v }, 'followup_requests'))).toEqual([400, 300, 200, 100, 0]);
    expect([30, 10].map((v) => amount({ completeRequests: v }, 'complete_requests'))).toEqual([300, 120]);
  });

  it('scales follow-ups with the branch and pays none under 75%', () => {
    expect(amount({ branchFollowups: 1200 }, 'followup_requests')).toBeCloseTo(320);
    expect(amount({ branchFollowups: 1110 }, 'followup_requests')).toBe(0);
    expect(amount({ branchFollowups: 3000 }, 'followup_requests')).toBe(400);
  });

  it('multiplies by attended days', () => {
    expect([22, 21, 18, 17, 15, 14, 12, 11].map(presenceFactorFor)).toEqual([1, 0.8, 0.8, 0.6, 0.6, 0.4, 0.4, 0]);
  });

  it('counts approved leave as attendance without raising the follow-up target', () => {
    const result = incentive3000({ ...base, conversations: 82.96, cameras: null, branchSalesPct: 89, followups: 277, branchFollowups: 919, completeRequests: 14, workedDays: 19, leaveDays: 5 }, DECEMBER_2026_RULES);
    expect(result.presence).toMatchObject({ days: 19, leaveDays: 5, factor: 1 });
    expect(result.total).toBe(936);
    expect(result.items.find((item) => item.key === 'followup_requests')!.basis).toContain('١٣٣');
  });

  it('an item nobody reviewed is worth 0 and says so', () => {
    const camera = incentive3000({ ...base, cameras: null }).items.find((item) => item.key === 'invoice_review')!;
    expect(camera).toMatchObject({ amount: 0, value: null });
    expect(camera.missing).toBeTruthy();
  });

  it('projects a running cycle', () => {
    expect(incentive3000({ ...base, cycleShare: 0.5, followups: 110, branchFollowups: 750, completeRequests: 13, workedDays: 11 }).total).toBe(3000);
  });

  // The amounts the owner approved for December 2026: [conversations, own follow-ups, requests, days, approved].
  const december: Array<[number, number, number, number, number, number, number]> = [
    [103.5, 875, 86.94, 355, 37, 23, 2450], [103.5, 875, 86.49, 187, 24, 25, 2438], [103.5, 875, 84.97, 140, 9, 23, 1996],
    [103.5, 875, 81.57, 178, 0, 23, 1750], [103.5, 875, 83.42, 0, 17, 14, 642], [89, 919, 84.4, 242, 30, 24, 1068],
    [89, 919, 85.3, 69, 3, 25, 836], [89, 919, 84.28, 154, 0, 22, 768], [89, 919, 82.96, 277, 14, 19, 748], [89, 919, 83.96, 90, 9, 27, 508],
    [89, 919, 87.78, 39, 3, 7, 0],
  ];
  it.each(december)('December 2026 as approved (%d%% sales, %d branch follow-ups, %d chats)', (sales, branchFollowups, conversations, followups, completeRequests, workedDays, approved) => {
    expect(incentive3000({ cycleShare: 1, branchSalesPct: sales, conversations, cameras: null, followups, branchFollowups, completeRequests, workedDays }, DECEMBER_2026_RULES).total).toBe(approved);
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
    // 1000 sales + 400 chats + 650 cameras + 400 follow-ups + 0 requests.
    expect(d1.earned).toMatchObject({ total: 2450, bonus: 1000, performance: 1450 });
    expect(d1.total).toBe(81.7);
    expect(d1.readiness).toBe('ready');
    expect(d1.star).toBeUndefined();
    expect(scores.find((row) => row.staffId !== 'd1')!.earned).toBeUndefined();
    const rows = buildApprovalRows(scores, '2026-12-26');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model_version: 'v8.0', performance_egp: 1450, bonus_egp: 1000, star_egp: 0 });
  });

  it('refuses to approve December 2026, which was paid by hand', async () => {
    await expect(approveEvaluationCycle('2026-12', [])).rejects.toThrow();
  });
});
