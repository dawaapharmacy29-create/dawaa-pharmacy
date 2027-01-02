import { describe, expect, it } from 'vitest';
import { paidAnnualLeaveCount, statementDayLook } from '../statementDayLook';

describe('payroll statement attendance day', () => {
  it('shows approved leave, not a missing-punch warning, when only an isolated punch exists', () => {
    expect(statementDayLook({ status: 'approved', resolution_status: 'approved_time_off', first_in: '2026-12-15T12:14:00Z', last_out: null })).toEqual({ tone: 'blue', tag: '' });
  });
  it('keeps complete attendance on a leave day visible as work', () => {
    expect(statementDayLook({ status: 'approved', resolution_status: 'approved_time_off', first_in: 'in', last_out: 'out' })).toEqual({ tone: 'teal', tag: 'حضور' });
  });
  it('does not suppress a single punch for an unapproved day', () => {
    expect(statementDayLook({ status: 'pending_review', resolution_status: 'approved_time_off', first_in: 'in', last_out: null })).toEqual({ tone: 'amber', tag: 'بصمة واحدة' });
  });
  it('shows a day off as rest when its only punch is the exit of the night before', () => {
    const day = { status: 'approved', resolution_status: 'worked_on_off', first_in: null, last_out: '2026-11-25T22:58:49Z', payroll_eligible_hours: 0 };
    expect(statementDayLook(day)).toEqual({ tone: 'grey', tag: '' });
    expect(statementDayLook({ ...day, last_out: '2026-11-26T15:00:00Z' }).tone).toBe('amber');
    expect(statementDayLook({ ...day, status: 'pending_review' }).tone).toBe('amber');
  });
  it('preserves absence, normal leave and rest day classification', () => {
    const day = { status: 'approved', first_in: null, last_out: null };
    expect(statementDayLook({ ...day, resolution_status: 'absence_review' }).tone).toBe('red');
    expect(statementDayLook({ ...day, resolution_status: 'approved_time_off' }).tone).toBe('blue');
    expect(statementDayLook({ ...day, resolution_status: 'off_day' }).tone).toBe('grey');
  });
});

describe('paid annual leave evidence', () => {
  it('distinguishes a confirmed zero from unavailable or invalid engine data', () => {
    expect(paidAnnualLeaveCount(3)).toBe(3);
    expect(paidAnnualLeaveCount(0)).toBe(0);
    expect(paidAnnualLeaveCount(undefined)).toBeNull();
    expect(paidAnnualLeaveCount(null)).toBeNull();
    expect(paidAnnualLeaveCount(-1)).toBeNull();
    expect(paidAnnualLeaveCount('3')).toBeNull();
  });
});
