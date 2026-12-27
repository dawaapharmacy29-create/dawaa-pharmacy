import { describe, expect, it } from 'vitest';
import { statementIncentives } from '../statementIncentives';

const line = (over: Record<string, unknown>) => ({
  category: 'incentive',
  entry_kind: 'earning',
  signed_amount: 0,
  metadata: {},
  ...over,
});

describe('statementIncentives', () => {
  it('adds the monthly incentive lines whether they raise or lower the total', () => {
    const result = statementIncentives([
      line({ signed_amount: 1000, reference_note: 'doctor-incentive-3000-2026-12' }),
      line({
        signed_amount: -100,
        entry_kind: 'adjustment',
        reference_note: 'doctor-incentive-3000-2026-12-new-split',
      }),
    ]);
    expect(result).toMatchObject({
      monthly: true,
      total: 900,
      fromAdditions: 1000,
      fromSettlements: -100,
      targetCancelled: 0,
    });
    expect(result.lines.size).toBe(2);
  });

  it('nets a cancelled automated target without calling it a monthly incentive', () => {
    const result = statementIncentives([
      line({
        signed_amount: -600,
        entry_kind: 'adjustment',
        metadata: { cancels: 'automated_target_bonus' },
      }),
    ]);
    expect(result).toMatchObject({
      monthly: false,
      total: -600,
      fromAdditions: 0,
      fromSettlements: -600,
      targetCancelled: -600,
    });
  });

  it('leaves other additions, settlements and deductions where they were', () => {
    const result = statementIncentives([
      line({ signed_amount: 50, reference_note: 'night cover' }),
      line({ signed_amount: 505, category: 'other' }),
      line({ signed_amount: 200, entry_kind: 'adjustment', category: 'deduction' }),
      line({ signed_amount: -30, entry_kind: 'deduction', reference_note: 'doctor-incentive-x' }),
    ]);
    expect(result).toMatchObject({ monthly: false, total: 0 });
    expect(result.lines.size).toBe(0);
  });
});
