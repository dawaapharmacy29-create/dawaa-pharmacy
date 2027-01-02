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

  it('shows a doctor without any sales figure', () => {
    const row = { id: 'x', name: 'موظف', branch: 'فرع', branch_target: 1000, branch_sales_total: 98765, sales_total: 43210, sales_share_pct: 44, avg_invoice: 321, score: 80, rank_in_branch: 1, branch_size: 1, followups: 7, customer_requests: 3, sales_rank: 1, avg_invoice_rank: 1, list_rank: 1, followups_rank: 1, requests_rank: 1 } as unknown as DoctorScorecardRow;
    const page = buildStatementPages(statement(false, 0), null, { rows: [row] })[1];
    expect(page).toContain('شغلك الشهر ده');
    for (const gone of ['٩٨٬٧٦٥', '٤٣٬٢١٠', '٣٢١', 'مبيعاتك', 'مبيعات الفرع', 'الأول في الفرع في المبيعات']) expect(page).not.toContain(gone);
  });

  it('measures a doctor against what was asked, never against a colleague', () => {
    const rows = [
      { id: 'x', name: 'موظف', branch: 'فرع', followups: 178, customer_requests: 3 },
      { id: 'y', name: 'زميل', branch: 'فرع', followups: 355, customer_requests: 48 },
    ] as unknown as DoctorScorecardRow[];
    const own = (achievement: IncentiveBreakdown['achievement']) =>
      buildStatementPages(statement(false, 0), null, { rows }, '', null, { unit: 'egp', cap: 3000, total: 1, items: [], achievement })[1];
    // 178 of 161 is the full 40, 93 of 100 is 37.2 of 40, 104.8% is the full 20.
    const page = own({ followups: 178, followups_target: 161, conversations: 93, avg_invoice_pct: 104.8 });
    expect(page).toContain('٩٧ من ١٠٠');
    expect(page).not.toContain('زميل');
    expect(page).not.toContain('ترتيب');
    // Without evaluated conversations their weight goes to the other two.
    expect(own({ followups: 80, followups_target: 160, avg_invoice_pct: 100 })).toContain('٦٧ من ١٠٠');
  });

  it('counts a reward management recorded in the incentives', () => {
    const data = statement(false, 0);
    (data.financial.manual_ledger as unknown as { entries: object[] }).entries = [
      { id: 'a', entry_kind: 'earning', category: 'incentive', signed_amount: 400, reason: 'حافز الالتزام بالمواعيد', metadata: {} },
    ];
    const page = buildStatementPages(data, null, scorecard)[1];
    expect(page).toContain('حافز الالتزام بالمواعيد');
    expect(page).toMatch(/إجمالي حوافزك<\/div><div[^>]*>٤٠٠/);
    expect(page).not.toContain('مبيعات');
  });

  it('does not explain an amount the payroll did not pay', () => {
    expect(
      buildStatementPages(statement(true, 700), null, null, '', null, breakdown)[1]
    ).not.toContain('بند الحضور');
  });

  it('leaves a cancelled leave out of the first page', () => {
    expect(buildStatementPages(statement(false, 0), null, null)[0]).not.toContain('إجازة ملغية');
  });

  it('counts an unpaid day by permission as a rest day', () => {
    const data = statement(false, 0);
    const day = (date: string, resolution_status: string) => ({ date, status: 'approved', resolution_status, first_in: null, last_out: null, candidate_hours: 0, payroll_eligible_hours: 0 });
    Object.assign(data.attendance, { days: [day('2026-12-06', 'approved_time_off'), day('2026-12-07', 'approved_time_off'), day('2026-12-08', 'off_day')] });
    const leave = (kind: string, start_date: string) => ({ kind, label: 'إجازة اعتيادية', status: 'approved', start_date, end_date: start_date });
    Object.assign(data.time_off, { requests: [leave('annual_leave', '2026-12-06'), leave('approved_absence', '2026-12-07')] });
    const page = buildStatementPages(data, null, null)[0];
    for (const text of ['يوم مدفوع', 'ساعات مدفوعة الأجر']) expect(page).toContain(text);
    expect(page).toMatch(/>راحة<\/div><div[^>]*>٢</);
    expect(page).not.toContain('إجازة بإذن');
    expect(page).not.toContain('الساعات الفعلية');
    expect(page).not.toContain('إجازة اعتيادية');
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

  it('marks late days in the calendar and says what the multiplier took', () => {
    const data = statement(false, 0);
    const day = (date: string) => ({ date, status: 'approved', resolution_status: 'late', first_in: date + 'T15:20:00Z', last_out: date + 'T23:00:00Z', candidate_hours: 7 });
    Object.assign(data.attendance, { days: [day('2026-12-26'), day('2026-12-27')] });
    Object.assign(data.payroll_engine, {
      base_payable_hours: 10,
      true_hourly_rate: 30,
      late_multiplier_days: [
        { work_date: '2026-12-26', late_minutes: 63, multiplier: 4, extra_minutes: 189 },
        { work_date: '2026-12-27', late_minutes: 12, multiplier: 1, extra_minutes: 0 },
      ],
    });
    const page = buildStatementPages(data, null, null)[0];
    expect(page).toContain('بعد خصم ٣ س ٩ د ضعف التأخير');
    expect(page).toContain('تأخير ٦٣ د ×٤');
    expect(page).toContain('تأخير ١٢ د<');
    expect(buildStatementPages(statement(false, 0), null, null)[0]).not.toContain('ضعف التأخير');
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
