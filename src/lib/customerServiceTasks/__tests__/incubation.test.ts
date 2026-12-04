import { describe, expect, it } from 'vitest';
import { cohortLift, type IncubationCohort } from '../incubation';

const cohort = (arm: 'incubate' | 'control', members: number, returned: number, spend_90: number) =>
  ({
    cohort_month: '2026-12-01',
    branch: 'فرع شكري',
    arm,
    members,
    started_on: '2026-12-05',
    returned,
    returned_twice: 0,
    reached: 0,
    closed: 0,
    spend_30: 0,
    spend_60: 0,
    spend_90,
    baseline_month: 0,
    total_90: 0,
    days_in: 30,
  }) satisfies IncubationCohort;

describe('incubation lift against the control group', () => {
  it('counts only what came back beyond the control group', () => {
    const lift = cohortLift(cohort('incubate', 100, 30, 900), cohort('control', 25, 5, 400));
    expect(lift.returnRate).toBeCloseTo(0.3);
    expect(lift.controlRate).toBeCloseTo(0.2);
    expect(lift.extraReturned).toBe(10);
    expect(lift.extraPerMember).toBe(500);
  });

  it('says nothing about the lift without a control group', () => {
    const lift = cohortLift(cohort('incubate', 100, 30, 900), undefined);
    expect(lift.extraReturned).toBeNull();
    expect(lift.extraPerMember).toBeNull();
  });
});
