import { useCallback, useEffect, useState } from 'react';
import { cairoToday } from '@/lib/youssefConversation';
import { dueText, itemNames } from '@/lib/youssefItems';
import {
  listItems,
  listTaskTargets,
  newId,
  saveItem,
  sendItem,
  setItemStatus,
  telegramTeam,
  type ItemDraft,
  type ItemKind,
  type ItemStatus,
  type StaffState,
  type TaskTarget,
  type TelegramTeam,
  type WorkItem,
} from '@/lib/youssefWorkspaceStore';
import { button } from './ReplyTools';
import { normalizeStaffName } from '@/lib/staff/staffIdentityResolver';
import { cairoTime } from './SavedChats';
import TeamTelegram from './TeamTelegram';
import MorningApprovals from './MorningApprovals';
import type { FullReview } from '@/lib/youssefFullReview';

const statuses: Record<ItemStatus, string> = {
  open: 'مفتوحة',
  doing: 'شغالين عليها',
  done: 'خلصت',
  cancelled: 'اتلغت',
};
const replies: Record<StaffState, string> = {
  new: 'لسه مفيش رد',
  doing: 'الشغل فيها بدأ',
  done: 'الرد: خلصت',
  blocked: 'محتاجة رد منك',
};
const deliveries: Record<NonNullable<WorkItem['telegram']>, string> = {
  queued: 'في الطريق على تليجرام',
  sending: 'في الطريق على تليجرام',
  sent: 'وصلت على تليجرام',
  failed: 'ماوصلتش على تليجرام. ابعتها على الواتساب.',
  uncertain: 'مش متأكد إنها وصلت على تليجرام. اسأل الموظف.',
  skipped: 'ماتبعتتش على تليجرام',
};
const changedAfterSend = (r: WorkItem) =>
  !!r.sent &&
  (r.sent.title !== r.title ||
    r.sent.details !== r.details ||
    r.sent.due_on !== r.due_on ||
    (r.sent.due_time || '') !== (r.due_time || '').slice(0, 5));
export const taskMessage = (
  d: Pick<ItemDraft, 'title' | 'details' | 'due_on'> & { due_time?: string | null }
) =>
  ['مهمة من الإدارة: ' + d.title, d.details, d.due_on && 'الموعد: ' + dueText(d)]
    .filter(Boolean)
    .join('\n');
/** آخر استخدام للتطبيق، عشان المالك يعرف المهمة هتتشاف ولا لأ. */
export function reachNote(t: TaskTarget, now = Date.now()) {
  if (!t.last_seen)
    return 'الحساب ده مفيش عليه أي دخول للتطبيق، فغالبًا المهمة مش هتتشاف. ابعتها على الواتساب كمان.';
  const late = now - Date.parse(t.last_seen) > 3 * 86400000;
  return (
    'آخر دخول للتطبيق ' +
    cairoTime(t.last_seen) +
    (late ? '. ممكن المهمة تتأخر لحد ما يفتح، فابعتها على الواتساب كمان.' : '.')
  );
}
export const emptyItem = (over: Partial<ItemDraft> = {}): ItemDraft => ({
  id: newId(),
  kind: 'task',
  title: '',
  details: '',
  owner_name: '',
  branch: null,
  due_on: null,
  due_time: null,
  thread_id: null,
  ...over,
});

