import { describe, expect, it, vi } from 'vitest';

vi.mock('@/supabaseClient', () => ({ supabase: {} }));

import {
  branchDays,
  deadDays,
  incubationRows,
  pct,
  personFlags,
  type DashboardPerson,
} from '../dashboard';

const person = (over: Partial<DashboardPerson> = {}): DashboardPerson => ({
  staff_account_id: 'x',
  name: 'هاجر',
  is_lead: false,
  active: true,
  tasks: 100,
  done: 90,
  reached: 40,
  complaints: 0,
  bought_after: 10,
  doctor_tasks: 0,
  doctor_done: 0,
  inc_tasks: 0,
  inc_done: 0,
  inc_reached: 0,
  days_worked: 8,
  quality: null,
  quality_n: 0,
  routed: 0,
  routed_done: 0,
  ...over,
});

describe('pct', () => {
  it('rounds and returns null on nothing', () => {
    expect(pct(1, 3)).toBe(33);
    expect(pct(0, 0)).toBeNull();
  });
});

describe('branchDays', () => {
  it('fills the days with no tasks and marks Fridays', () => {
    const cells = branchDays(
      [
        { day: '2026-12-01', branch: 'فرع الشامي', tasks: 40, done: 0 },
        { day: '2026-12-03', branch: 'فرع الشامي', tasks: 40, done: 30 },
        { day: '2026-12-02', branch: 'فرع شكري', tasks: 10, done: 10 },
      ],
      'فرع الشامي',
      '2026-12-01',
      '2026-12-04'
    );
    expect(cells.map((c) => [c.day, c.tasks, c.done])).toEqual([
      ['2026-12-01', 40, 0],
      ['2026-12-02', 0, 0],
      ['2026-12-03', 40, 30],
      ['2026-12-04', 0, 0],
    ]);
    expect(cells.find((c) => c.day === '2026-12-04')?.friday).toBe(true);
    expect(cells[2].rate).toBe(75);
  });

  it('a dead day has tasks and nothing done, today left out', () => {
    const cells = branchDays(
      [
        { day: '2026-12-01', branch: 'فرع الشامي', tasks: 40, done: 0 },
        { day: '2026-12-05', branch: 'فرع الشامي', tasks: 40, done: 0 },
      ],
      'فرع الشامي',
      '2026-12-01',
      '2026-12-05'
    );
    expect(deadDays(cells, '2026-12-05').map((c) => c.day)).toEqual(['2026-12-01']);
  });
});

describe('incubationRows', () => {
  const rows = [
    { branch: 'فرع شكري', group: 'control' as const, members: 25, returned: 5, spend_90: 100 },
    { branch: 'فرع الشامي', group: 'control' as const, members: 25, returned: 10, spend_90: 50 },
    { branch: 'فرع شكري', group: 'team' as const, members: 10, returned: 4, spend_90: 30 },
  ];
  it('sums both branches in a fixed order, empty groups kept', () => {
    const out = incubationRows(rows, null);
    expect(out.map((r) => r.group)).toEqual(['lead', 'team', 'not_reached', 'control']);
    expect(out[3]).toMatchObject({ members: 50, returned: 15, rate: 30, spend: 150 });
    expect(out[0]).toMatchObject({ members: 0, rate: null });
  });
  it('filters one branch', () => {
    expect(incubationRows(rows, 'فرع الشامي')[3]).toMatchObject({
      members: 25,
      returned: 10,
      rate: 40,
    });
  });
});

describe('personFlags', () => {
  it('flags a sheet barely done', () => {
    expect(personFlags(person({ tasks: 526, done: 23 }))[0]).toEqual({
      tone: 'danger',
      text: 'مخلّصة ٤٪ بس من الشيت',
    });
  });
  it('nothing for a good one, the lead or someone who left', () => {
    expect(personFlags(person())).toEqual([]);
    expect(personFlags(person({ is_lead: true, done: 0 }))).toEqual([]);
    expect(personFlags(person({ active: false, done: 0 }))).toEqual([]);
  });
  it('low quality counts only after 3 reviews', () => {
    expect(personFlags(person({ quality: 50, quality_n: 2 }))).toEqual([]);
    expect(personFlags(person({ quality: 50, quality_n: 3 }))[0].tone).toBe('danger');
  });
});
