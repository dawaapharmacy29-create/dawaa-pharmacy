import { describe, expect, it, vi } from 'vitest';

vi.mock('@/supabaseClient', () => ({ supabase: {} }));

import { LOAD_FAILED, leadChecklist, weeklyReminder, type LeadLive } from '../leadChecklist';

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

describe('customer service lead checklist', () => {
  it('reads the team, the camera and the complaints from live data', () => {
    const items = byKey(base);
    expect(items.team_sheets.auto).toBe(true);
    expect(items.leave_cover.auto).toBe(true);
    expect(items.camera_reviews.auto).toBe(false);
    expect(items.camera_reviews.urgent).toBe(true);
    expect(items.complaints.urgent).toBe(true);
    expect(items.sheets_closed.auto).toBe(false);
    expect(items.sheets_closed.metric).toContain('٧٨');
    expect(items.chat_sample.metric).toContain('٧');
    expect(items.day_summary.needsNote).toBe(true);
    // No purchases item: she has nothing to do with purchases.
    expect(Object.keys(items).some((k) => /purchase|transfer/.test(k))).toBe(false);
  });

  it('flags a member who has not started and counts camera as done when nothing waits', () => {
    const items = byKey({
      ...base,
      members: [...base.members, { staff_account_id: 'c', name: 'جديدة', on_leave: false }],
      cameraPending: 0,
      cameraExpiringToday: 0,
    });
    expect(items.team_sheets.auto).toBe(false);
    expect(items.team_sheets.urgent).toBe(true);
    expect(items.camera_reviews.auto).toBe(true);
  });

  it('leaves out a member whose account was closed', () => {
    const items = byKey({
      ...base,
      members: [
        ...base.members,
        { staff_account_id: 'n', name: 'نور', on_leave: false, has_permission: false },
      ],
    });
    expect(items.team_sheets.auto).toBe(true);
    expect(items.team_sheets.metric).toContain('٢ من ٢');
  });

  it('never reads a failed load as zero or ticks on it', () => {
    const items = byKey({
      ...base,
      overview: null,
      cameraLoaded: false,
      cameraPending: 0,
      cameraExpiringToday: 0,
    });
    for (const key of [
      'team_sheets',
      'camera_reviews',
      'complaints',
      'chat_sample',
      'sheets_closed',
    ]) {
      expect(items[key].metric).toBe(LOAD_FAILED);
      expect(items[key].auto).toBe(false);
    }
    expect(items.camera_reviews.urgent).toBe(true);
  });

  it('adds her own calls only when she has tasks of her own today', () => {
    expect(byKey(base).my_calls).toBeUndefined();
    expect(byKey({ ...base, myTasks: { tasks: 0, done: 0 } }).my_calls).toBeUndefined();
    const items = byKey({ ...base, myTasks: { tasks: 10, done: 4 } });
    expect(items.my_calls.metric).toContain('٤ من ١٠');
    expect(items.my_calls.auto).toBe(false);
    expect(byKey({ ...base, myTasks: { tasks: 10, done: 10 } }).my_calls.auto).toBe(true);
  });

  it('shows the last day sheets and the quality sample only when they were asked for', () => {
    expect(byKey(base).yesterday_sheets).toBeUndefined();
    expect(byKey(base).quality_sample).toBeUndefined();
    const items = byKey({
      ...base,
      quality: {
        day: '2026-12-03',
        sheets: [
          { branch: 'فرع شكري', staff_name: 'هاجر', tasks: 102, done: 41 },
          { branch: 'فرع الشامي', staff_name: 'هبه', tasks: 105, done: 0 },
        ],
        samples: 20,
        pending: 15,
      },
    });
    expect(items.yesterday_sheets.metric).toContain('الشامي ٠ من ١٠٥');
    expect(items.yesterday_sheets.metric).toContain('مارفعتش: هبه');
    expect(items.yesterday_sheets.urgent).toBe(true);
    expect(items.yesterday_sheets.auto).toBe(false);
    expect(items.quality_sample.metric).toContain('٥ من ٢٠');
    expect(items.quality_sample.auto).toBe(false);
    const failed = byKey({ ...base, quality: null });
    expect(failed.yesterday_sheets.metric).toBe(LOAD_FAILED);
    expect(failed.quality_sample.auto).toBe(false);
  });

  it('counts the stranded group follow-ups and the stuck requests', () => {
    expect(byKey(base).groups.metric).toBeNull();
    const items = byKey({ ...base, routing: { needsCustomer: 12, stuckRequests: 160 } });
    expect(items.groups.metric).toContain('١٢');
    expect(items.groups.urgent).toBe(true);
    expect(items.customer_requests.metric).toContain('١٦٠');
    expect(byKey({ ...base, routing: { needsCustomer: 0, stuckRequests: 0 } }).groups.auto).toBe(
      true
    );
    expect(byKey({ ...base, routing: null }).groups.metric).toBe(LOAD_FAILED);
  });

  it('puts the owner notes first, red while unseen', () => {
    expect(byKey(base).owner_notes).toBeUndefined();
    const items = leadChecklist({ ...base, ownerNotes: 2 }, '2026-12-05');
    expect(items[0].key).toBe('owner_notes');
    expect(items[0].metric).toContain('٢');
    expect(items[0].urgent).toBe(true);
    expect(byKey({ ...base, ownerNotes: 0 }).owner_notes.auto).toBe(true);
    expect(byKey({ ...base, ownerNotes: null }).owner_notes.metric).toBe(LOAD_FAILED);
  });

  it('reminds of the camera draws on Wednesday and Saturday only', () => {
    expect(weeklyReminder('2026-12-02')).toContain('الأربع');
    expect(weeklyReminder('2026-12-05')).toContain('السبت');
    expect(weeklyReminder('2026-12-04')).toBeNull();
  });
});
