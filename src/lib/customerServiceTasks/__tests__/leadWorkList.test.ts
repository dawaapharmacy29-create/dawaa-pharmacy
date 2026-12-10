import { describe, expect, it } from 'vitest';
import { leadWorkList, type LeadLive } from '../leadChecklist';
import { importantFirst } from '../routing';

const base: LeadLive = {
  members: [],
  overview: null,
  cameraLoaded: true,
  cameraPending: 0,
  cameraNextDeadline: null,
  cameraExpiringToday: 0,
  conversationsToReview: 0,
};

describe('her day as one ordered work list', () => {
  it('orders the work and hides what is done', () => {
    const w = leadWorkList({
      ...base,
      leadCustomers: { waiting: 40, complaints: 2, calledToday: 1 },
      due: 3,
      routing: { needsCustomer: 59, stuckRequests: 0 },
      quality: { day: '2026-12-09', sheets: [], samples: 5, pending: 5 },
      cameraPending: 19,
      cameraExpiringToday: 1,
    });
    expect(w.rows.map((r) => r.key)).toEqual(['complaints', 'due', 'calls', 'groups', 'review', 'camera']);
    expect(w.rows.find((r) => r.key === 'groups')?.metric).toBe('ابدئي بأهم ١٠ من ٥٩');
    expect(w.done).toEqual([]);
  });

  it('says what is finished instead of showing it', () => {
    const w = leadWorkList({
      ...base,
      leadCustomers: { waiting: 40, complaints: 0, calledToday: 5 },
      due: 0,
      routing: { needsCustomer: 0, stuckRequests: 0 },
      quality: { day: '2026-12-09', sheets: [], samples: 5, pending: 0 },
    });
    expect(w.rows).toEqual([]);
    expect(w.done).toEqual(['الشكاوي', 'مكالماتك', 'الجروبات', 'العينة']);
  });

  it('never reads a failed load as nothing to do', () => {
    const w = leadWorkList({ ...base, leadCustomers: null, due: null, routing: null, quality: null });
    expect(w.rows.map((r) => r.key)).toEqual(['complaints', 'due', 'groups', 'review']);
    expect(w.rows.every((r) => r.urgent)).toBe(true);
  });
});

describe('group messages', () => {
  it('puts urgent and complaints first, then the oldest', () => {
    const rows = [
      { urgent: false, kind: 'treatment' as const, sent_at: '2026-12-09T10:00' },
      { urgent: false, kind: 'complaint' as const, sent_at: '2026-12-09T12:00' },
      { urgent: true, kind: 'treatment' as const, sent_at: '2026-12-09T13:00' },
      { urgent: false, kind: 'treatment' as const, sent_at: '2026-12-08T10:00' },
    ];
    expect(importantFirst(rows).map((r) => r.sent_at)).toEqual([
      '2026-12-09T13:00',
      '2026-12-09T12:00',
      '2026-12-08T10:00',
      '2026-12-09T10:00',
    ]);
  });
});
