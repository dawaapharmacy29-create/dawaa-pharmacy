import { describe, expect, it, vi } from 'vitest';

vi.mock('@/supabaseClient', () => ({ supabase: {} }));

import {
  cleanDoctorName,
  followupState,
  guessName,
  needsDecision,
  type RoutingFollowup,
} from '../routing';

const row = (patch: Partial<RoutingFollowup>): RoutingFollowup => ({
  fingerprint: 'f',
  branch: 'فرع شكري',
  sent_at: '2026-12-04T18:00:00Z',
  day: '2026-12-04',
  doctor: 'د دنيا',
  kind: 'health',
  brief: null,
  body: 'نطمن عليه',
  urgent: false,
  due_date: null,
  items: null,
  patient: null,
  customer_code: null,
  customer_phone: null,
  customer_name: null,
  task_id: null,
  task_date: null,
  assigned_id: null,
  assigned_name: null,
  completed_at: null,
  reach: null,
  outcome: null,
  result_note: null,
  lead_action: null,
  lead_staff_account_id: null,
  lead_note: null,
  lead_by_name: null,
  lead_at: null,
  invoices: null,
  ...patch,
});

describe('group follow-up routing', () => {
  it('reads where each follow-up stands', () => {
    expect(followupState(row({}))).toBe('needs_customer');
    expect(followupState(row({ task_id: 't' }))).toBe('in_sheet');
    expect(followupState(row({ task_id: 't', completed_at: '2026-12-05T09:00:00Z' }))).toBe('done');
    expect(followupState(row({ lead_action: 'skip', lead_note: 'اتكلم امبارح' }))).toBe('skipped');
  });

  it('asks the lead only about the stranded ones she has not decided', () => {
    const rows = [
      row({ fingerprint: 'a' }),
      row({ fingerprint: 'b', task_id: 't' }),
      row({ fingerprint: 'c', lead_action: 'skip', lead_note: 'مش محتاج' }),
    ];
    expect(needsDecision(rows).map((r) => r.fingerprint)).toEqual(['a']);
  });
});

describe('the customer name in the doctor message', () => {
  it('takes the name after the title, two words at most', () => {
    expect(guessName('استاذ احمد فهيم عميل جديد محتاجين نبعتله')).toBe('احمد فهيم');
    expect(guessName('استاذه رانيا طلب للعلاج بتاعها')).toBe('رانيا');
    expect(guessName('مدام شريهان السيد محمد عندها كحه')).toBe('شريهان السيد');
    expect(guessName('الحاج مصطفى الحوت')).toBe('مصطفى الحوت');
  });

  it('says nothing when there is no title', () => {
    expect(guessName('ولادها عندهم كحه ومكرره دول نطمن عليهم')).toBeNull();
    expect(guessName('بنتها تعبانه')).toBeNull();
  });
});

describe('cleanDoctorName', () => {
  it('drops the number WhatsApp keeps before or after the name', () => {
    expect(cleanDoctorName('579د علا سامي')).toBe('د علا سامي');
    expect(cleanDoctorName('د. اميره البدراوي 1')).toBe('د. اميره البدراوي');
    expect(cleanDoctorName('د/محمد وليد 19744')).toBe('د/محمد وليد');
    expect(cleanDoctorName('د وليد9400')).toBe('د وليد');
  });
  it('keeps a plain name and never empties one', () => {
    expect(cleanDoctorName('د دنيا')).toBe('د دنيا');
    expect(cleanDoctorName('12345')).toBe('12345');
    expect(cleanDoctorName(null)).toBeNull();
  });
});
