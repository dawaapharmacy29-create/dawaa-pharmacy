import { describe, expect, it } from 'vitest';
import { statementDayLook } from '../statementDayLook';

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
  it('preserves absence, normal leave and rest day classification', () => {
    const day = { status: 'approved', first_in: null, last_out: null };
    expect(statementDayLook({ ...day, resolution_status: 'absence_review' }).tone).toBe('red');
    expect(statementDayLook({ ...day, resolution_status: 'approved_time_off' }).tone).toBe('blue');
    expect(statementDayLook({ ...day, resolution_status: 'off_day' }).tone).toBe('grey');
  });
});
