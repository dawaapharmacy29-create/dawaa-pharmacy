import { describe, expect, it } from 'vitest';
import {
  branchShiftError,
  defaultSlot,
  breakdown,
  dueReminder,
  followupsProgress,
  paymentGap,
  nextOpening,
  readAmount,
  searchPeople,
  shiftSlots,
  slotsByDay,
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
  today: '2027-03-31',
  cycle_start: '2027-03-26',
  cycle_end: '2027-04-25',
  sales_target: 1_750_000,
  sales: {
    total: 410_000,
    invoices: 1010,
    last_day: '2027-03-30',
    updated_at: '2027-03-30T08:00:00Z',
    days: [
      { day: '2027-03-26', total: 90_000, invoices: 250 },
      { day: '2027-03-27', total: 110_000, invoices: 250 },
      { day: '2027-03-28', total: 100_000, invoices: 250 },
      { day: '2027-03-29', total: 100_000, invoices: 250 },
      { day: '2027-03-30', total: 10_000, invoices: 10 },
    ],
  },
  previous_average: 392,
  followups: {
    count: 78,
    last_day: '2027-03-27',
    updated_at: '2027-03-27T07:20:00Z',
    days: [
      { day: '2027-03-26', count: 44 },
      { day: '2027-03-27', count: 34 },
    ],
  },
  shortage: { total: 0, invoices: 0, previous: 0, rows: [] },
  people: [],
  closes: { ليلي: 9, صباحي: 18, مسائي: 26 },
  late: { ليلي: 9.5, صباحي: 19, مسائي: 28 },
  missing: [],
  handovers: [],
  ...patch,
});
const handover = (patch: Partial<BranchHandover>): BranchHandover => ({
  id: 'h',
  source: 'app',
  shift_type: 'ليلي',
  shift_date: '2027-03-31',
  submitted_by: 'د',
  submitted_by_staff_id: null,
  recorded_at: '2027-03-31T07:00:00Z',
  total_sales: 1,
  total_expenses: 0,
  cash_sales: 1,
  cash_handover: 1,
  notes: null,
  checklist: null,
  ...patch,
});
const at = (iso: string) => new Date(iso);
const status = (data: BranchShiftPageData, now: Date, day: string, shift: string) =>
  shiftSlots(data, now).find((s) => s.day === day && s.shift === shift)?.status;

