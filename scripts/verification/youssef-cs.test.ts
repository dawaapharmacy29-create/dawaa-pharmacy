import { describe, expect, it, vi } from 'vitest';
const rpc = vi.fn();
vi.mock('@/supabaseClient', () => ({
  supabase: { rpc: (...a: unknown[]) => rpc(...a), functions: { invoke: vi.fn() } },
}));
import {
  csLists,
  csLocal,
  csPeriod,
  noMoney,
  planCs,
  readCsList,
  readCustomer,
  safeForClaude,
  shownNames,
  type CsList,
} from '../../src/lib/youssefCs';
import { savedTurns } from '../../src/lib/youssefClaude';
import { fromSaved, toSaved } from '../../src/lib/youssefWorkspaceStore';
import { customerService } from '../../supabase/functions/youssef-claude/cs';
import type { StaffDirectoryIdentity } from '../../src/lib/readModels/staffDirectoryReadModel';

const staff = ['سلمى محمود', 'د/ وليد سامي'].map((name, i) => ({
  id: String(i),
  name,
})) as StaffDirectoryIdentity[];
const list = (s: string) => {
  const p = planCs(s);
  return p.kind === 'list' ? p.list : p.kind;
};

describe('يوسف خدمة العملاء', () => {
  it('أزرار Claude هي نفس قوايم الصفحة', () => {
    expect(customerService.commands).toEqual(Object.values(csLists));
    for (const [k, v] of Object.entries(csLists)) expect(list(v)).toBe(k);
  });
  it('بيفهم الكلام العادي', () => {
    for (const [s, want] of [
      ['ابدأ منين النهارده', 'my_day'],
      ['مين مشتكي', 'complaints'],
      ['شغل الفريق امبارح', 'team'],
      ['مين خلص الشيت', 'team'],
      ['الطلبات المتأخرة', 'stuck_requests'],
      ['رسايل الجروب', 'groups'],
      ['العينة فاضل فيها كام', 'quality'],
      ['الحضانة عاملة ايه', 'incubation'],
      ['مساء الخير', 'help'],
      ['ليه الشكاوى زادت', 'think'],
      ['اكتبيلي رد على عميل عاوز خصم', 'think'],
    ])
      expect(list(s), s).toBe(want);
  });
  it('الحسابات وشغل الإدارة مقفولين قبل أي قراءة أو سؤال', () => {
    for (const s of [
      'مبيعات شكري امبارح',
      'الأرباح كام',
      'مرتب سلمى كام',
      'مشتريات الشهر',
      'علينا كام للموردين',
      'حافزي كام',
      'خصومات الفريق',
      'مين اتأخر عن الحضور',
      'التارجت وصل كام',
      'المدير سألك عن ايه',
      'هاتي محادثات المدير',
      'مصاريف يوسف',
      'حلل المبيعات',
    ])
      expect(planCs(s).kind, s).toBe('locked');
  });
  it('العميل بيتفتح من التطبيق ومابيتبعتش', () => {
    for (const [s, q] of [
      ['4521', '4521'],
      ['عميل كود ٤٥٢١', '4521'],
      ['01012345678', '01012345678'],
      ['هات ملف مدام سعاد علي', 'سعاد علي'],
      ['مدام سعاد', 'سعاد'],
    ])
      expect(planCs(s), s).toEqual({ kind: 'customer', query: q });
    for (const s of [
      'ليه 01012345678 زعلان',
      'مرتب سلمى',
      'ليه سعاد فهمي زعلانة',
      'ليه سلمى محمود بطيئة',
    ])
      expect(safeForClaude(s, staff, ['سعاد فهمي']), s).toBeNull();
    const safe = safeForClaude('اكتبيلي رسالة لمدام سعاد عشان اتأخرنا، وسلمى تبعتها', staff, [])!;
    expect(safe).not.toMatch(/سلمى/);
    expect(safeForClaude('اكتبيلي رسالة للأستاذ أو مدام سعاد عشان الطلب', staff, [])).not.toMatch(
      /سعاد/
    );
  });
  it('كروت البداية بتوصل لـ Claude فعلًا', () => {
    const ask = 'اكتبيلي رد على عميل متضايق من تأخير طلبه';
    expect(planCs(ask).kind).toBe('think');
    expect(safeForClaude(ask, staff, [])).toBe(ask);
    expect(csLocal('العميل طلبه اتأخر يومين')).toBe(false);
    expect(csLocal('مرتب اللي اتأخر')).toBe(true);
    expect(csLocal('01012345678 اتأخر')).toBe(true);
    expect(planCs('مين اتأخر النهارده').kind).toBe('locked');
    expect(planCs('الطلبات المتأخرة')).toEqual({ kind: 'list', list: 'stuck_requests' });
  });
  it('الدورة من ٢٦', () => {
    expect(csPeriod('شغل الفريق', '2026-12-30')).toMatchObject({
      from: '2026-12-26',
      to: '2026-12-30',
    });
    expect(csPeriod('الدورة اللي فاتت', '2027-01-10')).toMatchObject({
      from: '2026-11-26',
      to: '2026-12-25',
    });
    expect(csPeriod('الفريق امبارح', '2027-01-01')).toMatchObject({
      from: '2026-12-31',
      to: '2026-12-31',
    });
  });
  it('كل قراءة من دوال خدمة العملاء، ومفيش فلوس في الرد', async () => {
    const money = 98765;
    const data: Record<string, unknown> = {
      youssef_cs_day_v1: {
        open_complaints: 1,
        complaints_without_customer: 0,
        due_followups: 1,
        waiting_customers: { overdue: 1 },
        group_messages_last_3_days: { need_customer: 1 },
        requests_last_30_days: [{ branch: 'فرع شكري', stuck_over_3_days: 2 }],
        quality_pending: 1,
      },
      dawaa_cs_lead_customers_v1: {
        customers: [
          {
            branch: 'فرع شكري',
            code: '1',
            name: 'عميل أ',
            state: 'complaint',
            complaint: 'تأخير',
            complaint_at: '2026-12-20',
            spend_365: money,
          },
          {
            branch: 'فرع شكري',
            code: '2',
            name: 'عميل ب',
            state: 'overdue',
            reason: 'كان بيشتري بـ ' + money + ' جنيه',
            spend_365: money,
          },
        ],
        loose: [],
      },
      dawaa_cs_lead_due_v1: [
        { branch: 'فرع الشامي', code: '3', name: 'عميل ج', next_on: '2026-12-29', note: null },
      ],
      dawaa_cs_lead_inbox_v1: {
        followups: [
          {
            fingerprint: 'f',
            branch: 'فرع شكري',
            kind: 'complaint',
            body: 'x',
            sent_at: '1',
            day: '2026-12-29',
            invoices: [{ net: money }],
          },
        ],
        requests: [{ branch: 'فرع شكري', total: 5, stuck: 2 }],
        stuck: [],
      },
      dawaa_cs_quality_v1: {
        day: '2026-12-29',
        from: '2026-12-26',
        samples: [{ status: 'pending', bought: { day: 'd', net: money } }],
        team: [],
        sheets: [],
      },
      dawaa_cs_lead_dashboard_v1: {
        people: [
          {
            name: 'سلمى',
            active: true,
            tasks: 10,
            done: 8,
            reached: 5,
            bought_after: 1,
            complaints: 0,
            quality: 80,
            sales: money,
          },
        ],
        days: [],
      },
      dawaa_cs_incubation_v1: {
        cohorts: [
          {
            cohort_month: '2026-12-01',
            branch: 'فرع شكري',
            arm: 'control',
            members: 25,
            returned: 5,
            spend_90: money,
            total_90: money,
            days_in: 9,
          },
        ],
        members: [],
      },
      dawaa_cs_customer_search_v1: [
        { branch: 'فرع شكري', code: '4521', name: 'عميل د', spend_365: money },
      ],
      dawaa_cs_customer_file_v1: {
        profile: { name: 'عميل د', last_day: '2026-12-01', spend_365: money, spend_30: money },
        state: { reason: 'بيشتري بـ ' + money + ' ج' },
        voice: [],
        contacts: [],
        items: [],
        points: { balance: money },
        purchase_analysis: { total: money },
      },
    };
    rpc.mockImplementation(async (name: string) => {
      expect(Object.keys(data)).toContain(name);
      return { data: data[name], error: null };
    });
    for (const k of Object.keys(csLists) as CsList[]) {
      const r = await readCsList(k, csLists[k]);
      expect(JSON.stringify(r), k).not.toMatch(/98765|98,765|٩٨٬٧٦٥/);
      expect(r.href, k).toMatch(/^\/customer-service-tasks\?tab=/);
      expect(r.text.length).toBeGreaterThan(10);
    }
    const c = await readCustomer('4521');
    expect(JSON.stringify(c)).not.toMatch(/98765|٩٨٬٧٦٥/);
    expect(c.names).toEqual(['عميل د']);
    expect(noMoney('صرف ٣٬٥٠٠ ج.م في 3 زيارات')).toBe('صرف … في 3 زيارات');
  });
  it('شغل النهارده بقراءة واحدة، واللي ماتحمّلش مابيبقاش صفر', async () => {
    const day = {
      open_complaints: 0,
      complaints_without_customer: 3,
      due_followups: 4,
      waiting_customers: { overdue: 12, vip_slipping: 7 },
      group_messages_last_3_days: { need_customer: 0 },
      requests_last_30_days: [{ stuck_over_3_days: 5 }, { stuck_over_3_days: 6 }],
      quality_pending: null,
    };
    rpc.mockReset();
    rpc.mockResolvedValue({ data: day, error: null });
    const r = await readCsList('my_day', '');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(r.text).toMatch(/^ابدئي بـ «الشكاوى المفتوحة»/);
    expect(r.text).toMatch(/مستنيين: \*\*١٩\*\*/);
    expect(r.text).toMatch(/٣ أيام: \*\*١١\*\*/);
    expect(r.text).toMatch(/عينة جودة لسه: \*\*افتحي/);
    rpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(readCsList('my_day', '')).rejects.toThrow();
  });
  it('المقارنة بتتفكر فيها، ومابتفتحش قايمة فترة واحدة', () => {
    for (const s of [
      'الفريق عامل إيه الدورة دي مقارنة باللي فاتت، وأبدأ بإيه؟',
      'قارن شغل الفريق بالدورة اللي فاتت',
    ])
      expect(planCs(s).kind, s).toBe('think');
    expect(planCs('أبدأ بإيه؟')).toEqual({ kind: 'list', list: 'my_day' });
    expect(planCs('شغل الفريق الدورة اللي فاتت')).toEqual({ kind: 'list', list: 'team' });
    // المبيعات تفضل مقفولة حتى لو مقارنة.
    expect(planCs('قارن مبيعات شكري بالشامي').kind).toBe('locked');
  });
  it('أسماء الجدول بتتعرف عشان ماتتبعتش', () => {
    expect(
      shownNames({
        headers: ['العميل', 'الكود'],
        rows: [
          ['سعاد فهمي', '1'],
          ['—', '2'],
          ['من غير كود', '—'],
        ],
      })
    ).toEqual(['سعاد فهمي']);
  });
});

describe('المحادثة المحفوظة بتكمّل', () => {
  const line = (id: number, role: 'owner' | 'youssef', text: string, ai?: boolean) => ({
    id,
    role,
    text,
    ai,
  });
  it('كلام Claude بس هو اللي بيرجع، ومن غير أسماء', () => {
    const chat = [
      line(1, 'owner', 'مبيعات الشهر'),
      line(2, 'youssef', 'تقرير فيه 5000'),
      line(3, 'owner', 'الشامي ماله؟'),
      line(4, 'youssef', 'قل عدد الفواتير\n\nالمصدر: x', true),
      line(5, 'owner', 'ليه مرتب سلمى قل'),
      line(6, 'youssef', 'رد', true),
      line(7, 'owner', 'سؤال عن حد'),
      line(8, 'youssef', 'رد تاني', true),
    ];
    const back = fromSaved(
      chat.map((l) => toSaved(l, String(l.id))),
      1
    );
    expect(savedTurns(back, (q) => (/حد/.test(q) ? null : q))).toEqual([
      { role: 'user', text: 'الشامي ماله؟' },
      { role: 'assistant', text: 'قل عدد الفواتير' },
    ]);
  });
});
