import { describe, expect, it, vi } from 'vitest';

vi.mock('@/supabaseClient', () => ({ supabase: {} }));

import { LOAD_FAILED, leadChecklist, type LeadLive } from '../leadChecklist';

const base: LeadLive = {
  members: [
    { staff_account_id: 'a', name: 'هاجر', on_leave: false },
    { staff_account_id: 'b', name: 'هبه', on_leave: false },
  ],
  overview: {
    members: [
      {
        name: 'هاجر',
        staff_account_id: 'a',
        tasks: 10,
        done: 10,
        no_answer: 0,
        complaints: 0,
        bought_after: 0,
      },
      {
        name: 'هبه',
        staff_account_id: 'b',
        tasks: 8,
        done: 4,
        no_answer: 0,
        complaints: 1,
        bought_after: 0,
      },
    ],
    by_source: [],
    complaints: [
      {
        queue_date: '2026-12-05',
        branch: 'فرع شكري',
        customer_code: null,
        customer_name: 'عميل',
        customer_phone: null,
        result_note: null,
        by_name: 'هبه',
      },
    ],
    upcoming: [],
    chat_exports: [{ day: '2026-12-05', branch: 'فرع الشامي', n: 7 }],
  },
  cameraLoaded: true,
  cameraPending: 3,
  cameraNextDeadline: '2026-12-05',
  cameraExpiringToday: 1,
  conversationsToReview: 0,
};

const byKey = (live: LeadLive) =>
  Object.fromEntries(leadChecklist(live, '2026-12-05').map((i) => [i.key, i]));

const quality = {
  day: '2026-12-03',
  sheets: [
    { branch: 'فرع شكري', staff_name: 'هاجر', tasks: 102, done: 41 },
    { branch: 'فرع الشامي', staff_name: 'هبه', tasks: 105, done: 0 },
  ],
  samples: 10,
  pending: 6,
};