describe('branch shift page', () => {
  it('counts closed days only: on the fifth day the forecast rests on four', () => {
    const t = targetProgress(page());
    expect(t).toMatchObject({ through: '2027-03-29', closedDays: 4, done: 400_000, daysLeft: 27 });
    expect(t.remaining).toBe(1_350_000);
    expect(t.perDay).toBe(50_000);
    expect(t.average).toBe(400);
    expect(t.expected).toBe(3_100_000); // 100,000 a day over 31 days
    expect(Math.round(t.expectedPercent ?? 0)).toBe(177);
    expect(Math.round(t.due)).toBe(13);
    expect(t.open.map((d) => d.day)).toEqual(['2027-03-30']);
  });

  it('takes the day in once it is uploaded after it ended', () => {
    const base = page();
    const next = targetProgress(
      page({ sales: { ...base.sales, updated_at: '2027-03-31T07:00:00Z' } })
    );
    expect(next).toMatchObject({ through: '2027-03-30', closedDays: 5, done: 410_000, open: [] });
  });

  it('forecasts follow-ups from their own closed days', () => {
    const f = followupsProgress(page());
    expect(f).toMatchObject({ through: '2027-03-26', closedDays: 1, done: 44, expected: 1364 });
    expect(f.open).toEqual([{ day: '2027-03-27', value: 34 }]);
    // Nothing uploaded since the cycle began, only the last one's days.
    const none = page({
      followups: { count: 0, last_day: '2027-03-25', updated_at: '2027-03-26T07:00:00Z', days: [] },
    });
    expect(followupsProgress(none)).toMatchObject({ closedDays: 0, done: 0, expected: null });
  });

  it('says there is no target or average instead of showing a zero', () => {
    const t = targetProgress(
      page({
        sales_target: null,
        sales: { total: 0, invoices: 0, last_day: null, updated_at: null, days: [] },
      })
    );
    expect(t.percent).toBeNull();
    expect(t.average).toBeNull();
    expect(t.daysLeft).toBe(31);
    expect(t.expected).toBeNull();
  });

  it('opens a shift near its end and marks it late after the deadline', () => {
    // Cairo is UTC+2 in winter: 04:00, 09:29 and 09:30 local; شكري closes the night between 8:00 and 9:30.
    expect(status(page(), at('2027-03-31T02:00:00Z'), '2027-03-31', 'ليلي')).toBe('upcoming');
    expect(status(page(), at('2027-03-31T07:29:00Z'), '2027-03-31', 'ليلي')).toBe('open');
    expect(status(page(), at('2027-03-31T07:30:00Z'), '2027-03-31', 'ليلي')).toBe('late');
  });

  it('matches the details against the total written first', () => {
    expect(paymentGap(10000, [1000, 500, 1000, 7500, 0])).toBe(0);
    expect(paymentGap(10000, [1000, 500, 1000, null, 0])).toBe(7500);
    expect(paymentGap(10000, [1000, 500, 1000, 8000, 0])).toBe(-500);
    expect(paymentGap(0.3, [0.1, 0.2])).toBe(0);
    const h = handover({ cash_sales: 7500, visa_sales: 1000, insta_sales: 1500, other_sales: 0 });
    expect(breakdown(h).map((p) => `${p.label} ${p.amount}`)).toEqual([
      'إنستا باي 1500',
      'فيزا 1000',
      'كاش 7500',
    ]);
  });

  it('says when the next shift opens, across midnight too', () => {
    const next = (iso: string, today: string) => {
      const n = nextOpening(today, at(iso));
      return `${n?.shift} ${n?.at.toISOString()}`;
    };
    expect(next('2027-03-30T10:30:00Z', '2027-03-30')).toBe('صباحي 2027-03-30T11:00:00.000Z'); // 12:30 → 13:00
    expect(next('2027-03-30T20:00:00Z', '2027-03-30')).toBe('ليلي 2027-03-31T03:00:00.000Z'); // 22:00 → 5:00
  });

  it('follows each branch’s own closing hours', () => {
    const shami = page({
      closes: { ليلي: 8, صباحي: 16, مسائي: 24 },
      late: { ليلي: 9, صباحي: 18, مسائي: 26 },
    });
    const evening = at('2027-03-31T16:15:00Z'); // 18:15
    expect(status(shami, evening, '2027-03-31', 'صباحي')).toBe('late');
    expect(status(page(), evening, '2027-03-31', 'صباحي')).toBe('open');
    // الشامي closes the evening by 2:00 on the next day, شكري by 4:00.
    expect(status(shami, at('2027-03-30T23:59:00Z'), '2027-03-30', 'مسائي')).toBe('open');
    expect(status(shami, at('2027-03-31T00:00:00Z'), '2027-03-30', 'مسائي')).toBe('late');
    expect(status(page(), at('2027-03-31T01:59:00Z'), '2027-03-30', 'مسائي')).toBe('open');
    expect(status(page(), at('2027-03-31T02:00:00Z'), '2027-03-30', 'مسائي')).toBe('late');
  });

  it('names who was punched in when a shift was missed', () => {
    const data = page({ missing: [{ day: '2027-03-31', shift: 'ليلي', people: ['محمد عمر'] }] });
    const slot = shiftSlots(data, at('2027-03-31T08:30:00Z')).find(
      (s) => s.day === '2027-03-31' && s.shift === 'ليلي'
    );
    expect(slot).toMatchObject({ status: 'late', onDuty: ['محمد عمر'] });
  });

  it('chimes when the closing window ends, once a quarter, and stops when handed over', () => {
    const due = (iso: string, data = page()) =>
      dueReminder(shiftSlots(data, at(iso)), data, at(iso));
    expect(due('2027-03-31T16:59:00Z')).toBeNull(); // 18:59
    expect(due('2027-03-31T17:00:00Z')?.slot.shift).toBe('صباحي'); // 19:00
    expect(due('2027-03-31T17:00:00Z')?.key).toBe(due('2027-03-31T17:14:00Z')?.key);
    expect(due('2027-03-31T17:00:00Z')?.key).not.toBe(due('2027-03-31T17:15:00Z')?.key);
    const handed = page({
      handovers: [handover({ shift_type: 'صباحي', recorded_at: '2027-03-31T17:05:00Z' })],
    });
    expect(due('2027-03-31T17:15:00Z', handed)).toBeNull();
  });

  it('lists the branch’s people and finds the other branch’s by typing', () => {
    const people = [
      { id: '1', name: 'د/ عمرو صلاح', here: true, has_pin: true },
      { id: '2', name: 'د احمد حافظ', here: false, has_pin: true },
    ];
    expect(searchPeople(people, '').map((p) => p.id)).toEqual(['1']);
    expect(searchPeople(people, 'د أحمد').map((p) => p.id)).toEqual(['2']);
  });

  it('picks the shift being handed over by the clock, never a forgotten one', () => {
    const auto = (iso: string, data = page()) =>
      defaultSlot(shiftSlots(data, at(iso)), data.closes, at(iso));
    expect(auto('2027-03-31T06:00:00Z')).toMatchObject({ day: '2027-03-31', shift: 'ليلي' });
    // 20:15: the evening has opened, but the morning that closed at 18:00 is still the one being handed over.
    expect(auto('2027-03-31T18:15:00Z')).toMatchObject({ shift: 'صباحي' });
    expect(auto('2027-03-31T20:30:00Z')).toMatchObject({ day: '2027-03-31', shift: 'مسائي' });
    // The night is handed over: last evening was forgotten, so it is not offered by itself.
    expect(auto('2027-03-31T07:30:00Z', page({ handovers: [handover({})] }))).toBeNull();
  });

  it('groups the recent shifts by day in working order', () => {
    const [today] = slotsByDay(
      shiftSlots(page({ handovers: [handover({ total_sales: 900 })] }), at('2027-03-31T08:30:00Z'))
    );
    expect(today.slots.map((s) => s.shift)).toEqual(['ليلي', 'صباحي', 'مسائي']);
    expect(today).toMatchObject({ day: '2027-03-31', total: 900 });
  });

  it('is done once handed over, and lets go of what was missed before the page opened', () => {
    const night = page({
      today: '2027-01-02',
      handovers: [handover({ shift_date: '2026-12-31' })],
    });
    const slots = shiftSlots(night, at('2027-01-02T17:30:00Z')); // 19:30
    expect(slots.map((s) => `${s.day} ${s.shift} ${s.status}`)).toEqual([
      '2027-01-02 مسائي upcoming',
      '2027-01-02 صباحي late',
      '2026-12-31 ليلي done',
    ]);
  });

  it('reads a Base44 evening saved after midnight as the day before', () => {
    const data = page({
      handovers: [
        handover({
          source: 'base44',
          shift_type: 'مسائي',
          shift_date: '2027-03-30',
          recorded_at: '2027-03-29T23:30:00Z',
        }),
      ],
    });
    const now = at('2027-03-31T06:00:00Z');
    expect(status(data, now, '2027-03-29', 'مسائي')).toBe('done');
    expect(status(data, now, '2027-03-30', 'مسائي')).toBe('late');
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
      expenses: [
        { category: 'أخرى', description: 'ورق مكنة الفيزا', amount: 200, payment_source: 'cash' },
      ],
    };
    expect(shiftMoney({ ...row, source: 'app' })).toMatchObject({
      expenses: 200,
      toAccountant: 4800,
      cashVariance: 0,
    });
    expect(shiftMoney(row).expenses).toBe(0);
  });

  it('locks each shared account to this page', () => {
    expect(branchShiftAccountBranch(SHOKRY)).toBe('فرع شكري');
    expect(singleAccountRoute(SHOKRY)).toBe(BRANCH_SHIFT_PATH);
    expect(canAccessAccountRoute(BRANCH_SHIFT_PATH, SHOKRY)).toBe(true);
    expect(canAccessAccountRoute(BRANCH_SHIFT_PATH, 'someone-else')).toBe(false);
  });
});
