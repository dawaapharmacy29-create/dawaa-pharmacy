import { scoreBonus } from '../leadPlan';
import { describe, expect, it, vi } from 'vitest';
vi.mock('@/supabaseClient', () => ({ supabase: {} }));
import { leadView } from '@/components/customerService/lead/draft';
import {
  requestItems,
  requestName,
  requestWriter,
  toChat,
  toLeadRaw,
  vipState,
  type LeadPreviewData,
} from '../leadPreview';

const call = (at: string, reach: string, next_on: string | null = null) => ({
  at,
  reach,
  outcome: null,
  note: null,
  next_on,
});
const T = '2026-12-30',
  F = '2026-12-26';
const data = (): LeadPreviewData => ({
  today: T,
  from: F,
  to: '2027-01-25',
  complaints: [
    {
      id: 'a',
      branch: 'فرع شكري',
      code: null,
      name: null,
      phone: null,
      body: null,
      age: 500,
      reply: null,
      reply_after: null,
    },
  ],
  closed: { all: 0, fixed: 0 },
  opinions: 0,
  requests: [
    {
      id: 'r',
      branch: 'فرع شكري',
      code: null,
      name: null,
      phone: null,
      items: null,
      doctor: '579د تجربة',
      age: 80,
      team: null,
    },
  ],
  request_counts: { asked: 0, answered: 0, sold: 0 },
  old_requests: 3,
  vips: [],
  vip_counts: { contacted: 0, replied: 0, bought: 0, today: 0 },
  groups: [],
  group_counts: { all: 0, ok: 0, late: 4, open: 4 },
  quality: [],
  team: [],
  chats: [],
  chat_counts: { all: 0, today: 0 },
  camera: [],
  camera_counts: { program: 0, picked: 0 },
});

describe('lead preview', () => {
  it('reads a VIP state from the last call', () => {
    const s = (calls: ReturnType<typeof call>[]) => vipState({ calls, bought: null }, T, F);
    expect(s([])).toBe('todo');
    expect(s([call('2026-12-29T10:00:00Z', 'whatsapp')])).toBe('waiting');
    expect(s([call('2026-12-24T10:00:00Z', 'answered')])).toBe('answered');
    expect(s([call('2026-12-10T10:00:00Z', 'answered')])).toBe('todo');
    expect(s([call('2026-12-28T10:00:00Z', 'answered', '2026-12-30')])).toBe('todo');
    expect(s([call('2026-12-30T10:00:00Z', 'no_answer')])).toBe('retry');
    expect(s([call('2026-12-29T10:00:00Z', 'no_answer')])).toBe('todo');
  });
  it('counts open late work and never divides by zero', () => {
    const s = leadView(toLeadRaw(data()));
    // 26/12 → 30/12: أربع أيام شغل من غير الأحد، والنهارده لسه ماتحسبش؛ والشهر ٢٢ يوم شغل
    expect(s.elapsed).toBeCloseTo(3 / 22);
    expect(s.conversations).toMatchObject({ target: 110, floor: 94 });
    expect(s.tasks.find((t) => t.key === 'requests')?.parts[0]).toMatchObject({ done: 0, of: 1 });
    expect(s.tasks.find((t) => t.key === 'team')?.parts[1]).toMatchObject({ done: 0, of: 4 });
    for (const b of s.bonuses) expect(Number.isFinite(b.value)).toBe(true);
  });
  it('names the writer, cleans the items and hides money in the first week', () => {
    expect(requestWriter('You')).toBe('حساب الصيدلية');
    expect(requestItems('p.300 · فلتر · [Forwarded]')).toBe('فلتر');
    expect(requestItems('(P50)')).toBe('مش مكتوب');
    expect(requestItems('01000000000/ عميل تجربة', 'عميل تجربة')).toBe('مش مكتوب');
    expect(requestItems('صنف 500 · @زميل', 'عميل تجربة')).toBe('صنف 500');
    expect(requestName('عملنا ايه ؟')).toBe('عميل من غير اسم');
    expect(requestName('عميل تجربة')).toBe('عميل تجربة');
    expect(leadView(toLeadRaw(data())).early).toBe(true);
    expect(leadView(toLeadRaw({ ...data(), today: '2027-01-12' })).early).toBe(false);
  });
  it('starts counting on the first work day, and asks for nothing on a branch day', () => {
    const first = leadView(toLeadRaw({ ...data(), today: '2027-01-02' }));
    expect(first).toMatchObject({ elapsed: 0, branchDay: false, conversations: { target: 85 } });
    expect(leadView(toLeadRaw({ ...data(), today: '2027-01-03' })).branchDay).toBe(true);
    const old = data();
    old.requests[0].old = true;
    old.complaints[0].old = true;
    const s = leadView(toLeadRaw(old));
    expect(s.tasks.find((x) => x.key === 'requests')?.parts[0]).toMatchObject({ of: 0 });
    expect(s.tasks.find((x) => x.key === 'complaints')?.parts[0]).toMatchObject({ of: 0 });
  });
  it('pays the VIP task and the extra on results, not on the number of calls', () => {
    const d = { ...data(), from: '2027-01-26', to: '2027-02-25', today: '2027-02-25' };
    d.vip_counts = { contacted: 200, replied: 0, bought: 100, won: 0, today: 0 };
    let s = leadView(toLeadRaw(d));
    expect(s.tasks.map((t) => t.amount).reduce((a, b) => a + b, 0)).toBe(3000);
    expect(s.tasks.find((t) => t.key === 'vip')?.parts.map((p) => p.done)).toEqual([0, 0, 0]);
    expect(s.bonuses.map((b) => scoreBonus(b).money)[0]).toBe(0);
    const target = s.tasks.find((t) => t.key === 'vip')!.parts[1].target;
    d.vip_counts.won = Math.ceil(target * 1.5);
    s = leadView(toLeadRaw(d));
    expect(scoreBonus(s.bonuses[0]).money).toBe(400);
    expect(s.bonuses.reduce((a, b) => a + b.steps[b.steps.length - 1].money, 0)).toBe(1000);
  });
  it('measures new customers by who bought again within 30 days', () => {
    const d = data();
    d.fresh_counts = { due: 100, back: 45, small_due: 0, small_back: 0, today: 2 };
    const s = leadView(toLeadRaw(d));
    expect(s.bonuses.find((b) => b.key === 'fresh')?.value).toBe(150);
    expect(scoreBonus(s.bonuses.find((b) => b.key === 'fresh')!).money).toBe(300);
    expect(s.todayDone.fresh).toBe(2);
  });
  it('splits a conversation and times the first reply', () => {
    const c = toChat({
      id: 'x',
      doctor: 'د تجربة',
      branch: 'فرع شكري',
      customer: null,
      text: '[12/26/26, 6:40:15 PM] عميل تجربة: عندكم الصنف؟\n[12/26/26, 6:43:20 PM] You: أهلًا بحضرتك، مع حضرتك د تجربة\nأيوه موجود\n[12/26/26, 6:44:00 PM] عميل تجربة: تمام',
    });
    expect(c.messages.map((m) => m.me)).toEqual([false, true, false]);
    expect(c.auto).toEqual(['أول رد في ٣ دقايق', 'رحّب', 'ذكر اسمه']);
  });
});
