import { describe, expect, it } from 'vitest';
import {
  branchShiftError,
  defaultSlot,
  readAmount,
  shiftSlots,
  targetProgress,
  type BranchHandover,
  type BranchShiftPageData,
} from '@/lib/branchShift';
import { shiftMoney } from '@/lib/shiftHandoverLedger';
import {
  BRANCH_SHIFT_PATH,
  branchShiftAccountBranch,
  canAccessAccountRoute,
  singleAccountRoute,
} from '@/lib/core/permissionSystem';

const SHOKRY = 'b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a01';
const page = (patch: Partial<BranchShiftPageData> = {}): BranchShiftPageData => ({
  branch: 'فرع شكري',
  today: '2026-12-31',
  cycle_start: '2026-12-26',
  cycle_end: '2027-01-25',
  sales_target: 1_750_000,
  sales: { total: 267_047, invoices: 700, last_day: '2026-12-30', updated_at: null, days: [] },
  previous_average: 392,
  followups: { count: 78, last_day: '2026-12-27' },
  losses: null,
  people: [],
  handovers: [],
  ...patch,
});
const handover = (patch: Partial<BranchHandover>): BranchHandover => ({
  id: 'h',
  source: 'app',
  shift_type: 'ليلي',
  shift_date: '2026-12-31',
  submitted_by: 'د',
  submitted_by_staff_id: null,
  recorded_at: '2026-12-31T07:00:00Z',
  total_sales: 1,
  total_expenses: 0,
  cash_sales: 1,
  cash_handover: 1,
  notes: null,
  checklist: null,
  received_by: null,
  received_at: null,
  receive_note: null,
  ...patch,
});
const at = (iso: string) => new Date(iso);
const status = (data: BranchShiftPageData, now: Date, day: string, shift: string) =>
  shiftSlots(data, now).find((s) => s.day === day && s.shift === shift)?.status;

describe('branch shift page', () => {
  it('spreads what is left of the target over the days after the last invoices', () => {
    const t = targetProgress(page());
    expect(t.daysLeft).toBe(26);
    expect(t.remaining).toBe(1_482_953);
    expect(Math.round(t.perDay)).toBe(57_037);
    expect(Math.round(t.due)).toBe(16);
    expect(Math.round(t.average ?? 0)).toBe(381);
  });

  it('says there is no target or average instead of showing a zero', () => {
    const t = targetProgress(
      page({ sales_target: null, sales: { total: 0, invoices: 0, last_day: null, updated_at: null, days: [] } })
    );
    expect(t.percent).toBeNull();
    expect(t.average).toBeNull();
    expect(t.daysLeft).toBe(31);
  });

  it('opens a shift near its end and marks it late after the deadline', () => {
    // Cairo is UTC+2 in winter: 04:00, 08:00 and 11:00 local.
    expect(status(page(), at('2026-12-31T02:00:00Z'), '2026-12-31', 'ليلي')).toBe('upcoming');
    expect(status(page(), at('2026-12-31T06:00:00Z'), '2026-12-31', 'ليلي')).toBe('open');
    expect(status(page(), at('2026-12-31T09:00:00Z'), '2026-12-31', 'ليلي')).toBe('late');
  });

  it('starts the form on the shift that is ending, even when an older one was missed', () => {
    const slot = defaultSlot(shiftSlots(page(), at('2026-12-31T06:00:00Z')));
    expect(slot).toMatchObject({ day: '2026-12-31', shift: 'ليلي' });
    const handed = shiftSlots(page({ handovers: [handover({})] }), at('2026-12-31T07:30:00Z'));
    expect(defaultSlot(handed)).toBeNull();
  });

  it('waits for the receiver on an app handover only', () => {
    const now = at('2026-12-31T07:30:00Z');
    expect(status(page({ handovers: [handover({})] }), now, '2026-12-31', 'ليلي')).toBe('submitted');
    expect(status(page({ handovers: [handover({ received_at: '2026-12-31T07:20:00Z' })] }), now, '2026-12-31', 'ليلي')).toBe('received');
    expect(status(page({ handovers: [handover({ source: 'base44' })] }), now, '2026-12-31', 'ليلي')).toBe('received');
  });

  it('reads a Base44 evening saved after midnight as the day before', () => {
    const data = page({
      handovers: [handover({ source: 'base44', shift_type: 'مسائي', shift_date: '2026-12-30', recorded_at: '2026-12-29T23:30:00Z' })],
    });
    const now = at('2026-12-31T06:00:00Z');
    expect(status(data, now, '2026-12-29', 'مسائي')).toBe('received');
    expect(status(data, now, '2026-12-30', 'مسائي')).toBe('late');
  });

  it('reads amounts typed in Arabic or English and refuses the rest', () => {
    expect(readAmount('١٢٥٠')).toBe(1250);
    expect(readAmount('1,250.5')).toBe(1250.5);
    expect(readAmount('')).toBe(0);
    expect(readAmount('-5')).toBeNull();
    expect(readAmount('12a')).toBeNull();
  });

  it('explains a refusal and never hides an unknown failure', () => {
    expect(branchShiftError({ message: 'already_submitted' })).toContain('متسلّم');
    expect(branchShiftError(new Error('Failed to fetch'))).toContain('ماتسجلش');
  });

  it('counts an app expense as spending even when its text names a payment method', () => {
    const row = {
      total_sales: 6500,
      cash_sales: 5000,
      visa_sales: 1500,
      cash_handover: 4800,
      expenses: [{ category: 'أخرى', description: 'ورق مكنة الفيزا', amount: 200, payment_source: 'cash' }],
    };
    expect(shiftMoney({ ...row, source: 'app' })).toMatchObject({ expenses: 200, toAccountant: 4800, cashVariance: 0 });
    expect(shiftMoney(row).expenses).toBe(0);
  });

  it('locks each shared account to this page', () => {
    expect(branchShiftAccountBranch(SHOKRY)).toBe('فرع شكري');
    expect(singleAccountRoute(SHOKRY)).toBe(BRANCH_SHIFT_PATH);
    expect(canAccessAccountRoute(BRANCH_SHIFT_PATH, SHOKRY)).toBe(true);
    expect(canAccessAccountRoute(BRANCH_SHIFT_PATH, 'someone-else')).toBe(false);
  });
});
