import { describe, expect, it } from 'vitest';
import { exactCustomerRows, groupLeadList, listPriority, listReviewCodes } from '../customerPriority';
import type { ListMember } from '../leadWorkspace';

const today = '2026-12-18';
const member = (overrides: Partial<ListMember> = {}): ListMember => ({
  branch: 'فرع الشامي', code: '14801', codes: ['14801'], name: 'Customer', phone: null,
  profile_name: 'Customer', last_day: '2026-12-07', spend_365: 21897, spend_30: 300,
  avg_month_prev: 1000, visits_365: 15, med_gap: 7, expected_next: '2026-12-14',
  stage: 'due', tier: 'vip', tags: [], lead_last: null, team_last: null,
  group_name: 'Original inactive group', group_plan: 'Original plan', sheet_note: null, position: 1,
  ...overrides,
});
const followup = (next_on: string | null, at = '2026-12-10T10:00:00Z') =>
  ({ at, reach: 'whatsapp' as const, outcome: null, note: null, staff: 'Lead', next_on });

describe('current list priority', () => {
  it('uses the live stage, not the imported group', () => {
    expect(listPriority(member(), today)).toBe('due');
    expect(listPriority(member({ stage: 'active' }), today)).toBe('active');
    expect(listPriority(member({ stage: 'lost' }), today)).toBe('lost');
  });
  it('separates missing or uncertain profiles before suggesting contact', () => {
    expect(listPriority(member({ identity_review: true }), today)).toBe('review');
    expect(listPriority(member({ codes: ['14801', '123'] }), today)).toBe('review');
    expect(listPriority(member({ last_day: null }), today)).toBe('review');
  });
  it('honors explicit appointments and recent contact attempts', () => {
    expect(listPriority(member({ lead_last: followup('2026-12-17') }), today)).toBe('due_followup');
    expect(listPriority(member({ lead_last: followup(today) }), today)).toBe('due_followup');
    expect(listPriority(member({ lead_last: followup('2026-12-22') }), today)).toBe('scheduled');
    expect(listPriority(member({ lead_last: followup(null, '2026-12-11T23:00:00Z') }), today)).toBe('recent');
    expect(listPriority(member({ lead_last: followup(null) }), today)).toBe('due');
  });
  it('changes presentation without altering source group / counts or losing members', () => {
    const rows = [member(), member({code:'8773',codes:['8773'],lead_last:followup('2026-12-17')})];
    const groups = groupLeadList(rows,today,false,false);
    expect(groups.map(g => g.members[0].code)).toEqual(['8773','14801']);
    expect(groups.reduce((n,g)=>n+g.total,0)).toBe(2);
    expect(groupLeadList(rows,today,true,false).reduce((n,g)=>n+g.members.length,0)).toBe(1);
    expect(groupLeadList(rows,today,false,true)[0].group).toBe('Original inactive group');
    expect(rows[0].group_name).toBe('Original inactive group');
  });
});

describe('unverified multi-code sheet entries', () => {
  it('preserves distinct codes and never assumes aliases are the same customer', () => {
    expect(listReviewCodes(member({ codes: ['14801', ' 251 ', '251', ''] }))).toEqual(['14801', '251']);
    expect(listReviewCodes(member({ codes: ['14801'] }))).toEqual(['14801']);
  });
  it('drills down only to the chosen exact business code and keeps distinct branch matches', () => {
    const rows = [member(), member({code:'1480'}), member({code:'14801', branch:'فرع شكري'}), member({code:'9914801'})];
    expect(exactCustomerRows(rows, '14801').map(c=>c.branch)).toEqual(['فرع الشامي','فرع شكري']);
    expect(exactCustomerRows(rows, '0099')).toEqual([]);
  });
});

it('does not sort unverified groups by combined purchase amounts', () => {
  const rows = [member({code:'1',codes:['1','2'],position:1,spend_365:10}), member({code:'3',codes:['3','4'],position:2,spend_365:999999})];
  expect(groupLeadList(rows,today,false,false)[0].members.map(m=>m.code)).toEqual(['1','3']);
});
