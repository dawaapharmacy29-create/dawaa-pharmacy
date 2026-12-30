import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

import { compensationChangeLines } from './PayrollEmployeeTools';

describe('compensation request', () => {
  it('lists only what changes', () => {
    const previous = { hourly_rate: 700, overtime_hour_rate: 0, salary_calculation_mode: 'attendance_hours_v1' };
    expect(compensationChangeLines({ previous, proposed: { ...previous, hourly_rate: 800 } })).toEqual(['سعر الساعة الشهري: 700 ← 800']);
    expect(compensationChangeLines({ previous: null, proposed: { ...previous } })).toEqual([
      'سعر الساعة الشهري: — ← 700',
      'طريقة الحساب: — ← الساعات الفعلية المعتمدة',
    ]);
  });
});
