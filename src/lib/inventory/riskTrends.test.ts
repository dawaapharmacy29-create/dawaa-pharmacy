import { describe, expect, it } from 'vitest';
import { comparison, reference, riskReadings, total, type RiskRow } from './riskTrends';
const day = '2026-12-29';
const branches = ['A', 'B'];
const row = (branch: string, d = day, patch: Partial<RiskRow> = {}): RiskRow => ({
  branch,
  day: d,
  capital: 1000,
  dead: 100,
  excess: 200,
  release_dead: 95,
  release_excess: 60,
  near: 40,
  ...patch,
});
const both = (d = day, patch: Partial<RiskRow> = {}) => branches.map((b) => row(b, d, patch));
describe('stock risk comparisons', () => {
  it('normalizes branch order and rejects duplicate, missing or foreign branches', () => {
    const d = riskReadings([...both().reverse(), row('A', '2026-12-28')], branches, day);
    expect(d.length).toBe(1);
    expect(d[0].rows.map((r) => r.branch)).toEqual(branches);
    expect(() => riskReadings([row('A')], branches, day)).toThrow();
    expect(() => riskReadings([...both(), row('B')], branches, day)).toThrow();
    expect(() => riskReadings([...both(), row('C')], branches, day)).toThrow();
    expect(() => riskReadings(both(day, { near: NaN }), branches, day)).toThrow();
  });
  it('reports an actual common day, without presenting gaps as zeros', () => {
    const d = riskReadings(
      [
        ...both(),
        ...both('2026-12-28', { dead: null, excess: null, release_dead: null, release_excess: null }),
        ...both('2026-12-21'),
        ...both('2026-11-29'),
      ],
      branches,
      day,
    );
    expect(reference(d)?.day).toBe('2026-12-21');
    expect(reference(d, 7)?.day).toBe('2026-12-21');
    expect(reference(d, 30)?.day).toBe('2026-11-29');
    expect(reference(d, 14)).toBeUndefined();
    expect(comparison(d[0], d[1], 'excess').delta).toBeNull();
    expect(comparison(d[0], d[1], 'near').delta).toBe(0);
    expect(total({ ...d[0], rows: [row('A'), row('B', day, { near: null })] }, 'near')).toBeNull();
  });
  it('uses the same historical definition on both sides and never sums overlapping risks', () => {
    const [cur, prior, older] = riskReadings(
      [
        ...both(),
        ...both('2026-12-27', { dead: 110, excess: 250, near: 0 }),
        ...both('2026-12-20', { dead: null, excess: null, release_excess: 50, release_dead: 90 }),
      ],
      branches,
      day,
    );
    expect(comparison(cur, prior, 'excess')).toMatchObject({
      legacy: false,
      now: 400,
      before: 500,
      delta: -100,
      percent: 20,
    });
    expect(comparison(cur, prior, 'near')).toMatchObject({ delta: 80, percent: null });
    expect(comparison(cur, older, 'excess')).toMatchObject({
      legacy: true,
      now: 120,
      before: 100,
      delta: 20,
      percent: 20,
    });
    expect(comparison(cur, older, 'dead')).toMatchObject({ legacy: true, now: 190, before: 180, delta: 10 });
    expect(comparison(cur, undefined, 'dead').delta).toBeNull();
  });
});