describe('customer service lead checklist (3 things a day)', () => {
  it('is three items on a calm day, with no purchases and no end-of-day summary', () => {
    const keys = leadChecklist(
      { ...base, cameraPending: 0, cameraExpiringToday: 0 },
      '2026-12-05'
    ).map((i) => i.key);
    expect(keys).toEqual(['team', 'groups', 'review']);
  });

  it('the team item says who did not start, the last day per branch, and leave (complaints moved to her customers)', () => {
    const items = byKey({
      ...base,
      members: [
        ...base.members,
        { staff_account_id: 'c', name: 'جديدة', on_leave: false },
        { staff_account_id: 'd', name: 'منى', on_leave: true },
      ],
      quality,
    });
    expect(items.team.metric).toContain('لسه مانزّلتش شيت النهارده: جديدة');
    expect(items.team.metric).toContain('شكري ٤٠٪');
    expect(items.team.metric).toContain('ماعملتش حاجة آخر يوم: هبه');
    expect(items.team.metric).toContain('في إجازة: منى');
    expect(items.team.metric).not.toContain('شكوى');
    expect(items.team.urgent).toBe(true);
    expect(items.team.auto).toBe(false);
  });

  it('the team item ticks by itself when everyone started and nobody was idle', () => {
    const items = byKey(base);
    expect(items.team.metric).toContain('الكل نزّل شيت النهارده');
    expect(items.team.auto).toBe(true);
  });

  it('leaves out a member whose account was closed', () => {
    const items = byKey({
      ...base,
      members: [
        ...base.members,
        { staff_account_id: 'n', name: 'نور', on_leave: false, has_permission: false },
      ],
    });
    expect(items.team.auto).toBe(true);
  });

  it('never reads a failed load as zero or ticks on it', () => {
    const items = byKey({ ...base, overview: null, quality: null, routing: null });
    expect(items.team.metric).toBe(LOAD_FAILED);
    expect(items.team.auto).toBe(false);
    expect(items.groups.metric).toBe(LOAD_FAILED);
    expect(items.review.metric).toBe(LOAD_FAILED);
    expect(items.review.auto).toBe(false);
  });

  it('one groups item for the follow-ups and the stuck requests', () => {
    expect(byKey(base).groups.metric).toBeNull();
    const items = byKey({ ...base, routing: { needsCustomer: 12, stuckRequests: 31 } });
    expect(items.groups.metric).toBe(
      ['١٢ متابعة مهمة محتاجة عميل', '٣١ طلب واقف أكتر من ٣ أيام (آخر ٣٠ يوم)'].join('\n')
    );
    expect(items.groups.urgent).toBe(true);
    expect(byKey({ ...base, routing: { needsCustomer: 0, stuckRequests: 0 } }).groups.auto).toBe(
      true
    );
  });

  it('soft follow-ups without a code never keep the groups item red; it names who sends them', () => {
    const items = byKey({
      ...base,
      routing: {
        needsCustomer: 0,
        soft: 40,
        noCode: [
          { doctor: 'د دنيا', n: 25 },
          { doctor: 'د مغازي', n: 10 },
          { doctor: 'د وليد', n: 4 },
          { doctor: 'د سارة', n: 1 },
        ],
        stuckRequests: 5,
      },
    });
    expect(items.groups.urgent).toBe(false);
    expect(items.groups.auto).toBe(true);
    expect(items.groups.metric).toContain('من غير كود: د دنيا ٢٥، د مغازي ١٠، د وليد ٤');
    expect(items.groups.metric).not.toContain('سارة');
  });

  it('her important customers: complaints first, then five calls a day', () => {
    expect(byKey(base).lead_customers).toBeUndefined();
    const k = (lc: { waiting: number; complaints: number; calledToday: number } | null) =>
      byKey({ ...base, leadCustomers: lc }).lead_customers;
    expect(k(null).metric).toBe(LOAD_FAILED);
    expect(k(null).auto).toBe(false);
    const c = k({ waiting: 30, complaints: 2, calledToday: 6 });
    expect(c.metric).toBe('٢ شكوى مفتوحة · اتصلتي بـ ٦ النهارده · ٣٠ مستنيين');
    expect(c.urgent).toBe(true);
    expect(c.auto).toBe(false);
    expect(k({ waiting: 30, complaints: 0, calledToday: 4 }).auto).toBe(false);
    expect(k({ waiting: 30, complaints: 0, calledToday: 5 }).auto).toBe(true);
    expect(k({ waiting: 0, complaints: 0, calledToday: 0 }).auto).toBe(true);
    expect(c.link).toBe('/customer-service-tasks?tab=customers');
  });

  it('the review item counts the quality sample', () => {
    const items = byKey({ ...base, quality });
    expect(items.review.metric).toBe('اتراجع ٤ من ١٠');
    expect(byKey({ ...base, quality: { ...quality, pending: 0 } }).review.auto).toBe(true);
  });

  it('camera, her calls and the owner notes show only when there is something', () => {
    expect(
      byKey({ ...base, cameraPending: 0, cameraExpiringToday: 0 }).camera_reviews
    ).toBeUndefined();
    expect(byKey(base).camera_reviews.urgent).toBe(true);
    expect(byKey(base).my_calls).toBeUndefined();
    expect(byKey({ ...base, myTasks: { tasks: 10, done: 10 } }).my_calls).toBeUndefined();
    expect(byKey({ ...base, myTasks: { tasks: 10, done: 4 } }).my_calls.metric).toContain(
      '٤ من ١٠'
    );
    expect(byKey({ ...base, ownerNotes: 0 }).owner_notes).toBeUndefined();
    const withNotes = leadChecklist({ ...base, ownerNotes: 2 }, '2026-12-05');
    expect(withNotes[0].key).toBe('owner_notes');
    expect(withNotes[0].metric).toContain('٢');
    expect(byKey({ ...base, ownerNotes: null }).owner_notes.metric).toBe(LOAD_FAILED);
  });
});
