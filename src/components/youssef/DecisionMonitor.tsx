import { useEffect, useState } from 'react';
import { tracked, type DecisionBoard } from '@/lib/youssefDecisions';
import type { ReviewAccess } from '@/lib/youssefFullReviewLoad';
import { listItems, type WorkItem } from '@/lib/youssefWorkspaceStore';
import { Results } from './DecisionPanel';

// No worker, tokens or external service. Re-measure open, due indicators on entry
// and periodically while visible. Never send, close a decision, or write money.
const refreshAfter = 15 * 60 * 1000;
export default function DecisionMonitor({
  rows,
  access,
}: {
  rows: WorkItem[];
  access: ReviewAccess;
}) {
  const [state, setState] = useState<{ board?: DecisionBoard; failed?: boolean; at?: string }>({});
  const { sales, customers, purchases, stock } = access;
  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    let last = 0;
    const { signal } = controller;
    async function read() {
      if (
        document.hidden ||
        running ||
        signal.aborted ||
        (last && Date.now() - last < refreshAfter)
      )
        return;
      running = true;
      try {
        const items = last ? await listItems(false) : rows;
        if (signal.aborted) return;
        const active = tracked(items, null);
        if (!active.length) {
          setState({});
          return;
        }
        const { loadFullReview } = await import('@/lib/youssefFullReviewLoad');
        if (signal.aborted) return;
        const review = await loadFullReview(
          null,
          { sales, customers, purchases, stock },
          signal,
          20000,
          items
        );
        if (!signal.aborted)
          setState({
            board: review.decisions,
            at: new Date().toLocaleTimeString('ar-EG', {
              timeZone: 'Africa/Cairo',
              hour: 'numeric',
              minute: '2-digit',
            }),
          });
      } catch {
        if (!signal.aborted) setState({ failed: true });
      } finally {
        last = Date.now();
        running = false;
      }
    }
    setState({});
    void read();
    const timer = window.setInterval(read, 60000);
    document.addEventListener('visibilitychange', read);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [rows, sales, customers, purchases, stock]);
  if (state.failed)
    return (
      <p className="px-4 text-xs" role="alert">
        تعذّر تحديث النتائج. جرّب «نتايج قراراتي».
      </p>
    );
  const results = state.board?.results;
  if (!results?.length) return null;
  const review = results.filter((r) => r.state === 'worse' || r.state === 'missing').length;
  const due = results.filter((r) => r.state !== 'waiting').length;
  return (
    <details className="mx-4 mb-3 rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer font-bold">
        نتائج قراراتك ·{' '}
        {review ? review + ' محتاجة مراجعة' : due ? due + ' اتقاسوا' : 'مستنيين موعد القياس'}
      </summary>
      <p className="my-2 text-xs">
        آخر مراجعة {state.at} بتوقيت القاهرة · التحديث كل ربع ساعة والصفحة مفتوحة
      </p>
      <Results board={state.board} />
    </details>
  );
}
