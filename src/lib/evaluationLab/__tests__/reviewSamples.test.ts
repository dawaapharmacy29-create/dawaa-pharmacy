import { describe, expect, it, vi } from 'vitest';

vi.mock('@/supabaseClient', () => ({ supabase: { rpc: vi.fn() } }));

import { cameraMix, cycleStartOf, dueBatches, isOwnerSample, mixHalfGoal, reviewShift, type ReviewSample, invoiceReviewScore, nextCycleStart, reviewErrorMessage, suggestCycleTargets } from '../reviewSamples';

describe('weekly review batches', () => {
  it('draws Sat-Tue invoices from Wednesday and Wed-Fri invoices plus the week of conversations from Saturday', () => {
    // 2026-11-18 is a Wednesday (the previous Wed-Fri invoices aged out; last week's chats are still drawn).
    expect(dueBatches('2026-11-18')).toEqual([
      { kind: 'invoice', start: '2026-11-14', end: '2026-11-17' },
      { kind: 'conversation', start: '2026-11-07', end: '2026-11-13' },
    ]);
    // 2026-11-21 is a Saturday.
    expect(dueBatches('2026-11-21')).toEqual([
      { kind: 'invoice', start: '2026-11-14', end: '2026-11-17' },
      { kind: 'invoice', start: '2026-11-18', end: '2026-11-20' },
      { kind: 'conversation', start: '2026-11-14', end: '2026-11-20' },
      { kind: 'conversation', start: '2026-11-07', end: '2026-11-13' },
    ]);
  });

  it('drops an invoice batch once its cameras have rolled over, and a missed chat week after one more week', () => {
    // Monday 2026-11-23: Sat-Tue ended 6 days ago, too late; Wed-Fri ended 3 days ago.
    expect(dueBatches('2026-11-23').map((b) => `${b.kind}:${b.start}`))
      .toEqual(['invoice:2026-11-18', 'conversation:2026-11-14', 'conversation:2026-11-07']);
    // Wednesday 2026-11-25: the 7-13 chat week ended 12 days ago.
    expect(dueBatches('2026-11-25').map((b) => `${b.kind}:${b.start}`))
      .toEqual(['invoice:2026-11-21', 'conversation:2026-11-14']);
  });

  it('maps days to the 26th cycle', () => {
    expect(cycleStartOf('2026-11-17')).toBe('2026-10-26');
    expect(cycleStartOf('2026-11-26')).toBe('2026-11-26');
    expect(cycleStartOf('2027-01-05')).toBe('2026-12-26');
    expect(nextCycleStart('2026-12-26')).toBe('2027-01-26');
  });
});

describe('camera review mix', () => {
  const sample = (over: Partial<ReviewSample>): ReviewSample => ({
    id: 'aaaaaaaa-0000-0000-0000-00000000000f', kind: 'invoice', batchStart: '2027-01-27', staffId: 'd1', staffName: 'دكتور ١', branch: 'فرع شكري',
    invoiceNumber: '1', invoiceAt: '2027-01-28T19:10:00Z', net: 100, items: 2, stratum: 'small', customerCode: null, customerName: null, customerPhone: null,
    deadline: '2027-02-01', status: 'reviewed', score: 80, criteria: null, notes: null, reviewedAt: null, origin: 'random', reviewer: 'lead', ...over,
  });

  it('asks 52 + 52 in a full cycle and less in the first one', () => {
    expect(mixHalfGoal('2027-01-26')).toBe(52);
    expect(mixHalfGoal('2026-12-26')).toBe(40);
    expect(mixHalfGoal('2026-11-26')).toBe(0);
  });

  it('counts finished reviews by half, keeps a swap in the app half and leaves the owner share out', () => {
    const mix = cameraMix([
      sample({}), sample({ origin: 'replacement' }), sample({ origin: 'manual', staffId: 'd2', staffName: 'دكتور ٢' }),
      sample({ score: null, status: 'pending' }), sample({ reviewer: 'owner' }), sample({ kind: 'conversation' }),
    ], '2027-01-26');
    expect([mix.program, mix.picked]).toEqual([2, 1]);
    expect(mix.shifts).toEqual({ morning: 0, evening: 1, night: 0 });
    expect(mix.branches).toEqual({ 'فرع شكري': 1 });
    expect(mix.doctors.map((d) => [d.staffId, d.program, d.picked])).toEqual([['d2', 0, 1], ['d1', 2, 0]]);
  });

  it('uses the stored reviewer, and the id only for older samples', () => {
    expect(isOwnerSample({ id: 'x1', staffId: 'd1', reviewer: 'lead' })).toBe(false);
    expect(isOwnerSample({ id: 'xf', staffId: 'd1', reviewer: 'owner' })).toBe(true);
    expect(isOwnerSample({ id: 'x1', staffId: 'd1' })).toBe(true);
  });

  it('reads the invoice hour as the branch wall clock', () => {
    expect(reviewShift('2027-01-28T07:59:00Z')).toBe('night');
    expect(reviewShift('2027-01-28T15:00:00Z')).toBe('morning');
    expect(reviewShift('2027-01-28T16:00:00Z')).toBe('evening');
  });
});

describe('invoice review score and target suggestion', () => {
  it('scores only the visible criteria and needs three', () => {
    expect(invoiceReviewScore({ greeting: 2, speed: 1 })).toBeNull();
    expect(invoiceReviewScore({ greeting: 2, speed: 1, check: 2, closing: null })).toBe(83.3);
  });

  it('climbs follow-ups by 200 up to 1000 and requests by 15%', () => {
    expect(suggestCycleTargets({ followups: 550, requests: 95 })).toEqual({ followups: 750, requests: 110 });
    expect(suggestCycleTargets({ followups: 900, requests: 225 })).toEqual({ followups: 1000, requests: 260 });
  });
});

describe('review sample errors', () => {
  it('shows the owner a sentence instead of the database code', () => {
    expect(reviewErrorMessage('review_invoice_already_sampled')).toBe('الفاتورة دي متضافة للمراجعة قبل كده');
    expect(reviewErrorMessage('ERROR: review_sample_already_reviewed (22023)')).toBe('العينة دي اتقيّمت خلاص، مينفعش تتشال');
    expect(reviewErrorMessage('network down')).toBe('network down');
  });
});
