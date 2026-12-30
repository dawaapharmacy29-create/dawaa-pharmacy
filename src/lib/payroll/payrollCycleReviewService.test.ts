import { beforeEach, describe, expect, it, vi } from 'vitest';

const review = vi.hoisted(() => vi.fn());
const stage = vi.hoisted(() => vi.fn());
const finalize = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('@/lib/hr/payrollCurrentFinalizationService', () => ({
  reviewPayrollStagedSnapshot: review,
  stagePayrollFinalSnapshot: stage,
}));
vi.mock('@/lib/hr/payrollContractService', () => ({ finalizePayrollSnapshotV2: finalize }));

import {
  approvePayrollReviewRows,
  closePayrollCycle,
  payrollReviewState,
  payrollReviewTotals,
  stagePayrollCycle,
  type PayrollReviewRow,
} from './payrollCycleReviewService';

const row = (id: string, extra: Partial<PayrollReviewRow> = {}): PayrollReviewRow => ({
  snapshot_id: id, staff_id: id, staff_name: id, branch: null, net: 100.9, ready: true, saved_at: '',
  saved_by_me: false, decision: null, reviewer_name: null, reviewed_at: null, finalized: false, ...extra,
});

describe('payroll cycle review', () => {
  beforeEach(() => {
    review.mockReset().mockResolvedValue({});
  });

  it('names the state of each version', () => {
    expect(payrollReviewState(row('a'))).toBe('waiting');
    expect(payrollReviewState(row('a', { ready: false }))).toBe('blocked');
    expect(payrollReviewState(row('a', { saved_by_me: true }))).toBe('own');
    expect(payrollReviewState(row('a', { decision: 'rejected' }))).toBe('rejected');
    expect(payrollReviewState(row('a', { decision: 'approved', saved_by_me: true }))).toBe('approved');
    expect(payrollReviewState(row('a', { decision: 'approved', finalized: true }))).toBe('finalized');
  });

  it('totals whole pounds and leaves negative salaries out of what is paid', () => {
    const totals = payrollReviewTotals([row('a'), row('b', { net: 50.2 }), row('c', { net: -30.5 })]);
    expect(totals).toMatchObject({ people: 3, payable: 150, paidPeople: 2 });
  });

  it('lets the cycle close only when every salary is approved', () => {
    const approved = row('a', { decision: 'approved' });
    expect(payrollReviewTotals([approved, row('b')]).closable).toEqual([]);
    expect(payrollReviewTotals([approved, row('b', { decision: 'rejected' })]).closable).toEqual([]);
    expect(payrollReviewTotals([approved, row('b', { decision: 'approved', finalized: true })]).closable).toEqual([approved]);
  });

  it('saves and closes one by one, keeping the reason of each refusal', async () => {
    stage.mockResolvedValue({});
    expect(await stagePayrollCycle([{ staff_id: 'x' }, { staff_id: 'y' }], '2026-12')).toEqual({});
    expect(stage.mock.calls.map(([args]) => args)).toEqual([{ staffId: 'x', monthCycle: '2026-12' }, { staffId: 'y', monthCycle: '2026-12' }]);
    finalize.mockImplementation(async (id) => {
      if (id === 'a') throw new Error('snapshot_changed_or_blocked_before_finalization');
      return {};
    });
    const failed = await closePayrollCycle([row('a'), row('b')]);
    expect(finalize.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
    expect(Object.keys(failed)).toEqual(['a']);
    expect(failed.a).toContain('اتغيرت');
  });

  it('approves only waiting versions and carries on after a refusal', async () => {
    review.mockImplementation(async ({ snapshotId }) => {
      if (snapshotId === 'b') throw new Error('cannot_approve_changed_snapshot');
      return {};
    });
    const progress = vi.fn();
    const failed = await approvePayrollReviewRows(
      [row('a'), row('b'), row('no', { decision: 'rejected' }), row('own', { saved_by_me: true }), row('c')],
      progress
    );
    expect(review.mock.calls.map(([args]) => [args.snapshotId, args.decision])).toEqual([
      ['a', 'approved'], ['b', 'approved'], ['c', 'approved'],
    ]);
    expect(Object.keys(failed)).toEqual(['b']);
    expect(failed.b).toContain('اتغيرت');
    expect(progress).toHaveBeenLastCalledWith(5);
  });
});
