import { useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteThread,
  listThreads,
  updateThread,
  type ThreadSummary,
} from '@/lib/youssefWorkspaceStore';
import { button } from './ReplyTools';

export const cairoTime = (iso: string) =>
  new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

export default function SavedChats({
  open,
  removed,
  disabled,
  canErase = true,
}: {
  open: (id: string) => Promise<void>;
  removed: (id: string) => void;
  disabled: boolean;
  /** المسح النهائي للمدير بس. غيره بيأرشف. */
  canErase?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [rows, setRows] = useState<ThreadSummary[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rename, setRename] = useState<{ id: string; title: string } | null>(null);
  const [erase, setErase] = useState('');
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const data = await listThreads(search.trim(), archived);
      if (mine !== turn.current) return;
      setRows(data);
      setError('');
    } catch (e) {
      if (mine === turn.current)
        setError(e instanceof Error ? e.message : 'تعذّر تحميل المحادثات.');
    }
  }, [search, archived]);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), search ? 350 : 0);
    return () => {
      window.clearTimeout(timer);
      turn.current++;
    };
  }, [load, search]);

  async function run(job: () => Promise<unknown>) {
    setBusy(true);
    try {
      await job();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر التنفيذ. جرّب تاني.');
    } finally {
      setBusy(false);
    }
  }
  const off = busy || disabled;
  return (
    <div className="space-y-3">
      <input
        type="search"
        aria-label="بحث في المحادثات"
        className="dawaa-input w-full rounded-xl px-3 py-2 text-sm"
        placeholder="دوّر بكلمة من المحادثة"
        maxLength={100}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <button
        type="button"
        className={button}
        disabled={off}
        onClick={() => setArchived(!archived)}
      >
        {archived ? 'رجوع للمحادثات' : 'عرض الأرشيف'}
      </button>
      {error && (
        <p role="alert" className="dawaa-alert dawaa-alert--danger text-sm">
          {error}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            جرّب تاني
          </button>
        </p>
      )}
      {!rows && !error && <p className="text-sm">بحمّل المحادثات…</p>}
      {rows?.length === 0 && (
        <p className="dawaa-caption text-sm">
          {search
            ? 'مفيش محادثة فيها الكلمة دي.'
            : archived
              ? 'الأرشيف فاضي.'
              : 'لسه مفيش محادثات محفوظة. أي سؤال ليوسف هيتحفظ هنا.'}
        </p>
      )}
      {rows?.map((t) => (
        <article key={t.id} className="dawaa-card rounded-2xl p-3">
          {rename?.id === t.id ? (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => updateThread(t.id, { title: rename.title })).then(() =>
                  setRename(null)
                );
              }}
            >
              <input
                aria-label="اسم المحادثة"
                className="dawaa-input min-w-0 flex-1 rounded-xl px-3 py-2 text-sm"
                maxLength={120}
                value={rename.title}
                onChange={(e) => setRename({ id: t.id, title: e.target.value })}
              />
              <button type="submit" className={button} disabled={off || !rename.title.trim()}>
                حفظ
              </button>
            </form>
          ) : (
            <button
              type="button"
              className="block w-full text-right"
              disabled={off}
              onClick={() => void run(() => open(t.id))}
            >
              <strong className="dawaa-title block break-words text-sm">{t.title}</strong>
              <span className="dawaa-caption mt-1 block break-words text-xs leading-5">
                {t.preview}
              </span>
              <span className="dawaa-caption mt-1 block text-xs">
                {cairoTime(t.updated_at)} · {t.messages.toLocaleString('ar-EG')} رسالة
              </span>
            </button>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              disabled={off}
              onClick={() => setRename({ id: t.id, title: t.title })}
            >
              تغيير الاسم
            </button>
            <button
              type="button"
              className={button}
              disabled={off}
              onClick={() => void run(() => updateThread(t.id, { archived: !t.archived }))}
            >
              {t.archived ? 'رجّعها من الأرشيف' : 'أرشفة'}
            </button>
            {canErase &&
              t.archived &&
              (erase === t.id ? (
                <button
                  type="button"
                  className={button + ' yw-btn--risk'}
                  disabled={off}
                  onClick={() =>
                    void run(async () => {
                      await deleteThread(t.id);
                      setErase('');
                      removed(t.id);
                    })
                  }
                >
                  تأكيد المسح النهائي
                </button>
              ) : (
                <button
                  type="button"
                  className={button}
                  disabled={off}
                  onClick={() => setErase(t.id)}
                >
                  مسح
                </button>
              ))}
          </div>
        </article>
      ))}
    </div>
  );
}