export function ItemForm({
  start,
  names,
  thread,
  saved,
  cancel,
  sentTo = '',
}: {
  start: ItemDraft;
  /** الموظف اللي المهمة عنده دلوقتي. */
  sentTo?: string;
  names: string[];
  /** بتتقري وقت الحفظ: أول رسالة ممكن تكون لسه بتتسجل وقت فتح المعاينة. */
  thread?: () => string | null;
  /** sent = اسم الموظف اللي اتبعتله، وفاضي لو اتحفظت بس. */
  saved: (d: ItemDraft, sent: string) => void;
  cancel: () => void;
}) {
  const [d, set] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [targets, setTargets] = useState<TaskTarget[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [team, setTeam] = useState<TelegramTeam | null>(null);
  const [stored, setStored] = useState(false);
  const isTask = d.kind === 'task';
  useEffect(() => {
    if (!isTask || targets) return;
    let active = true;
    void listTaskTargets()
      .then((rows) => active && setTargets(rows))
      .catch(() => active && setTargets([]));
    void telegramTeam()
      .then((t) => active && setTeam(t))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isTask, targets]);
  // الاختيار المبدئي من الاسم اللي اتقال، لحد ما المالك يختار بنفسه.
  const named = d.owner_name
    ? targets?.filter((t) => normalizeStaffName(t.name) === normalizeStaffName(d.owner_name))
    : [];
  const chosen = pick ?? (sentTo || (named?.length === 1 ? named[0].staff_id : ''));
  const target = isTask ? targets?.find((t) => t.staff_id === chosen) : undefined;
  const onTelegram =
    !!target &&
    !!team?.enabled &&
    team.people.some((p) => p.staff_id === target.staff_id && p.linked && !p.broken);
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
          const item = {
            ...d,
            owner_name: target?.name ?? d.owner_name,
            thread_id: d.thread_id || thread?.() || null,
          };
          await saveItem(item);
          setStored(true);
          if (target) {
            try {
              await sendItem(d.id, target.staff_id);
            } catch (x) {
              throw new Error(
                'اتحفظت عندك، بس ماوصلتش للموظف. ' + (x instanceof Error ? x.message : '')
              );
            }
          }
          saved(item, target?.name ?? '');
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
            onChange={(e) =>
              set({
                ...d,
                due_on: e.target.value || null,
                due_time: e.target.value ? d.due_time : null,
              })
            }
          />
        </label>
        {isTask && d.due_on && (
          <label className="block text-xs font-bold">
            قبل الساعة
            <input
              type="time"
              className={field}
              value={(d.due_time || '').slice(0, 5)}
              onChange={(e) => set({ ...d, due_time: e.target.value || null })}
            />
          </label>
        )}
      </div>
      <datalist id="youssef-staff">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {isTask && !!targets?.length && (
        <label className="block text-xs font-bold">
          توصل لحساب
          <select className={field} value={chosen} onChange={(e) => setPick(e.target.value)}>
            <option value="">{sentTo ? 'من غير إرسال التعديل' : 'محدش، تتسجل عندي بس'}</option>
            {targets.map((t) => (
              <option key={t.staff_id} value={t.staff_id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="dawaa-caption text-xs leading-5">
        {target
          ? 'العنوان والتفاصيل والموعد هيظهروا لـ ' +
            target.name +
            (onTelegram
              ? ' على تليجرام على طول، وفي التطبيق. ماتكتبش بيانات عملاء أو مرتبات.'
              : ' عند فتح التطبيق. ' + reachNote(target))
          : isTask && targets === null
            ? 'بحمّل حسابات الموظفين…'
            : 'بتتسجل عندك إنت بس، ومابتوصلش للموظف. مابتعملش خصم أو مكافأة.'}
      </p>
      {(error || missing) && (
        <p role="alert" className="text-xs text-[var(--dawaa-status-danger-text)]">
          {error || missing}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || !!missing}
          className="dawaa-button dawaa-button--primary min-h-10 rounded-xl px-4 text-sm"
        >
          {busy ? 'لحظة…' : target ? 'حفظ وإرسال لـ ' + target.name : 'حفظ'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => (stored ? saved(d, '') : cancel())}
          className="dawaa-button dawaa-button--secondary min-h-10 rounded-xl px-4 text-sm"
        >
          إلغاء
        </button>
      </div>
    </form>
  );
}

function pastEvent(h: WorkItem['history'][number]) {
  const note = h.note ? ' «' + h.note + '»' : '';
  if (h.event === 'sent') return 'اتبعتت لـ ' + h.name;
  if (h.event === 'recalled') return 'اتسحبت من ' + h.name;
  if (h.event === 'reply') return h.name + ': ' + replies[h.reply || 'new'] + note;
  return 'كانت ' + (h.status ? statuses[h.status] : '«' + h.title + '»');
}

export default function WorkItems({
  names,
  openThread,
  changed,
  review,
}: {
  names: string[];
  review: ((signal: AbortSignal) => Promise<FullReview>) | null;
  openThread: (id: string) => Promise<void>;
  changed: (open: WorkItem[]) => void;
}) {
  const [closed, setClosed] = useState(false);
  const [kind, setKind] = useState<ItemKind | ''>('');
  const [rows, setRows] = useState<WorkItem[] | null>(null);
  const [edit, setEdit] = useState<(ItemDraft & { sentTo?: string }) | null>(null);
  const [copied, setCopied] = useState('');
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
    <div className="space-y-3">
      <MorningApprovals review={review} changed={load} />
      <TeamTelegram />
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
            className={button + (kind === k ? ' yw-btn--on' : '')}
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
          sentTo={edit.sentTo}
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
                <span className={late ? 'font-bold text-[var(--dawaa-status-danger-text)]' : ''}>
                  {' · '}
                  {late ? 'متأخرة من ' : r.due_on === today ? 'النهارده ' : 'الموعد '}
                  {dueText(r)}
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
            {r.sent && (
              <div className="mt-2 rounded-xl border p-2 text-xs leading-5">
                <strong
                  className={
                    r.staff_state === 'blocked' ? 'text-[var(--dawaa-status-danger-text)]' : ''
                  }
                >
                  {r.sent.name} · {replies[r.staff_state || 'new']}
                </strong>
                <p className="dawaa-caption">
                  {'اتبعتت ' + cairoTime(r.sent_at!)}
                  {r.staff_at
                    ? ' · آخر رد ' + cairoTime(r.staff_at)
                    : r.seen_at
                      ? ' · اتشافت ' + cairoTime(r.seen_at)
                      : ' · لسه ماتشافتش'}
                </p>
                {r.telegram && !r.staff_at && (
                  <p className={r.telegram === 'failed' ? 'font-bold' : 'dawaa-caption'}>
                    {deliveries[r.telegram]}
                  </p>
                )}
                {r.staff_note && (
                  <p className="whitespace-pre-line break-words">«{r.staff_note}»</p>
                )}
                {changedAfterSend(r) && (
                  <p>اتعدلت بعد الإرسال. الموظف شايف النسخة القديمة لحد ما تبعتها تاني.</p>
                )}
                {!closed && (
                  <div className="mt-1 flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="min-h-9 underline"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(taskMessage(r.sent!))
                          .then(() => setCopied(r.id))
                          .catch(() => setError('المتصفح منع النسخ.'))
                      }
                    >
                      {copied === r.id ? 'اتنسخت' : 'انسخها للواتساب'}
                    </button>
                    <button
                      type="button"
                      className="min-h-9 underline"
                      disabled={busy}
                      onClick={() => void run(() => sendItem(r.id, null))}
                    >
                      اسحبها من الموظف
                    </button>
                  </div>
                )}
              </div>
            )}
            {r.history.length > 0 && (
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer">اللي حصل قبل كده ({r.history.length})</summary>
                {r.history.map((h, i) => (
                  <p key={i} className="mt-1">
                    {cairoTime(h.at)} · {pastEvent(h)}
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
                    className={button + ' yw-btn--on'}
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
                        due_time: r.due_time,
                        thread_id: r.thread_id,
                        sentTo: r.assignee_staff_id || '',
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
