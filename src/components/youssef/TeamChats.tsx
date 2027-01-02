import { useEffect, useState } from 'react';
import {
  fromSaved,
  openTeamThread,
  teamThreads,
  type SavedThread,
  type TeamThread,
} from '@/lib/youssefWorkspaceStore';
import type { Outcome } from '@/lib/youssefLookup';
import ReplyTools, { button } from './ReplyTools';
import RichText from './RichText';
import { cairoTime } from './SavedChats';

type Shown = Outcome & { id: number; role: 'owner' | 'youssef'; savedAt?: string };

/** المدير بيقرا محادثات خدمة العملاء بس. مفيش من هنا رد ولا تعديل ولا مسح. */
export default function TeamChats() {
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<TeamThread[] | null>(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  const [shown, setShown] = useState<(SavedThread & { person: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () =>
        teamThreads(search.trim())
          .then((data) => {
            if (!active) return;
            setRows(data);
            setError('');
          })
          .catch(
            (e) => active && setError(e instanceof Error ? e.message : 'تعذّر تحميل المحادثات.')
          ),
      search ? 350 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search, again]);
  async function open(id: string) {
    setBusy(true);
    try {
      setShown(await openTeamThread(id));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر فتح المحادثة.');
    } finally {
      setBusy(false);
    }
  }
  const alert = error && (
    <p role="alert" className="dawaa-alert dawaa-alert--danger text-sm">
      {error}{' '}
      <button type="button" className="underline" onClick={() => setAgain((n) => n + 1)}>
        جرّب تاني
      </button>
    </p>
  );
  if (shown)
    return (
      <div className="space-y-3">
        <button type="button" className={button} onClick={() => setShown(null)}>
          رجوع للمحادثات
        </button>
        <h3 className="dawaa-title break-words text-sm">
          {shown.person} · {shown.title}
        </h3>
        {shown.total > shown.messages.length && (
          <p className="yw-muted">
            ظاهر آخر {shown.messages.length.toLocaleString('ar-EG')} رسالة.
          </p>
        )}
        {(fromSaved(shown.messages, 1) as Shown[]).map((line) => (
          <article
            key={line.id}
            className={'yw-msg ' + (line.role === 'owner' ? 'yw-msg--me' : 'yw-msg--him')}
          >
            <div className="yw-bubble-wrap">
              <div className="yw-bubble">
                {line.role === 'owner' ? (
                  <p className="whitespace-pre-line break-words">{line.text}</p>
                ) : (
                  <>
                    <RichText text={line.text} />
                    <ReplyTools line={line} />
                  </>
                )}
              </div>
              {line.savedAt && <small className="yw-muted">{cairoTime(line.savedAt)}</small>}
            </div>
          </article>
        ))}
      </div>
    );
  return (
    <div className="space-y-3">
      <p className="yw-muted">للقراءة بس. محادثاتك إنت مش ظاهرة لخدمة العملاء.</p>
      <input
        type="search"
        aria-label="بحث في محادثات خدمة العملاء"
        className="dawaa-input w-full rounded-xl px-3 py-2 text-sm"
        placeholder="دوّر بكلمة من المحادثة"
        maxLength={100}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {alert}
      {!rows && !error && <p className="text-sm">بحمّل المحادثات…</p>}
      {rows?.length === 0 && (
        <p className="dawaa-caption text-sm">
          {search ? 'مفيش محادثة فيها الكلمة دي.' : 'لسه مفيش محادثات من خدمة العملاء.'}
        </p>
      )}
      {rows?.map((t) => (
        <article key={t.id} className="dawaa-card rounded-2xl p-3">
          <button
            type="button"
            className="block w-full text-right"
            disabled={busy}
            onClick={() => void open(t.id)}
          >
            <strong className="dawaa-title block break-words text-sm">{t.title}</strong>
            <span className="dawaa-caption mt-1 block break-words text-xs leading-5">
              آخر سؤال: {t.preview}
            </span>
            <span className="dawaa-caption mt-1 block text-xs">
              {t.person} · {cairoTime(t.updated_at)} · {t.messages.toLocaleString('ar-EG')} رسالة
              {t.archived ? ' · مؤرشفة عندها' : ''}
            </span>
          </button>
        </article>
      ))}
    </div>
  );
}
