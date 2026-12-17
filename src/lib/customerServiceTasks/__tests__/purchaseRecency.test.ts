import { describe, expect, it } from 'vitest';
import type { DailyTask } from '../api';
import { accurateInactivityReason, daysSincePurchase, isOutdatedInactivityTask, withLatestTaskPurchase } from '../purchaseRecency';

const task = (extra: Partial<DailyTask> = {}): DailyTask => ({
  id: 't1', source: 'lost', priority: '7', queue_date: '2026-12-18', attempt_no: 1,
  reason: 'مااشتراش من 90 يوم', result: null, last_purchase_date: '2026-09-19',
  last_purchase_amount: 500, ...extra,
} as DailyTask);

describe('daily customer service purchase recency', () => {
  it('removes a stale automatic inactivity task after yesterday’s actual purchase', () => {
    const corrected = withLatestTaskPurchase(task(), '2026-12-17');
    expect(corrected.last_purchase_date).toBe('2026-12-17');
    expect(corrected.last_purchase_amount).toBeNull();
    expect(isOutdatedInactivityTask(corrected, '2026-12-18')).toBe(true);
  });
  it('keeps explicit callbacks, complaints, requests, new customers and completed tasks', () => {
    const fresh = { last_purchase_date: '2026-12-17' };
    for (const extra of [{ priority: '1' }, { source: 'doctor_case' }, { source: 'request' },
      { source: 'new_customer' }, { result: 'answered' }, { attempt_no: 2 },
      { source: 'declining', reason: 'صرف آخر ٣٠ يوم 200 ج مقابل 500 ج' }])
      expect(isOutdatedInactivityTask(task({ ...fresh, ...extra }), '2026-12-18')).toBe(false);
  });
  it('never downgrades a newer snapshot and uses local calendar days', () => {
    expect(withLatestTaskPurchase(task(), '2026-08-01').last_purchase_date).toBe('2026-09-19');
    expect(daysSincePurchase('2026-12-18', '2026-12-17')).toBe(1);
    expect(daysSincePurchase('2026-12-18', '2026-12-19')).toBeNull();
    expect(accurateInactivityReason(task({ last_purchase_date: '2026-10-01' }), '2026-12-18')).toBe('مااشتراش من 78 يوم');
  });
});
