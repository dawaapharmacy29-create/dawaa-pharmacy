import { describe, expect, it } from 'vitest';
import type { EmployeePayrollFinancialCompositionV2 } from '../payrollFinancialCompositionService';
import { accountantSheetRow } from '../payrollAccountantSheet';
import { workRuleLedgerTotals } from '../workRuleLedger';
import { ruleCounts, rulesForGroup, workRuleGroupOf, type WorkRule } from '../workRulesService';

const reward = {
  id: 'r1',
  category: 'work_rule',
  entry_kind: 'earning',
  signed_amount: 50,
  reason: 'مكافأة قاعدة: تقييم عالي من عميل',
  reference_note: 'قواعد الشغل 01/12/2026 · سكرين شوت',
  created_by_name: 'د وائل',
  metadata: { incident_date: '2026-12-01' },
};
const penalty = {
  id: 'p1',
  category: 'work_rule',
  entry_kind: 'deduction',
  signed_amount: -100,
  reason: 'جزاء قاعدة: مشكلة مع زميل',
  reference_note: 'قواعد الشغل 03/12/2026',
  created_by_name: 'د وائل',
  metadata: { incident_date: '2026-12-03' },
};
const penalty2 = { ...penalty, id: 'p2', signed_amount: -50, reason: 'جزاء قاعدة: نسيان البصمة' };
const cancelPenalty = {
  id: 'x1',
  category: 'work_rule',
  entry_kind: 'adjustment',
  signed_amount: 50,
  reversal_of: 'p2',
  reason: 'إلغاء قاعدة: اعتراض مقبول',
};
const cancelReward = {
  id: 'x2',
  category: 'work_rule',
  entry_kind: 'adjustment',
  signed_amount: -50,
  reversal_of: 'r1',
  reason: 'إلغاء قاعدة: غلط',
};

describe('workRuleLedgerTotals', () => {
  it('nets cancelled rules out of their own column', () => {
    const t = workRuleLedgerTotals([
      reward,
      penalty,
      penalty2,
      cancelPenalty,
      { category: 'jamiya', entry_kind: 'deduction', signed_amount: -500 },
    ]);
    expect(t.rewards).toBe(50);
    expect(t.penalties).toBe(100);
    expect(t.penaltyReversals).toBe(50);
    expect(t.lines).toHaveLength(3);
    expect(t.lines.find((l) => l.title === 'نسيان البصمة')?.cancelled).toBe(true);
    expect(t.lines[0]).toMatchObject({
      date: '1/12',
      title: 'تقييم عالي من عميل',
      amount: 50,
      note: 'سكرين شوت',
    });
    expect(t.summary).toBe('تقييم عالي من عميل، مشكلة مع زميل');
    expect(workRuleLedgerTotals([reward, cancelReward]).rewards).toBe(0);
  });
});

describe('accountantSheetRow with work rules', () => {
  // As the engine sees it: earnings 50 (reward), deductions 150 (both penalties), adjustment +50 (one penalty back).
  const composition = {
    schema: 'employee_payroll_financial_composition_v2',
    staff_id: 'x',
    month_cycle: '2026-12',
    ready_for_finalization: true,
    source_mode: 'canonical_manual_ledger_v1',
    earnings: {
      base_salary: 5000,
      automated_incentives_total: 0,
      list_incentive: 0,
      approved_overtime: 0,
      manual_other_incentives: 50,
    },
    adjustments: { manual_adjustment: 50, deductions_total: 150, other_deduction: 150 },
    display_net_salary: 4950,
    manual_ledger: { entries: [reward, penalty, penalty2, cancelPenalty] },
  } as unknown as EmployeePayrollFinancialCompositionV2;

  it('shows rewards and penalties in their columns and keeps the net', () => {
    const row = accountantSheetRow(
      { staff_id: 'x', name: 'د تجربة', branch: 'فرع شكري', role: 'pharmacist' },
      composition
    );
    expect(row.ruleRewards).toBe(50);
    expect(row.rulePenalties).toBe(100);
    expect(row.allowances).toBe(0);
    expect(row.otherDeductions).toBe(0);
    expect(row.gross).toBe(5050);
    expect(row.deductions).toBe(100);
    expect(row.gross - row.deductions).toBe(4950);
    expect(row.net).toBe(4950);
    expect(row.notes).toContain('قواعد: ');
  });
});

describe('work rule groups', () => {
  it('maps every role of the staff list', () => {
    expect(workRuleGroupOf({ role: 'pharmacist' })).toBe('doctor');
    expect(workRuleGroupOf({ role: 'صيدلاني' })).toBe('doctor');
    expect(workRuleGroupOf({ role: 'branch_manager' })).toBe('doctor');
    expect(workRuleGroupOf({ role: 'توصيل' })).toBe('delivery');
    expect(workRuleGroupOf({ role: 'ممرض' })).toBe('delivery');
    expect(workRuleGroupOf({ role: 'assistant', delivery: true })).toBe('delivery');
    expect(workRuleGroupOf({ role: 'مساعد صيدلي' })).toBe('assistant');
    expect(workRuleGroupOf({ role: 'assistant', name: 'هبه محمد' })).toBe('cs');
    expect(workRuleGroupOf({ role: 'فريق دواء ألفا' })).toBe('cs');
    expect(workRuleGroupOf({ role: 'مدير عام' })).toBeNull();
  });

  it("gives a role its own rules plus everyone's, and counts the ones applied", () => {
    const rule = (code: string, role_group: WorkRule['role_group']) =>
      ({
        code,
        role_group,
        rule_kind: 'penalty',
        title: code,
        amount: 50,
        details: null,
        max_per_cycle: null,
        max_per_week: null,
        sort_order: 1,
      }) as WorkRule;
    const rules = [rule('a', 'all'), rule('d', 'doctor'), rule('v', 'delivery')];
    expect(rulesForGroup(rules, 'doctor').map((r) => r.code)).toEqual(['a', 'd']);
    expect(rulesForGroup(rules, null)).toEqual([]);
    const counts = ruleCounts([
      { rule_code: 'a', status: 'charged', applied_amount: 50 },
      { rule_code: 'a', status: 'warning', applied_amount: 0 },
      { rule_code: 'a', status: 'reversed', applied_amount: 50 },
    ]);
    expect(counts.get('a')).toEqual({ times: 2, amount: 50 });
  });
});
