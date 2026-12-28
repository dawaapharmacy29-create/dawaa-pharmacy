import { useCallback, useEffect, useState } from 'react';
import { cairoToday } from '@/lib/youssefConversation';
import { itemNames } from '@/lib/youssefItems';
import {
  listItems,
  newId,
  saveItem,
  setItemStatus,
  type ItemDraft,
  type ItemKind,
  type ItemStatus,
  type WorkItem,
} from '@/lib/youssefWorkspaceStore';
import { button } from './ReplyTools';
import { cairoTime } from './SavedChats';

const statuses: Record<ItemStatus, string> = {
  open: 'مفتوحة',
  doing: 'شغالين عليها',
  done: 'خلصت',
  cancelled: 'اتلغت',
};
export const emptyItem = (over: Partial<ItemDraft> = {}): ItemDraft => ({
  id: newId(),
  kind: 'task',
  title: '',
  details: '',
  owner_name: '',
  branch: null,
  due_on: null,
  thread_id: null,
  ...over,
});

export function ItemForm({
  start,
  names,
  thread,
  saved,
  cancel,
}: {
  start: ItemDraft;
  names: string[];
  /** بتتقري وقت الحفظ: أول رسالة ممكن تكون لسه بتتسجل وقت فتح المعاينة. */
  thread?: () => string | null;
  saved: (d: ItemDraft) => void;
  cancel: () => void;
}) {
  const [d, set] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const missing =
    d.title.trim().length < 2
      ? 'اكتب العنوان.'
      : d.kind === 'reminder' && !d.due_on
        ? 'حدد يوم التذكير.'
        : '';
  const field = 'dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm';
  return (
    <form
      className="dawaa-card space-y-3 rounded-2xl p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || missing) return;
        setBusy(true);
        setError('');
        try {
          await saveItem({ ...d, thread_id: d.thread_id || thread?.() || null });
          saved(d);
        } catch (x) {
          setError(x instanceof Error ? x.message : 'ماتحفظش. جرّب تاني.');
          setBusy(false);
        }
      }}
    >
      <label className="block text-xs font-bold">
        النوع
        <select
          className={field}
          value={d.kind}
          onChange={(e) => set({ ...d, kind: e.target.value as ItemKind })}
        >
          {Object.entries(itemNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-bold">
        العنوان
        <input
          className={field}
          maxLength={300}
          value={d.title}
          onChange={(e) => set({ ...d, title: e.target.value })}
        />
      </label>
      <label className="block text-xs font-bold">
        التفاصيل
        <textarea
          className={field}
          rows={3}
          maxLength={3000}
          value={d.details}
          onChange={(e) => set({ ...d, details: e.target.value })}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-xs font-bold">
          المسئول
          <input
            className={field}
            list="youssef-staff"
            maxLength={120}
            value={d.owner_name}
            onChange={(e) => set({ ...d, owner_name: e.target.value })}
          />
        </label>
        <label className="block text-xs font-bold">
          الفرع
          <select
            className={field}
            value={d.branch || ''}
            onChange={(e) => set({ ...d, branch: e.target.value || null })}
          >
            <option value="">الفرعين</option>
            <option>فرع شكري</option>
            <option>فرع الشامي</option>
          </select>
        </label>
        <label className="block text-xs font-bold">
          الموعد
          <input
            type="date"
            className={field}
            value={d.due_on || ''}
            onChange={(e) => set({ ...d, due_on: e.target.value || null })}
          />
        </label>
      </div>
      <datalist id="youssef-staff">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <p className="dawaa-caption text-xs">
        بتتسجل عندك إنت بس. مابتوصلش رسالة للموظف ومابتعملش خصم أو مكافأة.
      </p>
      {(error || missing) && (
        <p role="alert" className="text-xs text-red-700">
          {error || missing}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || !!missing}
          className="dawaa-button dawaa-button--primary min-h-10 rounded-xl px-4 text-sm"
        >
          {busy ? 'بحفظ…' : 'حفظ'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={cancel}
          className="dawaa-button dawaa-button--secondary min-h-10 rounded-xl px-4 text-sm"
        >
          إلغاء
        </button>
      </div>
    </form>
  );
}

export default function WorkItems({
  names,
  openThread,
  changed,
}: {
  names: string[];
  openThread: (id: string) => Promise<void>;
  changed: (open: WorkItem[]) => void;
}) {
  const [closed, setClosed] = useState(false);
  const [kind, setKind] = useState<ItemKind | ''>('');
  const [rows, setRows] = useState<WorkItem[] | null>(null);
  const [edit, setEdit] = useState<ItemDraft | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const today = cairoToday();
  const load = useCallback(async () => {
    try {
      const data = await listItems(closed);
      setRows(data);
      setError('');
      if (!closed) changed(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل المهام.');
    }
  }, [closed, changed]);
  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);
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
  const shown = rows?.filter((r) => !kind || r.kind === kind);
  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={busy || !!edit}
          onClick={() => setEdit(emptyItem())}
        >
          ＋ جديد
        </button>
        {(['', 'task', 'decision', 'reminder'] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            className={button + (kind === k ? ' bg-teal-700 text-white' : '')}
            onClick={() => setKind(k)}
          >
            {k ? { task: 'المهام', decision: 'القرارات', reminder: 'التذكيرات' }[k] : 'الكل'}
          </button>
        ))}
        <button type="button" className={button} disabled={busy} onClick={() => setClosed(!closed)}>
          {closed ? 'رجوع للمفتوح' : 'اللي خلص'}
        </button>
      </div>
      {edit && (
        <ItemForm
          key={edit.id}
          start={edit}
          names={names}
          cancel={() => setEdit(null)}
          saved={() => {
            setEdit(null);
            void load();
          }}
        />
      )}
      {error && (
        <p role="alert" className="dawaa-alert dawaa-alert--danger text-sm">
          {error}
        </p>
      )}
      {!rows && !error && <p className="text-sm">بحمّل…</p>}
      {shown?.length === 0 && (
        <p className="dawaa-caption text-sm">
          {closed
            ? 'لسه مفيش حاجة خلصت.'
            : 'مفيش بنود مفتوحة. اكتب ليوسف «سجل قرار…» أو «فكرني بكرة…» أو اضغط «جديد».'}
        </p>
      )}
      {shown?.map((r) => {
        const late = !closed && r.due_on && r.due_on < today;
        return (
          <article key={r.id} className="dawaa-card rounded-2xl p-3 text-sm">
            <p className="dawaa-caption text-xs">
              {itemNames[r.kind]} · {statuses[r.status]}
              {r.due_on && (
                <span className={late ? 'font-bold text-red-700' : ''}>
                  {' · '}
                  {late ? 'متأخرة من ' : r.due_on === today ? 'النهارده ' : 'الموعد '}
                  {r.due_on}
                </span>
              )}
            </p>
            <strong className="dawaa-title mt-1 block break-words">{r.title}</strong>
            {r.details && (
              <p className="mt-1 whitespace-pre-line break-words text-xs leading-5">{r.details}</p>
            )}
            <p className="dawaa-caption mt-1 text-xs">
              {[r.owner_name, r.branch || 'الفرعين', 'اتسجلت ' + cairoTime(r.created_at)]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {r.history.length > 0 && (
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer">التعديلات السابقة ({r.history.length})</summary>
                {r.history.map((h, i) => (
                  <p key={i} className="mt-1">
                    {cairoTime(h.at)} · كانت {h.status ? statuses[h.status] : '«' + h.title + '»'}
                  </p>
                ))}
              </details>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {closed ? (
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => void run(() => setItemStatus(r.id, 'open'))}
                >
                  افتحها تاني
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={button + ' bg-teal-700 text-white'}
                    disabled={busy}
                    onClick={() => void run(() => setItemStatus(r.id, 'done'))}
                  >
                    خلصت
                  </button>
                  {r.status === 'open' && r.kind === 'task' && (
                    <button
                      type="button"
                      className={button}
                      disabled={busy}
                      onClick={() => void run(() => setItemStatus(r.id, 'doing'))}
                    >
                      بدأنا فيها
                    </button>
                  )}
                  <button
                    type="button"
                    className={button}
                    disabled={busy || !!edit}
                    onClick={() =>
                      setEdit({
                        id: r.id,
                        kind: r.kind,
                        title: r.title,
                        details: r.details,
                        owner_name: r.owner_name,
                        branch: r.branch,
                        due_on: r.due_on,
                        thread_id: r.thread_id,
                      })
                    }
                  >
                    تعديل
                  </button>
                  <button
                    type="button"
                    className={button}
                    disabled={busy}
                    onClick={() => void run(() => setItemStatus(r.id, 'cancelled'))}
                  >
                    إلغاء البند
                  </button>
                </>
              )}
              {r.thread_id && (
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => void run(() => openThread(r.thread_id!))}
                >
                  المحادثة الأصلية
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
