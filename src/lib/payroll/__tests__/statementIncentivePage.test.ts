import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));

import { buildStatementPages, type DoctorScorecardRow } from '../employeePayrollStatementPdfLegacy';
import { breakdownFromScheme, type IncentiveBreakdown } from '../incentiveBreakdown';

const statement = (delivery: boolean, incentive: number) =>
  ({
    staff: { id: 'x', name: 'موظف', branch: 'فرع' },
    cycle: { month_cycle: '2026-12', start: '2026-11-26', end: '2026-12-25' },
    delivery_mode: delivery,
    finalization: { ready: true, blockers: [] },
    attendance: { days: [] },
    overtime: { summary: {} },
    missing_punch: { summary: {} },
    time_off: {
      requests: [
        {
          kind: 'annual_leave',
          label: 'إجازة ملغية',
          status: 'cancelled',
          start_date: '2026-12-06',
        },
      ],
    },
    transactions: { summary: {} },
    payroll_engine: {},
    annual_leave: { balances: [] },
    financial: {
      display_net_salary: incentive,
      earnings: { automated_incentives_total: incentive },
      adjustments: { deductions_total: 0, manual_adjustment: 0 },
      manual_ledger: { entries: [] },
      delivery_breakdown: delivery
        ? {
            monthly_incentive: incentive,
            order_pay: 0,
            trip_pay: 0,
            classification: { rates: { order_rate: 10 } },
          }
        : null,
    },
  }) as unknown as Parameters<typeof buildStatementPages>[0];

const scorecard = {
  rows: [
    {
      id: 'other',
      branch: 'فرع',
      branch_target: 1000,
      branch_sales_total: 900,
    } as DoctorScorecardRow,
  ],
};
const breakdown: IncentiveBreakdown = {
  unit: 'points',
  cap: 1000,
  total: 800,
  level: 2,
  promotion: { days: 25, minutes: 200, moves: 700 },
  items: [
    { label: 'بند الحضور', got: 15, max: 15 },
    { label: 'تقييم الإدارة', got: 65, max: 85 },
  ],
};

describe('incentive page', () => {
  it('shows delivery staff their levels and items, never the branch sales', () => {
    const page = buildStatementPages(statement(true, 800), null, scorecard, '', null, breakdown)[1];
    expect(page).not.toContain('مبيعات الفرع');
    expect(page).toContain('المستويات التلاتة');
    expect(page).toContain('مستواك');
    expect(page).toContain('بند الحضور');
  });

  it('does not explain an amount the payroll did not pay', () => {
    expect(
      buildStatementPages(statement(true, 700), null, null, '', null, breakdown)[1]
    ).not.toContain('بند الحضور');
  });

  it('leaves a cancelled leave out of the first page', () => {
    expect(buildStatementPages(statement(false, 0), null, null)[0]).not.toContain('إجازة ملغية');
  });

  it('leaves out a settlement that was cancelled', () => {
    const data = statement(false, 0);
    const row = (over: object) => ({ entry_kind: 'adjustment', category: 'salary', metadata: {}, ...over });
    (data.financial.manual_ledger as unknown as { entries: object[] }).entries = [
      row({ id: 'a', signed_amount: 70, reason: 'تسوية ملغية' }),
      row({ id: 'b', signed_amount: -70, reason: 'إلغاء التسوية', reversal_of: 'a' }),
      row({ id: 'c', signed_amount: 20, reason: 'تسوية قائمة' }),
    ];
    const page = buildStatementPages(data, null, null)[0];
    expect(page).not.toContain('تسوية ملغية');
    expect(page).not.toContain('إلغاء التسوية');
    expect(page).toContain('تسوية قائمة');
  });

  it('tells the employee which late days were multiplied', () => {
    const data = statement(false, 0);
    Object.assign(data.payroll_engine, { late_multiplier_days: [{ work_date: '2026-12-26', late_minutes: 63, multiplier: 4, extra_minutes: 189 }] });
    const page = buildStatementPages(data, null, null)[0];
    expect(page).toContain('مضاعفة التأخير');
    expect(page).toContain('٢٦/١٢ (٦٣ د ×٤)');
    expect(buildStatementPages(statement(false, 0), null, null)[0]).not.toContain('مضاعفة التأخير');
  });

  it('reads the items an approved evaluation saved', () => {
    const scheme = {
      total: 800,
      presence: { factor: 0.8 },
      items: [{ key: 'branch_target', amount: 1000, max: 1000, basis: 'x' }],
    };
    expect(breakdownFromScheme(scheme)).toMatchObject({
      unit: 'egp',
      total: 800,
      factor: 0.8,
      items: [{ label: 'مبيعات الفرع', got: 1000, max: 1000 }],
    });
    expect(breakdownFromScheme(null)).toBeNull();
  });
});
