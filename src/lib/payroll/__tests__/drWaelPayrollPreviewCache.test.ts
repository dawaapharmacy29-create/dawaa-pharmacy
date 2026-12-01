import { describe, expect, it } from 'vitest';
import { payrollBlockerGroups } from '../drWaelPayrollPreviewCache';
import type { EmployeePayrollFinancialCompositionV2 } from '../payrollFinancialCompositionService';

const row = (blockers: Array<Record<string, unknown>>, frozen = false) =>
  ({ blockers, frozen }) as unknown as EmployeePayrollFinancialCompositionV2;

describe('payrollBlockerGroups', () => {
  it('counts each employee once per blocker, most common first, and skips closed or failed rows', () => {
    const label = (b: Record<string, unknown>) => String(b.code);
    const groups = payrollBlockerGroups(
      [
        { staffId: 'a', row: row([{ code: 'eval' }, { code: 'orders' }, { code: 'eval' }]) },
        { staffId: 'b', row: row([{ code: 'eval' }]) },
        { staffId: 'c', row: row([{ code: 'orders' }], true) },
        { staffId: 'd', row: null },
      ],
      label
    );
    expect(groups).toEqual([
      { label: 'eval', staffIds: ['a', 'b'] },
      { label: 'orders', staffIds: ['a'] },
    ]);
  });
});
