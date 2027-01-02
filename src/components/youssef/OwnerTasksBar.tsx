import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cairoToday } from '@/lib/youssefConversation';
import { clockText } from '@/lib/youssefItems';
import {
  answerOwnerTask,
  listMyOwnerTasks,
  type OwnerTaskState,
  type StaffTask,
} from '@/lib/ownerTasks';

const states: Record<OwnerTaskState, string> = {
  new: 'جديدة',
  doing: 'بدأت فيها',
  done: 'بلّغت إنها خلصت',
  blocked: 'مستنية رد الإدارة',
};
const action =
  'min-h-11 rounded-xl border px-3 text-sm font-bold disabled:opacity-50 dawaa-theme-border';

/** شريط فوق الصفحة للموظف. من غير مهام مفتوحة مابيظهرش خالص. */
export default function OwnerTasksBar({ account }: { account: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState<{ id: string; note: string } | null>(null);
  const { data = [], refetch } = useQuery({
    queryKey: ['owner-tasks', account],
    queryFn: listMyOwnerTasks,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const waiting = data.filter((t) => t.state !== 'done');
  if (!waiting.length && !open) return null;
  const today = cairoToday();

  function show() {
    setOpen(!open);
    if (open) return;
    const unseen = data.filter((t) => !t.seen_at);
    // «اتشافت» معلومة للإدارة بس، فشلها مايوقفش الموظف.
    if (unseen.length)
      void Promise.allSettled(unseen.map((t) => answerOwnerTask(t.id, 'seen'))).then(() =>
        refetch()
      );
  }
  async function answer(task: StaffTask, state: 'doing' | 'done' | 'blocked', note = '') {
    setBusy(task.id);
    setError('');
    try {
      await answerOwnerTask(task.id, state, note);
      setBlocked(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'الرد ماوصلش. جرّب تاني.');
    }
    await refetch();
    setBusy('');
  }

  return (
    <section aria-label="مهام من الإدارة" className="dawaa-card rounded-2xl p-3" dir="rtl">
      <button
        type="button"
        aria-expanded={open}
        onClick={show}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-start text-sm font-black"
      >
        <span>
          {waiting.length
            ? 'مهام ليك من الإدارة (' + waiting.length.toLocaleString('ar-EG') + ')'
            : 'مفيش مهام مفتوحة عندك'}
        </span>
        <span className="dawaa-caption text-xs">{open ? 'إخفاء' : 'افتحها'}</span>
      </button>
      {open && error && (
        <p role="alert" className="dawaa-alert dawaa-alert--danger mt-2 text-sm">
          {error}
        </p>
      )}
      {open &&
        data.map((t) => (
          <article key={t.id} className="dawaa-theme-border mt-3 border-t pt-3 text-sm">
            <strong className="dawaa-title block break-words">{t.title}</strong>
            {t.details && (
              <p className="mt-1 whitespace-pre-line break-words leading-6">{t.details}</p>
            )}
            <p className="dawaa-caption mt-1 text-xs">
              {states[t.state]}
              {t.due_on && (
                <span
                  className={t.state !== 'done' && t.due_on < today ? 'font-bold text-red-700' : ''}
                >
                  {' · '}
                  {t.due_on === today ? 'النهارده' : 'الموعد ' + t.due_on}
                  {t.due_time && ' قبل ' + clockText(t.due_time)}
                </span>
              )}
              {t.note && ' · «' + t.note + '»'}
            </p>
            {blocked?.id === t.id ? (
              <form
                className="mt-2 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void answer(t, 'blocked', blocked.note);
                }}
              >
                <label className="block text-xs font-bold">
                  إيه اللي معطلك؟
                  <textarea
                    autoFocus
                    rows={2}
                    maxLength={1000}
                    className="dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                    value={blocked.note}
                    onChange={(e) => setBlocked({ id: t.id, note: e.target.value })}
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className={action}
                    disabled={!!busy || blocked.note.trim().length < 2}
                  >
                    ابعت للإدارة
                  </button>
                  <button type="button" className={action} onClick={() => setBlocked(null)}>
                    رجوع
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {t.state !== 'done' && (
                  <button
                    type="button"
                    className={action + ' bg-teal-700 text-white'}
                    disabled={!!busy}
                    onClick={() => void answer(t, 'done')}
                  >
                    خلصتها
                  </button>
                )}
                {t.state !== 'doing' && (
                  <button
                    type="button"
                    className={action}
                    disabled={!!busy}
                    onClick={() => void answer(t, 'doing')}
                  >
                    {t.state === 'done' ? 'لسه ماخلصتش' : 'بدأت فيها'}
                  </button>
                )}
                {t.state !== 'done' && (
                  <button
                    type="button"
                    className={action}
                    disabled={!!busy}
                    onClick={() => setBlocked({ id: t.id, note: '' })}
                  >
                    محتاج حاجة
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
    </section>
  );
}
