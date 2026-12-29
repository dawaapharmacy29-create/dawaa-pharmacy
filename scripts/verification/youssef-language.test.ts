import { expect, it, describe, vi } from 'vitest';
import { planAssistant } from '../../src/lib/youssefIntent';
import { reviewRequest } from '../../src/lib/youssefReviewLanguage';
import { fromSaved, toSaved } from '../../src/lib/youssefWorkspaceStore';
vi.mock('@/supabaseClient', () => ({ supabase: {} }));
const ctx = { branch: 'فرع شكري', mode: 'review' } as const;
describe('Egyptian follow-ups in the current conversation', () => {
  it.each([
    'راجعلي المشاكل في شكري',
    'يا يوسف شوفلي مشاكل فرع شكري',
    'طمني على الشغل ف شكري',
    'شكري الدنيا عاملة إيه؟',
  ])('%s', (q) => {
    expect(planAssistant(q)[0]).toMatchObject({ kind: 'fullReview', ...ctx });
  });
  it.each(['طب أعمل إيه؟', 'إيه العلاقة بينهم؟', 'اربطهم ببعض', 'طيب فهمني أكتر', 'تقترح إيه؟'])(
    '%s',
    (q) => {
      expect(reviewRequest(q, ctx)).toEqual({ ...ctx, mode: 'ideas' });
      expect(reviewRequest(q)).toBeUndefined();
    }
  );
  it.each([
    'هات نتايج قراراتي',
    'طمني على نتيجة القرار ده',
    'القرار ده جاب نتيجة؟',
    'قراراتنا عملت ايه',
    'ايه نتائج القرارات اللي خدناها؟',
  ])('%s', (q) => {
    expect(planAssistant(q)[0]).toMatchObject({
      kind: 'fullReview',
      branch: null,
      mode: 'results',
    });
  });
  it('remembers a scope only within a known review and switches branches', () => {
    expect(reviewRequest('طب والشامي؟', ctx)?.branch).toBe('فرع الشامي');
    expect(reviewRequest('والفرع التاني؟', ctx)?.branch).toBe('فرع الشامي');
    expect(reviewRequest('طب الفرعين', ctx)?.branch).toBe(null);
    expect(reviewRequest('والفرع التاني؟', { ...ctx, branch: null })).toBeUndefined();
    const line = toSaved({ role: 'youssef', id: 1, text: 'مراجعة', reviewContext: ctx }, 'a');
    expect(fromSaved([line], 1)[0].reviewContext).toEqual(ctx);
    expect(fromSaved([{ ...line, role: 'owner' }], 1)[0].reviewContext).toBeUndefined();
  });
  it.each([
    'ابعت القرار للموظف',
    'اخصم منه ٥٠',
    'اعمللي عليه ستوري',
    'طب مبيعات امبارح',
    'نفذ القرار',
    'اربط المشاكل ببعض وادفع للمورد',
    'راجعلي مشاكل مشتريات الشامي امبارح',
  ])('does not swallow %s', (q) => expect(reviewRequest(q, ctx)).toBeUndefined());
});
