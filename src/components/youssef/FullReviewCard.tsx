import type { Proposal } from '@/lib/youssefDecisions';
import type { ReviewMode } from '@/lib/youssefReviewLanguage';
import DecisionPanel, { Results } from './DecisionPanel';
import { Link } from 'react-router-dom';
import {
  reviewIntro,
  sectionMark,
  sectionNames,
  TOP,
  type Finding,
  type FullReview,
} from '@/lib/youssefFullReview';
import { button } from './ReplyTools';

export default function FullReviewCard({
  review,
  choose,
  mode = 'review',
  disabled,
  ask,
  task,
}: {
  review: FullReview;
  choose: (p: Proposal) => void;
  mode?: ReviewMode;
  disabled: boolean;
  ask: (text: string) => void;
  task: (f: Finding) => void;
}) {
  const row = (f: Finding, i: number) => (
    <li
      key={f.section + f.title}
      className="rounded-xl border border-[var(--dawaa-theme-border)] p-3"
    >
      <p className="font-bold">
        {(i + 1).toLocaleString('ar-EG')}. {f.title}
      </p>
      <p className="dawaa-caption whitespace-pre-line break-words text-xs leading-6">{f.detail}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {f.ask && (
          <button
            type="button"
            className={button + ' min-h-10'}
            disabled={disabled}
            onClick={() => ask(f.ask)}
          >
            التفاصيل
          </button>
        )}
        {f.href && (
          <Link className={button + ' inline-flex min-h-10 items-center'} to={f.href}>
            {f.ask ? 'افتح الصفحة' : 'التفاصيل'}
          </Link>
        )}
        {f.todo && (
          <button
            type="button"
            className={button + ' min-h-10'}
            disabled={disabled}
            onClick={() => task(f)}
          >
            اعملها مهمة
          </button>
        )}
      </div>
    </li>
  );
  if (mode === 'results')
    return (
      <div className="space-y-2">
        <strong>
          نتيجة قراراتك · {review.branch || 'الفرعين'} · {review.day}
        </strong>
        <Results board={review.decisions} empty />
      </div>
    );
  const rest = review.findings.slice(TOP);
  return (
    <div className="space-y-3">
      <p className="whitespace-pre-line break-words">{reviewIntro(review)}</p>
      <DecisionPanel
        board={review.decisions}
        disabled={disabled}
        choose={choose}
        ideas={mode === 'ideas'}
      />
      {!!review.findings.length && (
        <details
          open={
            !review.decisions.proposals.length ||
            review.findings[0].score > review.decisions.proposals[0].score
          }
        >
          <summary className="cursor-pointer font-bold">الملاحظات حسب الأولوية</summary>
          <ol className="space-y-2">{review.findings.slice(0, TOP).map(row)}</ol>
          {rest.length > 0 && (
            <details>
              <summary className="cursor-pointer font-bold">
                باقي الملاحظات ({rest.length.toLocaleString('ar-EG')})
              </summary>
              <ol className="mt-2 space-y-2">{rest.map((f, i) => row(f, i + TOP))}</ol>
            </details>
          )}
        </details>
      )}
      <details>
        <summary className="cursor-pointer font-bold">حالة الأقسام</summary>
        <ul className="text-xs leading-6">
          {review.sections.map((s) => (
            <li key={s.section}>
              {sectionMark(s)} <strong>{sectionNames[s.section]}</strong>: {s.text}
            </li>
          ))}
        </ul>
        <p className="dawaa-caption mt-1 text-xs">
          ✅ مفيش ملاحظات · ⚠️ محتاج متابعة · ❔ بياناته ناقصة
        </p>
      </details>
    </div>
  );
}
