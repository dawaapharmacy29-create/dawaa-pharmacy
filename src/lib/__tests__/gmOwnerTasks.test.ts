import { describe, expect, it } from 'vitest';
import { arrangeReview, type GmDailyReview, type GmReviewItem, type GmReviewKey } from '../gmDailyReview';
import { gmReviewCard } from '../gmReviewCard';
import { isOwnerSample } from '../evaluationLab/reviewSamples';

const item = (key: GmReviewKey, done = false, state: GmReviewItem['state'] = null): GmReviewItem => ({
  key, kind: 'auto', ok: done, done, detail: [], state, note: null, marked_by: null, marked_at: null,
});
const review = (items: GmReviewItem[]): GmDailyReview => ({
  day: '2026-12-11', yesterday: '2026-12-10', items, done: 0, total: 0, history: [],
});

describe('the owner daily list', () => {
  it('keeps only his checklist, important first, and counts every item', () => {
    const out = arrangeReview(
      review([item('sales_upload', true), item('cleaning'), item('shifts', true), item('stories'),
        item('customers'), item('attendance'), item('held_invoices'), item('owner_samples'),
        item('customer_service_tasks')])
    );
    expect(out.items.map((i) => i.key)).toEqual([
      'attendance', 'held_invoices', 'owner_samples', 'sales_upload', 'shifts', 'stories',
    ]);
    expect(out.items.some((i) => i.info)).toBe(false);
    expect([out.done, out.total]).toEqual([2, 6]);
  });

  it('closes any item he ticked, including the ones the app builds', () => {
    const out = arrangeReview({
      ...review([item('held_invoices'), item('decisions')]),
      marks: [{ key: 'held_invoices', state: 'done', note: null, marked_by: 'المالك', marked_at: '2026-12-12T09:00:00Z' }],
    });
    expect(out.items.find((i) => i.key === 'held_invoices')).toMatchObject({ done: true, state: 'done', marked_by: 'المالك' });
    expect(out.items.find((i) => i.key === 'decisions')?.done).toBe(false);
    expect([out.done, out.total]).toEqual([1, 2]);
  });

  it('folds the stock file into the morning files, which close only when both are in', () => {
    const out = arrangeReview(review([item('sales_upload', true), item('warehouse_stock_upload')]));
    expect(out.items.map((i) => i.key)).toEqual(['sales_upload']);
    expect(out.items[0].done).toBe(false);
    expect(out.items[0].extra).toContain('⚠️');
    expect(arrangeReview(review([item('sales_upload', true, 'done'), item('warehouse_stock_upload')])).items[0].done).toBe(true);
    expect(arrangeReview(review([item('sales_upload', true), item('warehouse_stock_upload', true)])).items[0].done).toBe(true);
  });

  it('keeps a fixed quarter of the samples for him, and all of the lead’s own', () => {
    const uuids = [...'0123456789abcdef'].map((c) => `00000000-0000-4000-8000-00000000000${c}`);
    expect(uuids.filter((id) => isOwnerSample({ id, staffId: 'x' }))).toHaveLength(4);
    expect(isOwnerSample({ id: uuids[15], staffId: '43c5a028-9fcc-419b-8453-2ae0b43a9707' })).toBe(true);
  });

  it('says what waits in one sentence', () => {
    expect(gmReviewCard({ key: 'held_invoices', done: false, detail: { pending: 2, follow: 3 } }).headline).toContain('مستنية قرارك');
    expect(gmReviewCard({ key: 'held_invoices', done: true, detail: { pending: 0, follow: 0 } }).chips).toEqual([]);
    expect(gmReviewCard({ key: 'decisions', done: true, detail: { leaves: 0, points: 0 } }).headline).toBe('مفيش طلبات مستنياك');
  });
});
