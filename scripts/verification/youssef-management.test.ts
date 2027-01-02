import { it, expect, vi } from 'vitest';
import { isPunchCommand, planPunch, validPunch, punchDate } from '../../src/lib/youssefPunch';
import type { StaffDirectoryIdentity } from '../../src/lib/readModels/staffDirectoryReadModel';
import { buildFullReview, addDays, type ReviewInput } from '../../src/lib/youssefFullReview';
import { managementRequest } from '../../src/lib/youssefItems';
import {
  comparison,
  explainChange,
  stockSignal,
  type RecordEntry,
} from '../../src/lib/youssefManagement';
import { mentionedBranch, planConversationReviews, planQuestion } from '../../src/lib/youssefConversation';
import { planAssistant } from '../../src/lib/youssefIntent';

const S = 'فرع شكري',
  H = 'فرع الشامي',
  day = '2027-01-02';
function input(): ReviewInput {
  return {
    day,
    branch: null,
    hour: 10,
    sales: [S, H].flatMap((branch) =>
      Array.from({ length: 14 }, (_, i) => ({
        date: addDays(day, -1 - i),
        branch,
        net: i >= 7 ? 1000 : 600,
        invoices: branch === H && i < 7 ? 60 : 100,
      })),
    ),
    uploads: [S, H].map((branch) => ({ branch, complete: true })),
    targets: [
      {
        branch: S,
        pace: {
          elapsed_days: 7,
          remaining_days: 21,
          achieved_percent: 26,
          projected_percent: 78,
          required_daily: 1200,
        } as never,
      },
    ],
    customers: null,
    purchaseDay: null,
    tasks: [],
    stock: null,
    items: [],
    ledger: {
      week: [{ branch: S, net: 6600 }],
      behind: [],
      balances: [
        { branch: S, name: 'A', balance: 11, overdue: 11, dueSoon: 0 },
        { branch: H, name: 'B', balance: 900, overdue: 900, dueSoon: 0 },
      ],
    },
  };
}
it('reconciles both drivers even if one improved', () => {
  const x = explainChange({ net: 9000, invoices: 120 }, { net: 10000, invoices: 100 });
  expect(x.volume).toBe(2000);
  expect(x.basket).toBe(-3000);
  expect(x.basket + x.volume).toBe(-1000);
});
it('links only the same branch, refuses stale comparisons and separates current stock from historical causes', () => {
  const b = input();
  const [s, h] = buildFullReview(b).plans;
  expect(s.metric).toBe('average');
  expect(h.metric).toBe('invoices');
  expect(s.signals.join(' ')).toContain('التارجت');
  expect(s.signals.join(' ')).toContain('١١ ج متأخر');
  expect(h.signals.join(' ')).not.toMatch(/التارجت|الموردين/);
  const stock = {
    stock_day: day,
    sales_to: { [S]: day, [H]: day },
    rows: [{ branch: S, name: 'تجربة', code: 'X', days: 8 }],
  };
  expect(stockSignal(s, stock as never)).toContain('تاريخ النفاد');
  expect(stockSignal(h, stock as never)).toBe('');
  expect(stockSignal(s, { ...stock, stock_day: '2026-12-20' } as never)).toBe('');
  b.ledger.behind = [{ branch: S, last: null, store: 'x' }];
  expect(buildFullReview(b).plans[0].signals.join(' ')).not.toContain('الموردين');
  b.uploads[0].complete = false;
  expect(buildFullReview(b).plans.map((p) => p.branch)).toEqual([H]);
  b.uploads = null;
  expect(buildFullReview(b).plans).toEqual([]);
});
it('recognizes private result and analysis questions and avoids task instructions', () => {
  const previous = { role: 'youssef', text: 'مراجعة الشغل · فرع شكري · 2027-01-02\\n' };
  expect(managementRequest('طب أعمل إيه؟', previous)).toEqual({ branch: S, history: false });
  expect(managementRequest('نتايج قراراتي الشامي', previous)).toEqual({ branch: H, history: true });
  expect(managementRequest('طب أعمل إيه؟')).toBeNull();
  expect(mentionedBranch('مشاكل فرع شكري')).toBe(S);
  for (const s of ['مشاكل فرع شكري', 'يا يوسف ليه مبيعات شكري نزلت؟', 'حلل المشاكل في شكري'])
    expect(managementRequest(s)).toEqual({ branch: S, history: false });
  for (const s of [
    'إيه نتيجة قراراتي في الشامي؟',
    'نتايج قراراتي الشامي',
    'وريني سجل القرارات فرع الشامي',
  ])
    expect(managementRequest(s)).toEqual({ branch: H, history: true });
  expect(managementRequest('الذاكرة الإدارية')).toEqual({ branch: null, history: true });
  for (const s of ['ابعت لأحمد نتائج قراراتي', 'خصم ٥٠', 'قراراتي', 'مبيعات امبارح'])
    expect(managementRequest(s)).toBeNull();
});
it('compares fixed periods, not a missing or different week', () => {
  const b = { end: '2027-01-01', metric: 'coding', until: '2027-01-09', coding: 70 };
  const row = (result: unknown) => ({ benchmark: b, result, checked_at: day }) as RecordEntry;
  expect(comparison(row(null), day)).toContain('مستني');
  expect(comparison(row(null), '2027-01-10')).toContain('ناقصة');
  expect(comparison(row({ end: day, invoices: 100, coding: 90 }), '2027-01-10')).toContain('ناقصة');
  expect(comparison(row({ end: b.until, invoices: 100, coding: 60 }), '2027-01-10')).toContain(
    'قل ١٠ نقطة مئوية',
  );
});
it('splits large invoices from the rest only when both matched days exist', () => {
  const b = input();
  b.sales[0].top = 100;
  b.sales[7].top = 450;
  expect(buildFullReview(b).plans[0].signals.join(' ')).toContain(
    'نقص ٣٥٠ ج، وباقي الفواتير نقص ٥٠ ج',
  );
  b.sales[7].top = undefined;
  expect(buildFullReview(b).plans[0].signals.join(' ')).not.toContain('أكبر ٥');
  b.uploads[0].allDays = false;
  expect(buildFullReview(b).plans.map((p) => p.branch)).toEqual([H]);
});

