import {
  baselineText,
  labelFor,
  type DecisionBoard,
  type DecisionResult,
  type Proposal,
} from '@/lib/youssefDecisions';
import { button } from './ReplyTools';

function Comparison({ r }: { r: DecisionResult }) {
  return (
    <details className="rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer">
        <strong>
          {labelFor(r.state)} · {r.branch || 'الفرعين'}
        </strong>
        <span className="block">{r.title}</span>
        <span className="block font-bold">{r.message}</span>
      </summary>
      <p className="mt-2 whitespace-pre-line text-xs leading-6">{r.detail}</p>
    </details>
  );
}
export function Results({ board, empty = false }: { board: DecisionBoard; empty?: boolean }) {
  const [first, ...rest] = board.results;
  return (
    <div className="space-y-2">
      {board.unavailable ? (
        <p role="alert">تعذّر تحميل القرارات المفتوحة. جرّب تاني.</p>
      ) : !first && empty ? (
        <p>مفيش قرارات مفتوحة مربوطة بقياس في النطاق ده.</p>
      ) : null}
      {board.limited && <p>المراجعة لأول ٢٠٠ بند مفتوح.</p>}
      {first && (
        <>
          <Comparison r={first} />
          {!!rest.length && (
            <details className="space-y-2">
              <summary className="cursor-pointer text-xs font-bold">
                باقي النتائج ({rest.length})
              </summary>
              {rest.map((r) => (
                <Comparison key={r.id} r={r} />
              ))}
            </details>
          )}
          <p className="dawaa-caption text-xs">
            بنعرض التغيّر من وقت القرار. ممكن تكون فيه أسباب تانية.
          </p>
        </>
      )}
    </div>
  );
}

export default function DecisionPanel({
  board,
  disabled,
  choose,
  ideas,
}: {
  board: DecisionBoard;
  disabled: boolean;
  choose: (p: Proposal) => void;
  ideas: boolean;
}) {
  const [first, ...rest] = board.proposals;
  function suggestion(p: Proposal) {
    return (
      <div
        key={p.watch.metric + '-' + p.branch}
        className="space-y-2 rounded-xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-soft)] p-3"
      >
        <strong className="text-xs">قرار مقترح · {p.branch || 'الفرعين'}</strong>
        <p className="font-bold">{p.title}</p>
        <p className="whitespace-pre-line text-sm leading-6">{p.details}</p>
        <details className="text-xs">
          <summary className="cursor-pointer">هنقيس إيه؟</summary>
          <p className="my-2">
            {baselineText(p.watch)} · أول قياس {p.due}
          </p>
        </details>
        <button
          type="button"
          disabled={disabled || board.unavailable}
          className={
            button +
            ' min-h-10 bg-[var(--dawaa-theme-primary-strong)] text-[var(--dawaa-theme-on-primary)]'
          }
          onClick={() => choose(p)}
        >
          راجع القرار وتابعه
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {first
        ? suggestion(first)
        : ideas && <p>مفيش اقتراح جديد له رقم بداية مؤكّد. راجع الملاحظات والقرارات المفتوحة.</p>}
      {!!rest.length && (
        <details className="space-y-2">
          <summary className="cursor-pointer font-bold">اقتراحات تانية ({rest.length})</summary>
          {rest.map(suggestion)}
        </details>
      )}
      <Results board={board} />
    </div>
  );
}
