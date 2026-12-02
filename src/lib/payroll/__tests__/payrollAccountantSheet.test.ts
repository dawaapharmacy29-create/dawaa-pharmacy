import { describe, expect, it } from 'vitest';
import type { EmployeePayrollFinancialCompositionV2 } from '../payrollFinancialCompositionService';
import {
  accountantSheetRow,
  accountantSheetSections,
  accountantSheetTitle,
  buildAccountantWorkbook,
} from '../payrollAccountantSheet';

const row = (
  over: Partial<EmployeePayrollFinancialCompositionV2> & { net: number }
): EmployeePayrollFinancialCompositionV2 => ({
  schema: 'employee_payroll_financial_composition_v2',
  staff_id: 'x',
  month_cycle: '2026-11',
  ready_for_finalization: true,
  source_mode: 'canonical_manual_ledger_v1',
  earnings: {
    base_salary: 0,
    automated_incentives_total: 0,
    performance_incentive_included_in_automated_total: 0,
    target_bonus_included_in_automated_total: 0,
    followup_bonus_included_in_automated_total: 0,
    customer_request_bonus_included_in_automated_total: 0,
    branch_star_bonus_included_in_automated_total: 0,
    list_incentive: 0,
    approved_overtime: 0,
    manual_other_incentives: 0,
  },
  adjustments: {
    manual_adjustment: 0,
    deductions_total: 0,
    expiry_shortage_deduction: 0,
    branch_general_deduction: 0,
    individual_deduction: 0,
    other_deduction: 0,
  },
  preview_net_salary: over.net,
  frozen: false,
  frozen_net_salary: null,
  display_net_salary: over.net,
  double_count_guard: { monthly_incentive_component_reference_only: 0, rule: '' },
  blockers: [],
  warnings: [],
  generated_at: '2026-12-02T05:00:00Z',
  ...over,
});

// محمود القطري, November 2026: delivery pay is split out of the automated total.
const qatari = row({
  net: 4793.05,
  delivery_mode: true,
  earnings: {
    base_salary: 3248.05,
    automated_incentives_total: 3245,
    performance_incentive_included_in_automated_total: 750,
    target_bonus_included_in_automated_total: 0,
    followup_bonus_included_in_automated_total: 0,
    customer_request_bonus_included_in_automated_total: 0,
    branch_star_bonus_included_in_automated_total: 0,
    list_incentive: 0,
    approved_overtime: 0,
    manual_other_incentives: 0,
  },
  adjustments: {
    manual_adjustment: 0,
    deductions_total: 1700,
    expiry_shortage_deduction: 0,
    branch_general_deduction: 0,
    individual_deduction: 0,
    other_deduction: 1700,
  },
  delivery_breakdown: {
    order_pay: 1620,
    trip_pay: 375,
    monthly_incentive: 750,
    quarterly_incentive: 500,
  },
  manual_ledger: {
    entries: [
      { category: 'cash_advance', entry_kind: 'deduction', signed_amount: -500, reason: 'سلف كاش' },
      {
        category: 'cash_advance',
        entry_kind: 'deduction',
        signed_amount: -1200,
        reason: 'سلف كاش 1200',
      },
    ],
    earnings_total: 0,
    deductions_total: 1700,
    adjustments_total: 0,
  },
});

describe('accountantSheetRow', () => {
  it('shows delivery pay apart from the incentives and adds up to the engine net', () => {
    const r = accountantSheetRow(
      { staff_id: 'q', name: 'محمود القطري ', branch: 'فرع الشامي', role: 'delivery' },
      qatari
    );
    expect(r).toMatchObject({
      name: 'محمود القطري',
      role: 'دليفري',
      attendance: 3248.05,
      delivery: 1995,
      incentives: 1250,
      gross: 6493.05,
      advance: 1700,
      deductions: 1700,
      otherDeductions: 0,
      net: 4793,
    });
    // The net is paid in whole pounds, rounded down: 4793.05 → 4793.
    expect(r.net).toBe(4793);
    expect(Math.trunc(r.gross - r.deductions)).toBe(r.net);
  });

  it('reads what is left of an installment and lists the medicine split', () => {
    const r = accountantSheetRow(
      { staff_id: 'h', name: 'حسين', branch: 'فرع شكري', role: 'توصيل' },
      row({
        net: -100,
        adjustments: {
          manual_adjustment: 0,
          deductions_total: 1100,
          expiry_shortage_deduction: 0,
          branch_general_deduction: 0,
          individual_deduction: 0,
          other_deduction: 1100,
        },
        earnings: { ...qatari.earnings, base_salary: 1000, automated_incentives_total: 0 },
        manual_ledger: {
          entries: [
            {
              category: 'advance_installment',
              entry_kind: 'deduction',
              signed_amount: -1000,
              reason: 'أقساط سلف: قسط سلفة · فاضل 5000',
            },
            {
              category: 'medicine_withdrawal',
              entry_kind: 'deduction',
              signed_amount: -100,
              reason: 'مسحوبات أدوية: شكري 100 — كود بي كونكت 9',
            },
          ],
          earnings_total: 0,
          deductions_total: 1100,
          adjustments_total: 0,
        },
      })
    );
    expect(r).toMatchObject({ installment: 1000, installmentLeft: 5000, medicine: 100, net: -100 });
    expect(r.notes).toContain('يترحل');
    expect(r.notes).toContain('أدوية: شكري 100');
  });
});

describe('accountantSheetSections', () => {
  it('groups by the app branch in the file order, management last, highest net first', () => {
    const staff = [
      { staff_id: 'w', name: 'د وائل', branch: 'كل الفروع', role: 'مدير المشتريات' },
      { staff_id: 'a', name: 'أ', branch: 'فرع الشامي' },
      { staff_id: 'b', name: 'ب', branch: 'فرع شكري' },
      { staff_id: 'c', name: 'ج', branch: 'فرع الشامي' },
      { staff_id: 'gone', name: 'مش محسوب', branch: 'فرع شكري' },
    ];
    const rows = new Map([
      ['w', row({ net: 10 })],
      ['a', row({ net: 5 })],
      ['b', row({ net: 1 })],
      ['c', row({ net: 50 })],
    ]);
    const sections = accountantSheetSections(staff, rows);
    expect(sections.map((s) => s.branch)).toEqual(['فرع شكري', 'فرع الشامي', 'الإدارة']);
    expect(sections[1].rows.map((r) => r.name)).toEqual(['ج', 'أ']);
  });
});

describe('buildAccountantWorkbook', () => {
  it('puts every branch on one sheet', async () => {
    const sections = accountantSheetSections(
      [{ staff_id: 'q', name: 'محمود القطري', branch: 'فرع الشامي', role: 'delivery' }],
      new Map([['q', qatari]])
    );
    const workbook = await buildAccountantWorkbook(sections, '2026-11');
    expect(workbook.worksheets).toHaveLength(1);
    expect(workbook.worksheets[0].name).toBe('مرتبات نوفمبر 2026');
    expect(accountantSheetTitle('2026-01').period).toBe('من 26 ديسمبر إلى 25 يناير 2026');
  });
});