it('routes the exact branch/cycle/conversation question to distinct sales and evaluation reads', () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2027-01-02T10:00:00Z'));
    const steps = planAssistant('قولي الشامي اخباره ايه من اول الدوره و عدد المحادثات اللي اتقيمت لكل دكتور');
    const q = { topic: 'conversationReviews', branch: H, period: { startDate: '2026-12-26', endDate: day }, comparison: null };
    expect(steps.map(s => s.kind === 'report' ? s.q : s.kind)).toEqual([{ ...q, topic: 'sales' }, q]);
    expect(planQuestion('تقييم المحادثات الشامي من اول الدورة', [])).toEqual(q);
    expect(planQuestion('مبيعات الدكاترة الشامي', [])).toMatchObject({ topic: 'doctors' });
    expect(planConversationReviews('عدد المحادثات اللي اتقيمت امبارح', [], H, day)).toHaveProperty('message');
    expect(planConversationReviews('اعتمد تقييم المحادثات الشامي', [], H, day)).toHaveProperty('message');
    expect(planConversationReviews('عدد المحادثات اللي اتقيمت الدورة اللي فاتت', [], H, day)).toMatchObject({ period: { startDate: '2026-11-26', endDate: '2026-12-25' } });
  } finally { vi.useRealTimers(); }
});


it('prepares the owner's manual checkout without guessing the shift day or reason', () => {
  const employee: StaffDirectoryIdentity = {id:'test-staff',name:'طارق مثال',branch:H,role:'doctor',username:null,status:null,active:true,source:'staff'};
  const command='د طارق مثال سجله بصمه خروج الساعه 8.10 ص';
  expect(isPunchCommand(command)).toBe(true);
  const planned=planPunch(command,[employee],day);
  expect(planned).toMatchObject({draft:{staffId:'test-staff',type:'check_out',time:'08:10',date:'',placement:'',reasonKind:''}});
  if(!('draft' in planned))throw Error('draft missing');
  expect(validPunch(planned.draft,day)).toBe(false);
  expect(validPunch({...planned.draft,date:'2027-01-01',placement:'next',reasonKind:'forgot',reason:'لم يسجل الانصراف'},day)).toBe(true);
  expect(punchDate('2027-01-01',true)).toBe(day);
  expect(punchDate('2027-02-30')).toBe('');
  expect(validPunch({...planned.draft,date:day,placement:'next',reasonKind:'forgot',reason:'اختبار'},day)).toBe(false);
  expect(planPunch('سجل بصمة خروج طارق مثال الساعة 8',[employee],day)).toHaveProperty('error');
  expect(planPunch('بلاش تسجل بصمة خروج طارق مثال 8:10 ص',[employee],day)).toHaveProperty('error');
  expect(planPunch(command,[employee,{...employee,id:'other'}],day)).toHaveProperty('error');
  expect(planPunch('سجل بصمة خروج طارق مثال 8:10 ص أو 9:10 ص',[employee],day)).toHaveProperty('error');
  expect(isPunchCommand('طارق مثال بصم الساعة كام؟')).toBe(false);
});
