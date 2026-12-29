import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
import { payrollCycleDirectory, type HRStaffDirectoryRow } from '../staffDirectoryService';

const row = (staff_id: string, active: boolean, username = staff_id): HRStaffDirectoryRow => ({
  account_id: username, staff_id, username, name: username, branch: null, role: null, active,
});

describe('payrollCycleDirectory', () => {
  it('adds only the leavers with payroll in the cycle, after the active staff', () => {
    const rows = [row('left-in-cycle', false), row('active', true), row('left-long-ago', false)];
    expect(payrollCycleDirectory(rows, ['active', 'left-in-cycle']).map((r) => r.staff_id)).toEqual(['active', 'left-in-cycle']);
  });
  it('lists nobody twice when a person has more than one account', () => {
    const rows = [row('a', true, 'a1'), row('a', false, 'a2'), row('b', false, 'b1'), row('b', false, 'b2')];
    expect(payrollCycleDirectory(rows, ['a', 'b']).map((r) => r.username)).toEqual(['a1', 'b1']);
  });
});
