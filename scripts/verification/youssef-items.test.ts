import { describe, expect, it } from 'vitest';
import { when, clean } from '../../src/lib/youssefConversation';
import { planAssistant } from '../../src/lib/youssefIntent';
import { parsePayrollAmount, parseRewardAmount } from '../../src/lib/youssefAmounts';
import { rewardedStaff, withStaffName } from '../../src/lib/youssefIdentity';
import { asksForItems, dueDate, dueText, dueTime, parseItem } from '../../src/lib/youssefItems';
import { fromSaved, toSaved, threadTitle } from '../../src/lib/youssefWorkspaceStore';
import { vi } from 'vitest';
vi.mock('@/supabaseClient', () => ({ supabase: {} }));

const today = '2026-12-29'; // تلات
const kind = (s: string) => planAssistant(s)[0].kind;
describe('spoken weekdays', () => {
  it.each([
    ['مبيعات الجمعة اللي فاتت', '2026-12-25', '2026-12-25'],
    ['مبيعات يوم الاتنين', '2026-12-28', '2026-12-28'],
    ['مبيعات يوم التلات', '2026-12-29', '2026-12-29'],
    ['مبيعات التلات اللي فات', '2026-12-22', '2026-12-22'],
    ['مبيعات من يوم السبت لحد امبارح', '2026-12-26', '2026-12-28'],
  ])('%s', (text, startDate, endDate) => {
    expect(when(clean(text), today).period).toEqual({ startDate, endDate });
  });
  it('asks instead of guessing two days, and leaves the word for both alone', () => {
    expect(when(clean('مبيعات الجمعة والسبت'), today).error).toBeTruthy();
    expect(when(clean('مبيعات الاتنين'), today)).toEqual({});
  });
});
describe('tasks, decisions and reminders', () => {
  it('reads the whole sentence and never turns it into a deduction', () => {
    const steps = planAssistant('سجل قرار خصم 50 جنيه من هبه، ومبيعات الشامي تتراجع');
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ kind: 'item', item: { kind: 'decision' } });
    expect(kind('اخصم 100 جنيه من هاجر بسبب التأخير')).toBe('payroll');
  });
  it('fills owner and date for review', () => {
    expect(parseItem('كلف د علياء تراجع الشيت يوم الخميس', today)).toMatchObject({
      kind: 'task',
      owner_name: 'د علياء',
      due_on: '2026-12-31',
    });
    expect(parseItem('فكرني بكرة أكلم المورد', today)).toMatchObject({
      kind: 'reminder',
      title: 'أكلم المورد',
      due_on: '2026-12-30',
    });
    expect(parseItem('القرار ده صح؟', today)).toBeNull();
    expect(parseItem('مهام الفريق', today)).toBeNull();
  });
  it('takes a spoken request with its hour, and leaves design edits alone', () => {
    expect(
      withStaffName(parseItem('خلي نورا تراجع نواقص الشامي قبل ٥', today)!, ['نورا تجربة', 'نورا'])
    ).toMatchObject({
      kind: 'task',
      owner_name: 'نورا',
      title: 'تراجع نواقص الشامي قبل ٥',
      branch: 'فرع الشامي',
      due_on: today,
      due_time: '17:00',
    });
    expect(parseItem('خلّي نورا تراجع الشيت بكرة الساعة 10', today)).toMatchObject({
      due_on: '2026-12-30',
      due_time: '10:00',
    });
    for (const text of [
      'خلي اللون يبقى أزرق',
      'خلي السعر يظهر أكبر',
      'خلي سعره يبان أكتر',
      'خلي العرض 25%',
    ])
      expect(parseItem(text, today)).toBeNull();
  });
  it.each([
    ['قبل ٥', '17:00'],
    ['قبل 5 ونص', '17:30'],
    ['قبل 5 الا ربع', '16:45'],
    ['الساعة 11 بكرة', '11:00'],
    ['الساعة 11 بالليل', '23:00'],
    ['قبل 8 الصبح', '08:00'],
    ['قبل 12', '12:00'],
    ['الساعة 17:15', '17:15'],
    ['قبل 5/1', null],
    ['قبل 5 أيام', null],
    ['راجع 5 أصناف', null],
    ['يراجع كود 5', null],
  ])('hour: %s', (text, time) => expect(dueTime(text)).toBe(time));
  it('shows the hour with the day', () =>
    expect(dueText({ due_on: today, due_time: '17:00:00' })).toBe('2026-12-29 قبل 5 م'));
  it('resolves only real future dates', () => {
    expect(dueDate('يوم 5/1', today)).toBe('2027-01-05');
    expect(dueDate('يوم 31/2', today)).toBeNull();
    expect(dueDate('كمان 3 أيام', today)).toBe('2027-01-01');
    expect(dueDate('راجع الشيت', today)).toBeNull();
    expect(asksForItems('هاتلي مهامي')).toBe(true);
  });
  it.each(['كام كاش باك اتصرف', 'أقل صنف بيتباع', 'مبيعات امبارح وكمان كافئ هاجر 200 جنيه'])(
    'says it is unavailable instead of answering something else: %s',
    (text) => expect(kind(text)).toBe('clarify')
  );
});
describe('saved conversation', () => {
  it('never revives old stock or prices in the design studio', () => {
    const saved = [
      toSaved({ id: 1, role: 'owner', text: 'اعمل بوست صنف 28440' }, 'a'),
      toSaved(
        {
          id: 2,
          role: 'youssef',
          text: 'جاهز',
          products: [{ price: 50 }],
          table: { headers: ['x'], rows: [[1]] },
        },
        'b'
      ),
    ];
    expect(JSON.stringify(saved)).not.toContain('price');
    const [, answer] = fromSaved(saved, 10);
    expect(answer).toMatchObject({
      id: 11,
      suggestion: 'اعمل بوست صنف 28440',
      table: { rows: [[1]] },
    });
    expect(answer.products).toBeUndefined();
  });
  it('ignores unsafe stored links', () => {
    const [line] = fromSaved(
      [{ id: 'a', role: 'youssef', body: 'x', extra: { href: '//evil.test' } }],
      1
    );
    expect(line.href).toBeUndefined();
    expect(threadTitle([{ id: 1, role: 'owner', text: 'س'.repeat(200) }]).length).toBe(70);
  });
});

