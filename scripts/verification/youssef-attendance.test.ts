import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffDirectoryIdentity } from '../../src/lib/readModels/staffDirectoryReadModel';
const api = vi.hoisted(() => ({ daily: vi.fn(), detail: vi.fn(), roster: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: {}, isSupabaseConfigured: true }));
vi.mock('../../src/lib/attendance/attendanceOperationsService', () => ({
  getAttendanceDailyCommand: api.daily,
}));
vi.mock('../../src/lib/attendance/attendanceBreakdownService', () => ({
  getStaffAttendanceDetail: api.detail,
  getBranchAttendanceRoster: api.roster,
}));
import {
  attendanceAsk,
  clock,
  personDay,
  readAttendance,
  spell,
} from '../../src/lib/youssefAttendance';

// أسماء تجريبية، مش موظفين حقيقيين.
const person = (id: string, name: string, active = true): StaffDirectoryIdentity => ({
  id,
  name,
  active,
  branch: 'فرع شكري',
  role: 'test',
  username: null,
  status: null,
  source: 'staff',
});
const staff = [
  person('1', 'د/ سمر'),
  person('2', 'د سمير فهمي'),
  person('3', 'سمير عوض'),
  person('4', 'أبو العز'),
  person('5', 'د/ سمر (سجل مدمج)', false),
];
const today = '2026-12-30';
const ask = (text: string, last?: Parameters<typeof attendanceAsk>[3]) =>
  attendanceAsk(text, staff, today, last);

describe('attendance questions about one person', () => {
  it.each([
    'د سمر بصمت الساعه كام ؟',
    'سمر جت امتى',
    'هي سمر جت النهارده؟',
    'بصمة سمر',
    'سمر بصمت؟',
    'يا يوسف سمر حضرت الساعة كام',
    'سمر اتأخرت النهارده؟',
    'حضور دكتورة سمر النهارده',
  ])('%s', (text) => {
    expect(ask(text)).toEqual({
      kind: 'person',
      id: '1',
      name: 'د/ سمر',
      period: { startDate: today, endDate: today },
    });
  });
  it('reads the day and the cycle from the same words', () => {
    expect(ask('سمر بصمت امبارح الساعه كام')).toMatchObject({
      id: '1',
      period: { startDate: '2026-12-29', endDate: '2026-12-29' },
    });
    expect(ask('تأخير سمر من أول الدورة')).toMatchObject({
      kind: 'person',
      period: { startDate: '2026-12-26', endDate: today },
    });
  });
  it('asks which one, then accepts the bare name for the same day', () => {
    const which = ask('سمير بصم امبارح الساعه كام');
    expect(which).toMatchObject({ kind: 'say', followups: ['د سمير فهمي', 'سمير عوض'] });
    const last = { period: (which as { period: { startDate: string; endDate: string } }).period };
    expect(ask('سمير عوض', last)).toMatchObject({
      kind: 'person',
      id: '3',
      period: { startDate: '2026-12-29' },
    });
    expect(ask('مبيعات النهارده', last)).toBeNull();
  });
  it('continues on the same person', () => {
    const last = { period: { startDate: today, endDate: today }, id: '1', name: 'د/ سمر' };
    expect(ask('وامبارح؟', last)).toMatchObject({ id: '1', period: { startDate: '2026-12-29' } });
    expect(ask('طب وسمير فهمي؟', last)).toMatchObject({ id: '2' });
    expect(ask('والشامي؟', last)).toBeNull();
    expect(ask('تمام شكرا', last)).toBeNull();
  });
  it('says the name is unknown instead of a branch summary', () => {
    expect(ask('د مجهول بصم الساعه كام')).toMatchObject({ kind: 'say' });
  });
});

describe('attendance questions about everyone', () => {
  it('lists the day or the late period', () => {
    expect(ask('مين بصم النهارده')).toMatchObject({ kind: 'day', branch: null });
    expect(ask('راجع التاخير من اول الدوره')).toMatchObject({
      kind: 'late',
      branch: null,
      period: { startDate: '2026-12-26' },
    });
    expect(ask('تأخير الشامي من أول الدورة')).toMatchObject({ kind: 'late', branch: 'فرع الشامي' });
  });
  it.each([
    'حضور النهارده',
    'مين اتأخر النهارده',
    'مبيعات سمر النهارده',
    'اخصم من سمر 50 جنيه تأخير',
    'مرتب سمر',
    'الطلبات المتأخرة',
    'ليه سمر اتأخرت',
    'سجل بصمة سمر',
    'اعمل عرض على أهم الأصناف',
    'رصيد صنف وصل امتى',
  ])('leaves «%s» to its own path', (text) => expect(ask(text)).toBeNull());
});

