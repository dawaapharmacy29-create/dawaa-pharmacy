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
  decide,
  disabled,
  ask,
  task,
}: {
  review: FullReview;
  decide?:()=>void;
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
          <button type="button" className={button} disabled={disabled} onClick={() => ask(f.ask)}>
            التفاصيل
          </button>
        )}
        {f.href && (
          <Link className={button} to={f.href}>
            {f.ask ? 'افتح الصفحة' : 'التفاصيل'}
          </Link>
        )}
        {f.todo && (
          <button type="button" className={button} disabled={disabled} onClick={() => task(f)}>
            اعملها مهمة
          </button>
        )}
      </div>
    </li>
  );
  const rest = review.findings.slice(TOP);
  return (
    <div className="space-y-3">
      <p className="whitespace-pre-line break-words">{reviewIntro(review)}</p>
      {review.plans?.map(p=><details key={p.branch} className="space-y-2 rounded-xl border p-3">
        <summary className="cursor-pointer font-bold">{p.headline}</summary>
        <p className="whitespace-pre-line">{p.evidence}</p>
        {p.signals.map(s=><p key={s}>{s}</p>)}
        <strong className="block">اقتراحي · {p.proposal}</strong>
      </details>)}
      {decide&&<button type="button" className={button} disabled={disabled} onClick={decide}>راجع الأسباب واحفظ قرارك للمتابعة</button>}
      <ol className="space-y-2">{review.findings.slice(0, TOP).map(row)}</ol>
      {rest.length > 0 && (
        <details>
          <summary className="cursor-pointer font-bold">
            باقي الملاحظات ({rest.length.toLocaleString('ar-EG')})
          </summary>
          <ol className="mt-2 space-y-2">{rest.map((f, i) => row(f, i + TOP))}</ol>
        </details>
      )}
      <div>
        <p className="font-bold">حالة الأقسام</p>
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
      </div>
    </div>
  );
}
