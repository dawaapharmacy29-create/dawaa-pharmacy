import { describe, expect, it } from 'vitest';
import { teamReport } from '../../supabase/functions/youssef-telegram/team';

const person = (branch: string, name: string, net: number) => ({
  branch,
  name,
  first_in: '08:56',
  problems: 0,
  sheet: { total: 97, done: 93, answered: 38, requests: 19, requests_done: 19 },
  buying: { day_n: 34, day_net: 32713, day_small: 22, day_checked: 34, late_n: 0, month_net: net },
});
const sample = (a = 700_000, b = 600_000) => ({
  day: '2026-12-29',
  people: [person('فرع الشامي', 'موظفة ب', a), person('فرع شكري', 'موظفة أ', b)],
  late_files: null as unknown,
  big: null as unknown,
});

describe('Youssef morning team message', () => {
  it('shows each branch, the shared month total and what is left', () => {
    const t = teamReport(sample(), '2026-12-29');
    expect(t.indexOf('موظفة أ')).toBeLessThan(t.indexOf('موظفة ب'));
    expect(t).toContain('93 من 97');
    expect(t).toContain('إجمالي الشهر للفرعين: 1,300,000 ج');
    expect(t).toContain('الباقي على حد 1,400,000: 100,000 ج');
  });
  it('moves to the second limit, then reports the excess', () => {
    expect(teamReport(sample(800_000, 650_000), '2026-12-29')).toContain(
      'الباقي على حد 1,500,000: 50,000 ج'
    );
    expect(teamReport(sample(900_000, 650_000), '2026-12-29')).toContain(
      'زيادة عن حد 1,500,000 بـ 50,000 ج'
    );
  });
  it('never turns missing data into zero', () => {
    const r = sample();
    Object.assign(r.people[1], { first_in: null, sheet: null, buying: null });
    r.late_files = [{ store: 'مخزن', upto: '2026-12-27' }];
    const t = teamReport(r, '2026-12-29');
    expect(t).toContain('الحضور: مفيش بصمة');
    expect(t).toContain('الشيت: مفيش بيانات');
    expect(t).toContain('إجمالي الشهر للفرعين غير متاح');
    expect(t).toContain('اتأكد إن الملف كامل');
  });
  it('refuses another day or a missing branch', () => {
    expect(() => teamReport(sample(), '2026-12-30')).toThrow('team_payload');
    expect(() => teamReport({ ...sample(), people: [] }, '2026-12-29')).toThrow('team_payload');
  });
});