describe('answers', () => {
  const row = {
    staff_id: '1',
    staff_name: 'د/ سمر',
    branch: 'فرع شكري',
    work_date: today,
    shift_start: '15:00:00',
    shift_end: '23:00:00',
    first_check_in: '2026-12-30T15:14:29Z',
    last_check_out: null,
    late_minutes: 134,
    early_leave_minutes: 0,
    attendance_status: 'sync_pending_checkout',
    approved_exception_type: null,
  };
  beforeEach(() => {
    api.daily.mockReset();
    api.detail.mockReset();
    api.roster.mockReset();
  });
  it('states the punch in Cairo time with the delay', async () => {
    api.daily.mockResolvedValue([row]);
    const { text } = await readAttendance(ask('د سمر بصمت الساعه كام') as never, today);
    expect(text).toContain('بصمة الحضور الساعة **' + clock('2026-12-30T15:14:29Z') + '**');
    expect(clock('2026-12-30T15:14:29Z')).toContain('٥:١٤');
    expect(text).toContain('ساعتين و١٤ دقيقة');
    expect(text).toContain('الانصراف: لسه');
  });
  it('separates no punch yet, day off and an absent record', () => {
    const none = { ...row, first_check_in: null, late_minutes: 0 };
    expect(personDay({ ...none, attendance_status: 'sync_pending' }, 'س', today, today)).toContain(
      'لسه بتتحدّث'
    );
    expect(personDay({ ...none, attendance_status: 'off' }, 'س', today, today)).toContain(
      'إجازة أسبوعية'
    );
    expect(personDay({ ...none, attendance_status: 'absent' }, 'س', '2026-12-29', today)).toContain(
      'قبل ما تعتبرها غياب'
    );
    expect(personDay(undefined, 'س', today, today)).toContain('مفيش شيفت ولا بصمة');
  });
  it('fails instead of claiming there are no punches', async () => {
    api.daily.mockResolvedValue([]);
    await expect(readAttendance(ask('سمر بصمت امتى') as never, today)).rejects.toThrow();
  });
  it('ranks the late period for every branch', async () => {
    api.roster.mockImplementation(async (b: string) =>
      b === 'فرع شكري'
        ? [
            { staff_name: 'أ', total_late_minutes: 20, late_days: 1 },
            { staff_name: 'ب', total_late_minutes: 0, late_days: 0 },
          ]
        : b === 'فرع الشامي'
          ? [{ staff_name: 'ج', total_late_minutes: 90, late_days: 2 }]
          : []
    );
    const result = await readAttendance(ask('راجع التاخير من اول الدوره') as never, today);
    expect(result.table?.rows).toEqual([
      ['ج', 'الشامي', 2, 90],
      ['أ', 'شكري', 1, 20],
    ]);
    expect(result.text).toContain('ساعة و٣٠ دقيقة');
  });
  it('keeps unreviewed days and today out of the confirmed total', async () => {
    const d = (date: string, late: number, state: string) => ({
      attendance_date: date,
      first_in: late ? date + 'T14:00:00Z' : null,
      last_out: null,
      late_minutes: late,
      approval_state: state,
    });
    api.detail.mockResolvedValue({
      days: [
        d('2026-12-28', 60, 'approved'),
        d('2026-12-29', 90, 'pending_review'),
        d(today, 0, 'not_materialized'),
      ],
      summary: {
        late_days: 1,
        total_late_minutes: 60,
        actual_worked_days: 1,
        pending_review_days: 1,
      },
    });
    const { text, table } = await readAttendance(ask('تأخير سمر من أول الدورة') as never, today);
    expect(text).toContain('**ساعة** في يوم واحد');
    expect(text).toContain('غير ساعة و٣٠ دقيقة في يوم واحد لسه تحت المراجعة');
    expect(text).toContain('النهارده لسه ماتحسبش');
    expect(table?.rows[2][1]).toBe('لسه ماتحسبش');
  });
  it('spells whole hours', () => {
    expect(spell(60)).toBe('ساعة');
    expect(spell(0)).toBe('٠ دقيقة');
  });
});
