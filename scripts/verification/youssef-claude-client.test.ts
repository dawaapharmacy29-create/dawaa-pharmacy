import { describe, expect, it, vi } from 'vitest';
vi.mock('@/supabaseClient', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
import {
  continues,
  discussionFollowup,
  savedTurns,
  hideStaff,
  keepLocal,
  needsThinking,
  readLive,
  turnText,
  usableCommand,
} from '../../src/lib/youssefClaude';
import type { StaffDirectoryIdentity } from '../../src/lib/readModels/staffDirectoryReadModel';

const staff = ['هاجر محمود', 'د/ وليد سامي', 'علي حسن', 'نور احمد'].map((name, i) => ({
  id: String(i),
  name,
})) as StaffDirectoryIdentity[];
describe('يوسف وClaude في الشاشة', () => {
  it('الأرقام المباشرة تفضل مجانية، والنقاش يروح لـ Claude', () => {
    for (const s of [
      'مبيعات شكري امبارح',
      'رواكد الشامي',
      'مشتريات الشامي الشهر ده',
      'صباح الخير',
      'مين اتأخر النهارده؟',
    ])
      expect(needsThinking(s)).toBe(false);
    for (const s of [
      'الشامي ماله الأسبوع ده؟',
      'ليه المبيعات قلت',
      'حلل مبيعات شكري امبارح',
      'إيه رأيك في الرواكد',
      'ازاي أزود المبيعات',
    ])
      expect(needsThinking(s)).toBe(true);
  });
  it('المتابعة تكمل مع Claude، والسؤال الجديد لأ', () => {
    for (const s of ['طب والشامي؟', 'بس ليه؟', 'ادخل في التفاصيل', 'والشامي؟'])
      expect(continues(s), s).toBe(true);
    for (const s of ['مبيعات شكري امبارح', 'رواكد الشامي', 'راجعلي الشغل'])
      expect(continues(s), s).toBe(false);
  });
  it('متابعة تقرير من غير تغيير الفرع أو الفترة أو تنفيذ قرار', () => {
    for (const s of ['كمل', 'كمل التحليل لو سمحت', 'طب ناقشني أكتر', 'يا يوسف فكر معايا', 'ادخل في التفاصيل'])
      expect(discussionFollowup(s), s).toBe(true);
    for (const s of ['طب والشامي؟', 'كمل خصم الموظف', 'مبيعات الشهر اللي فات', 'كمل المشتريات', 'كمل التحليل لشهر يناير'])
      expect(discussionFollowup(s), s).toBe(false);
  });
  it('المحادثة المحفوظة تستعيد آخر نقاش متصل فقط', () => {
    const owner = (text: string) => ({ role: 'owner' as const, text });
    const reply = (text: string, ai = true) => ({ role: 'youssef' as const, text, ai });
    const old = [owner('موضوع قديم'), reply('رد قديم')];
    const report = [owner('مبيعات النهارده'), reply('تقرير محلي', false)];
    const recent = [owner('ليه المبيعات قلت'), reply('راجع المقارنة')];
    const safe = (s: string) => s;
    expect(savedTurns([...old, ...report], safe)).toEqual([]);
    expect(savedTurns([...old, ...report, ...recent], safe)).toEqual([
      { role: 'user', text: 'ليه المبيعات قلت' },
      { role: 'assistant', text: 'راجع المقارنة' },
    ]);
    expect(savedTurns([...old, owner('بصمة موظف'), reply('رد')], safe)).toEqual([]);
    expect(savedTurns([...old, ...recent, owner('سؤال غير مكتمل')], safe)).toEqual([]);
    expect(savedTurns([...old, ...old, ...old, ...recent], safe)).toHaveLength(6);
  });
  it('الرد اللي فيه تواريخ يفضل فاكره في السؤال اللي بعده', () => {
    expect(
      turnText(
        'الشامي نزل من 2026-12-26 لحد 2026-12-29.\n\nالمصدر: المبيعات 2026-12-26 ← 2026-12-29'
      )
    ).toBe('الشامي نزل من 2026-12-26 لحد 2026-12-29.');
    expect(turnText('كلم العميل 01012345678')).toBeNull();
  });
  it('الفلوس والحضور والبيانات الشخصية تفضل جوه التطبيق', () => {
    for (const s of [
      'ليه مرتب هاجر قل',
      'اخصم 100 من وليد',
      'مين اتأخر',
      'العميل ٠١٠١٢٣٤٥٦٧٨',
      'جرعة الدواء',
    ])
      expect(keepLocal(s)).toBe(true);
    expect(keepLocal('ليه المبيعات قلت')).toBe(false);
  });
  it('يخفي أسماء الموظفين من غير ما يبوظ الكلام', () => {
    expect(hideStaff('تنصحني أكلف هاجر ولا وليد؟', staff)).toBe('تنصحني أكلف موظف ولا موظف');
    expect(hideStaff('قول لهاجر تتابع', staff)).toBe('قول موظف تتابع');
    expect(hideStaff('ركز على شكري', staff)).toBe('ركز على شكري');
    expect(hideStaff('ليه هاجر محمود مابتبعتش', staff)).toBeNull();
  });
  it('الكلام بيظهر وهو بيتكتب، والمعتمد هو الرد النهائي', async () => {
    const bytes = new TextEncoder().encode(
      [
        { type: 'text', text: 'هشوف ' },
        { type: 'step', text: 'بقرا' },
        { type: 'text', text: 'الفريق ' },
        { type: 'text', text: 'خلّص ' },
        { type: 'done', text: 'الفريق خلّص 70%' },
      ]
        .map((e) => 'data: ' + JSON.stringify(e) + '\n\n')
        .join('')
    );
    // حتت صغيرة بتقطع الحرف العربي نفسه.
    const stream = (all: Uint8Array) =>
      new ReadableStream<Uint8Array>({
        start(c) {
          for (let i = 0; i < all.length; i += 5) c.enqueue(all.slice(i, i + 5));
          c.close();
        },
      });
    const seen: unknown[] = [];
    expect((await readLive(stream(bytes), (s) => seen.push(s))).text).toBe('الفريق خلّص 70%');
    expect(seen).toEqual([
      { partial: 'هشوف ' },
      { partial: '', step: 'بقرا' },
      { partial: 'الفريق ' },
      { partial: 'الفريق خلّص ' },
    ]);
    await expect(readLive(stream(bytes.slice(0, 60)), () => {})).rejects.toThrow();
  });
  it('الزرار يظهر لأمر مفهوم بس', () => {
    for (const s of [
      'راجعلي الشغل',
      'رواكد الشامي',
      'اكسبير شكري',
      'مشتريات شكري امبارح',
      'اعمل عرض على أهم أصناف الكوزمو',
      'اعمل عرض على أصناف صلاحية شهر 3',
    ])
      expect(usableCommand(s), s).toBe(s);
    for (const s of ['اخصم ١٠٠ جنيه من هاجر', 'كافئ هاجر 200 جنيه', 'كلام مش مفهوم خالص', '', null])
      expect(usableCommand(s)).toBeUndefined();
  });
});
