import { describe, expect, it } from 'vitest';
import { compareToUsual, todayProgress, type ImpactGroup } from '../results';

const group = (matured: number, rate: number | null): ImpactGroup => ({
  reached: matured,
  back: 0,
  value: 0,
  matured,
  matured_back: 0,
  rate,
});

describe('compareToUsual', () => {
  it('waits until both sides have enough customers', () => {
    expect(compareToUsual(group(10, 0.3), { n: 50, back: 5, rate: 0.1 })).toEqual({ kind: 'wait' });
    expect(compareToUsual(group(40, 0.3), { n: 8, back: 1, rate: 0.1 })).toEqual({ kind: 'wait' });
    expect(compareToUsual(group(40, null), { n: 50, back: 5, rate: 0.1 })).toEqual({ kind: 'wait' });
    expect(compareToUsual(undefined, { n: 50, back: 5, rate: 0.1 })).toEqual({ kind: 'wait' });
  });

  it('calls it better only when the gap is real', () => {
    expect(compareToUsual(group(40, 0.25), { n: 50, back: 5, rate: 0.1 }).kind).toBe('better');
    expect(compareToUsual(group(40, 0.13), { n: 50, back: 6, rate: 0.128 }).kind).toBe('same');
    expect(compareToUsual(group(40, 0.05), { n: 50, back: 6, rate: 0.12 }).kind).toBe('lower');
  });
});

describe('todayProgress', () => {
  it('counts answered and tried calls out of the day', () => {
    expect(todayProgress({ tasks: 60, answered: 15, attempts: 15, left: 30 })).toBe(0.5);
    expect(todayProgress({ tasks: 0, answered: 0, attempts: 0, left: 0 })).toBe(0);
  });
});
