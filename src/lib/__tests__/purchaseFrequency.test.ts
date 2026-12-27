import { describe, expect, it } from 'vitest';
import { dayAwarePurchaseStatus } from '../customers/purchaseFrequency';

const november = (...days: number[]) => days.map((d) => `2026-11-${String(d).padStart(2, '0')}`);
const status = (day: number, current: number, dates: string[]) =>
  dayAwarePurchaseStatus({
    currentMonthCount: current,
    previousMonthCount: dates.length,
    invoiceDates: dates,
    today: new Date(2026, 11, day),
  });

describe('dayAwarePurchaseStatus', () => {
  it('does not call a customer stopped before last month reached the same day', () => {
    expect(status(2, 0, november(10, 20, 25))).toBe('طبيعي');
    expect(status(21, 0, november(10, 20, 25))).toBe('توقف عن الشراء');
  });

  it('asks for a follow-up after one purchase in the same days of last month', () => {
    expect(status(12, 0, november(10, 20))).toBe('يحتاج متابعة');
  });

  it('projects this month before reporting a drop', () => {
    expect(status(15, 1, november(1, 5, 20, 25, 28))).toBe('انخفض الشراء المتوقع');
    expect(status(15, 2, november(1, 5, 9, 25))).toBe('أقل من نفس الفترة السابقة');
    expect(status(15, 3, november(1, 5, 20, 25))).toBe('طبيعي');
  });

  it('counts only last month and ignores missing dates', () => {
    expect(
      dayAwarePurchaseStatus({
        currentMonthCount: 0,
        previousMonthCount: 0,
        invoiceDates: ['2026-10-01', '2026-10-02', null, undefined],
        today: new Date(2026, 11, 20),
      })
    ).toBe('طبيعي');
  });
});
