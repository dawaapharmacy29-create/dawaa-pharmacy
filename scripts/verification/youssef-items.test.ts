import { describe, expect, it } from 'vitest';
import { when, clean } from '../../src/lib/youssefConversation';
import { planAssistant } from '../../src/lib/youssefIntent';
import { asksForItems, dueDate, parseItem } from '../../src/lib/youssefItems';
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
  it('resolves only real future dates', () => {
    expect(dueDate('يوم 5/1', today)).toBe('2027-01-05');
    expect(dueDate('يوم 31/2', today)).toBeNull();
    expect(dueDate('كمان 3 أيام', today)).toBe('2027-01-01');
    expect(dueDate('راجع الشيت', today)).toBeNull();
    expect(asksForItems('هاتلي مهامي')).toBe(true);
  });
  it.each([
    'كام كاش باك اتصرف',
    'أكتر صنف بيتباع',
    'كافئ هاجر 200 جنيه عشان المتابعات',
    'اصرف مكافأة 200 لهاجر',
  ])('says it is unavailable instead of answering something else: %s', (text) =>
    expect(kind(text)).toBe('clarify')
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