describe('rewards', () => {
  const staff = ['هاجر', 'هبه محمد', 'د دنيا', 'محمد عمر', 'محمد شماتة', 'لبنى سعيد'].map(
    (name, i) => ({
      id: 's' + i,
      staffId: 's' + i,
      name,
      active: true,
      source: 'staff',
    })
  ) as never[];
  it.each([
    ['كافئ هاجر 200 جنيه عشان المتابعات', 200, 'هاجر'],
    ['اصرف مكافأة 200 جنيه لهاجر', 200, 'هاجر'],
    ['مكافأة ٣٠٠ جنيه لد دنيا عشان المبيعات', 300, 'د دنيا'],
    ['ادي محمد عمر مكافأة ب150 جنيه', 150, 'محمد عمر'],
    ['كافئ لبنى سعيد بمبلغ 100', 100, 'لبنى سعيد'],
  ])('%s', (text, amount, name) => {
    expect(planAssistant(text)[0]).toMatchObject({ kind: 'payroll', reward: true });
    expect(parseRewardAmount(text)).toBe(amount);
    expect(rewardedStaff(text, staff).map((p) => p.name)).toEqual([name]);
  });
  it('never guesses an amount or a person', () => {
    expect(parseRewardAmount('كافئ هاجر بيوم')).toBeNull();
    expect(parseRewardAmount('كافئ هاجر 200')).toBeNull(); // زي الخصم: لازم كلمة جنيه
    expect(parseRewardAmount('كافئ هاجر 10%')).toBeNull();
    expect(parseRewardAmount('كافئ هاجر 200 جنيه عن شهر 12')).toBeNull();
    expect(parseRewardAmount('كافئ هاجر عشان باعت ب 5000 جنيه')).toBeNull();
    expect(rewardedStaff('كافئ محمد 200 جنيه', staff)).toEqual([]);
  });
  it('keeps deductions as they were', () => {
    expect(planAssistant('اخصم 100 جنيه من هاجر بسبب التأخير')[0]).toEqual({
      input: 'اخصم 100 جنيه من هاجر بسبب التأخير',
      kind: 'payroll',
    });
    expect(parsePayrollAmount('اخصم 100 جنيه من هاجر بسبب التأخير')).toBe(100);
    expect(parsePayrollAmount('اخصم 100 من هاجر بسبب التأخير')).toBeNull();
  });
});
describe('who gets the task', () => {
  const names = ['هاجر', 'هبه محمد', 'د دنيا', 'محمد عمر', 'محمد شماتة', 'محمد عبد الرحمن'];
  const read = (s: string) => withStaffName(parseItem(s, today), names);
  it.each([
    ['كلف محمد عبد الرحمن يراجع فواتير الشراء', 'محمد عبد الرحمن', 'يراجع فواتير الشراء'],
    ['كلف د دنيا تراجع الرواكد', 'د دنيا', 'تراجع الرواكد'],
    ['ابعت مهمة لهاجر: راجعي الشيت بكرة', 'هاجر', 'راجعي الشيت'],
    ['كلف هبه ترفع الملف', 'هبه محمد', 'ترفع الملف'],
    ['كلف محمد يراجع الجرد', 'محمد', 'يراجع الجرد'],
  ])('%s', (text, owner_name, title) =>
    expect(read(text)).toMatchObject({ kind: 'task', owner_name, title })
  );
});

describe('staff tasks on Telegram open the tasks tab', () => {
  it.each([
    'مهام الموظفين على تليجرام',
    'افتح مهام الفريق على تلجرام',
    'المهام على التليجرام',
    'اربط نورا بتليجرام',
    'اربط د سامي على تليجرام',
    'شغّل الإرسال للموظفين',
  ])('%s', (text) => expect(asksForItems(text)).toBe(true));
  it.each(['مهام الفريق', 'خلي نورا تراجع رسايل تليجرام', 'ابعت العرض على تليجرام', 'مبيعات الشهر ده'])(
    'leaves %s alone',
    (text) => expect(asksForItems(text)).toBe(false)
  );
});
