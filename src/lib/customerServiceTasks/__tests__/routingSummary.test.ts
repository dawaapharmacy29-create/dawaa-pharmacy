import { describe, expect, it, vi } from 'vitest';

vi.mock('@/supabaseClient', () => ({ supabase: {} }));

import { routingSummary, type RoutingFollowup } from '../routing';

const f = (over: Partial<RoutingFollowup>): RoutingFollowup =>
  ({
    fingerprint: Math.random().toString(36),
    kind: 'health',
    doctor: 'د دنيا',
    task_id: null,
    completed_at: null,
    lead_action: null,
    ...over,
  }) as RoutingFollowup;

describe('routingSummary', () => {
  it('splits the stranded follow-ups into the ones that matter and the soft ones, and counts who sent them', () => {
    const s = routingSummary([
      f({ kind: 'health' }),
      f({ kind: 'general', doctor: 'د مغازي' }),
      f({ kind: null }),
      f({ kind: 'treatment', doctor: 'د مغازي' }),
      f({ kind: 'shortage', doctor: 'د مغازي' }),
      f({ kind: 'treatment', task_id: 't1' }),
      f({ kind: 'complaint', lead_action: 'skip' }),
      f({ kind: 'refill', completed_at: '2026-12-08T10:00:00Z' }),
    ]);
    expect(s.needsCustomer).toBe(2);
    expect(s.soft).toBe(3);
    expect(s.noCode).toEqual([
      { doctor: 'د مغازي', n: 3 },
      { doctor: 'د دنيا', n: 2 },
    ]);
  });
});
