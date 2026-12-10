import { useEffect, useRef } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { isMorningDone, useMorningProgress, type MorningCount } from './useMorningProgress';

// «مراجعة الصبح» (صاحب الصيدلية 2026-12-10): ملفات الصبح والجروبات وفواتير امبارح والتحويلات خطوات في صفحة واحدة
// بالترتيب، بدل ما كل واحدة رابط لوحدها في القايمة. كل خطوة بتقول وصلت لفين.

export type MorningStepKey = 'files' | 'groups' | 'purchases' | 'transfers' | 'returns' | 'conversations';

export function morningSteps(canReviewConversations: boolean): Array<{ key: MorningStepKey; label: string }> {
  return [
    { key: 'files', label: 'ملفات الصبح' },
    { key: 'groups', label: 'الجروبات' },
    { key: 'purchases', label: 'فواتير امبارح' },
    { key: 'transfers', label: 'التحويلات' },
    { key: 'returns', label: 'المرتجعات' },
    ...(canReviewConversations ? [{ key: 'conversations' as const, label: 'المحادثات' }] : []),
  ];
}

function Count({ count }: { count: MorningCount | undefined }) {
  if (count === undefined) return null;
  if (count === null) return <Loader2 size={12} className="animate-spin" />;
  if (isMorningDone(count)) return <CheckCircle2 size={14} />;
  if (count.waiting) return null;
  return <span className="text-[11px] opacity-80">{`${count.done}/${count.total}`}</span>;
}

export default function MorningSteps({
  tab,
  onStep,
  canReviewConversations,
}: {
  tab: string;
  onStep: (key: MorningStepKey) => void;
  canReviewConversations: boolean;
}) {
  const progress = useMorningProgress();
  const { reload } = progress;
  // الأرقام بتتحدث كل ما تنقلي خطوة، عشان اللي خلصتيه يتعلّم.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    void reload();
  }, [tab, reload]);
  const counts: Partial<Record<MorningStepKey, MorningCount>> = {
    files: progress.files,
    purchases: progress.purchases,
    transfers: progress.transfers,
  };
  return (
    <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {morningSteps(canReviewConversations).map((s, i) => (
        <button
          key={s.key}
          type="button"
          className={`${tab === s.key ? 'btn-primary' : 'btn-secondary'} inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs`}
          onClick={() => onStep(s.key)}
        >
          <span>
            {i + 1}. {s.label}
          </span>
          <Count count={s.key in counts ? counts[s.key] : undefined} />
        </button>
      ))}
    </nav>
  );
}
