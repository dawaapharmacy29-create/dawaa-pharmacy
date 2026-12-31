import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cairoToday } from '@/lib/youssefConversation';
import { dueText } from '@/lib/youssefItems';
import { sectionNames, type FullReview } from '@/lib/youssefFullReview';
import {
  defaultDue,
  items,
  reviewProposals,
  stockProposals,
  taskDetails,
  type Proposal,
} from '@/lib/youssefMorning';
import {
  decideMorning,
  listTaskTargets,
  loadMorning,
  newId,
  telegramTeam,
  type MorningData,
  type TaskTarget,
  type TelegramTeam,
} from '@/lib/youssefWorkspaceStore';
import { button } from './ReplyTools';

const cairoHour = () =>
  Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'Africa/Cairo',
    }).format(new Date())
  );
const memory = 'youssef-morning-last';
const lastPick = (group: string): string => {
  try {
    return JSON.parse(localStorage.getItem(memory) || '{}')[group] || '';
  } catch {
    return '';
  }
};
const rememberPick = (group: string, staff: string) => {
  try {
    localStorage.setItem(
      memory,
      JSON.stringify({ ...JSON.parse(localStorage.getItem(memory) || '{}'), [group]: staff })
    );
  } catch {
    // الاختيار مش هيتفتكر، والباقي شغال.
  }
};
const field = 'dawaa-input mt-1 w-full rounded-xl px-3 py-2 text-sm';

function Card({
  p,
  targets,
  team,
  decided,
}: {
  p: Proposal;
  targets: TaskTarget[];
  team: TelegramTeam | null;
  decided: (text: string) => void;
}) {
  // نفس الرقم لو الضغطة اتعادت بعد انقطاع النت، فالمهمة مابتتكررش.
  const [id] = useState(newId);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [qty, setQty] = useState<Record<string, number>>({});
  const [edit, setEdit] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const [details, setDetails] = useState(p.details);
  const [due, setDue] = useState<{ due_on: string | null; due_time: string | null }>(() =>
    defaultDue(cairoToday(), cairoHour())
  );
  const [pick, setPick] = useState(() => lastPick(p.group));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lines = p.lines
    .filter((l) => !off.has(l.code))
    .map((l) => ({ ...l, qty: l.qty === null ? null : (qty[l.code] ?? l.qty) }));
  // العنوان فيه العدد: بيتغير مع الأصناف اللي اتشالت، إلا لو المالك كتبه بنفسه.
  const name =
    title ?? (lines.length ? p.title.replace(items(p.lines.length), items(lines.length)) : p.title);
  const target = targets.find((t) => t.staff_id === pick);
  const onTelegram =
    !!team?.enabled &&
    team.people.some((x) => x.staff_id === target?.staff_id && x.linked && !x.broken);
  const empty = p.lines.length > 0 && !lines.length;
  const bad = lines.some((l) => l.qty !== null && !(l.qty > 0));
  async function decide(kind: 'sent' | 'mine' | 'skip') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await decideMorning(
        p.key,
        (kind === 'skip' ? p.lines : lines).map((l) => l.code),
        kind === 'skip'
          ? null
          : {
              id,
              kind: 'task',
              title: name,
              details: taskDetails({ details }, lines),
              owner_name: kind === 'sent' ? target!.name : '',
              branch: p.branch,
              ...due,
              thread_id: null,
            },
        kind === 'sent' ? target!.staff_id : null
      );
      if (kind === 'sent') rememberPick(p.group, target!.staff_id);
      decided(
        kind === 'sent'
          ? 'اتبعتت لـ ' + target!.name + ': ' + name
          : kind === 'mine'
            ? 'اتسجلت عندك: ' + name
            : 'مش هيظهر لمدة أسبوع: ' + name
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'القرار ماتسجلش. جرّب تاني.');
      setBusy(false);
    }
  }
  return (
    <article className="dawaa-card space-y-2 rounded-2xl p-3 text-sm" aria-label={p.title}>
      <strong className="dawaa-title block break-words">{name}</strong>
      <p className="text-xs leading-5">{p.why}</p>
      {p.lines.length > 0 && (
        <details className="text-xs" open={edit || undefined}>
          <summary className="min-h-9 cursor-pointer py-2 font-bold">
            الأصناف والسبب ({lines.length.toLocaleString('ar-EG')})
          </summary>
          <ul className="space-y-2">
            {p.lines.map((l) => (
              <li key={l.code} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5 shrink-0"
                  aria-label={l.name}
                  checked={!off.has(l.code)}
                  disabled={busy}
                  onChange={() =>
                    setOff((s) => {
                      const next = new Set(s);
                      if (!next.delete(l.code)) next.add(l.code);
                      return next;
                    })
                  }
                />
                <span className="min-w-0 flex-1 leading-5">
                  <strong className="break-words">{l.name}</strong>
                  <span className="dawaa-caption block">{l.why}</span>
                </span>
                {l.qty !== null && (
                  <input
                    type="number"
                    min={1}
                    step={1}
                    style={{ width: '4.5rem' }}
                    className="dawaa-input shrink-0 rounded-xl px-2 py-1 text-center"
                    aria-label={'كمية ' + l.name}
                    value={qty[l.code] ?? l.qty}
                    disabled={busy || off.has(l.code)}
                    onChange={(e) =>
                      setQty({ ...qty, [l.code]: Math.floor(Number(e.target.value)) })
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {edit && (
        <div className="space-y-2 rounded-xl border p-2">
          <label className="block text-xs font-bold">
            المطلوب
            <input
              className={field}
              maxLength={300}
              value={name}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="block text-xs font-bold">
            التعليمات
            <textarea
              className={field}
              rows={3}
              maxLength={800}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold">
              الموعد
              <input
                type="date"
                className={field}
                value={due.due_on || ''}
                onChange={(e) =>
                  setDue({
                    due_on: e.target.value || null,
                    due_time: e.target.value ? due.due_time : null,
                  })
                }
              />
            </label>
            {due.due_on && (
              <label className="block text-xs font-bold">
                قبل الساعة
                <input
                  type="time"
                  className={field}
                  value={due.due_time || ''}
                  onChange={(e) => setDue({ ...due, due_time: e.target.value || null })}
                />
              </label>
            )}
          </div>
        </div>
      )}
      <label className="block text-xs font-bold">
        تروح لمين
        <select
          className={field}
          value={target ? pick : ''}
          disabled={busy}
          onChange={(e) => setPick(e.target.value)}
        >
          <option value="">اختار الموظف</option>
          {targets.map((t) => (
            <option key={t.staff_id} value={t.staff_id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <p className="dawaa-caption text-xs leading-5">
        {[
          due.due_on && 'الموعد ' + dueText(due),
          target && (onTelegram ? 'هتوصل على تليجرام وفي التطبيق' : 'هتظهر في التطبيق بس'),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {(error || empty || bad) && (
        <p role="alert" className="text-xs text-[var(--dawaa-status-danger-text)]">
          {error || (empty ? 'اختار صنف واحد على الأقل.' : 'راجع الكميات.')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button + ' yw-btn--on'}
          disabled={busy || !target || empty || bad || name.trim().length < 2}
          onClick={() => void decide('sent')}
        >
          {busy ? 'لحظة…' : target ? 'اعتمد وابعت لـ ' + target.name : 'اعتمد وابعت'}
        </button>
        <button
          type="button"
          className={button}
          aria-expanded={edit}
          disabled={busy}
          onClick={() => setEdit(!edit)}
        >
          {edit ? 'قفل التعديل' : 'عدّل'}
        </button>
        <button
          type="button"
          className={button}
          disabled={busy || empty || bad || name.trim().length < 2}
          onClick={() => void decide('mine')}
        >
          سجّلها عندي
        </button>
        <button
          type="button"
          className={button}
          disabled={busy}
          onClick={() => void decide('skip')}
        >
          لأ، مش دلوقتي
        </button>
      </div>
    </article>
  );
}

/** قايمة الصبح: يوسف بيقترح، والمالك بيعتمد. */
export default function MorningApprovals({
  review,
  changed,
}: {
  /** null = الحساب مش مسموح له بالمراجعة الكاملة. */
  review: ((signal: AbortSignal) => Promise<FullReview>) | null;
  changed: () => void;
}) {
  const [data, setData] = useState<MorningData | null>(null);
  const [full, setFull] = useState<FullReview | null | 'failed'>(null);
  const [targets, setTargets] = useState<TaskTarget[]>([]);
  const [team, setTeam] = useState<TelegramTeam | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState<string[]>([]);
  const [error, setError] = useState('');
  const reviewer = useRef(review);
  const load = useCallback(async () => {
    try {
      setData(await loadMorning());
      setGone(new Set());
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل القايمة.');
    }
  }, []);
  useEffect(() => {
    const stop = new AbortController();
    void load();
    void listTaskTargets()
      .then(setTargets)
      .catch(() => setError('أسماء الموظفين ماتحملتش. افتح القايمة تاني.'));
    void telegramTeam()
      .then(setTeam)
      .catch(() => {});
    void reviewer
      .current?.(stop.signal)
      .then(setFull)
      .catch(() => stop.signal.aborted || setFull('failed'));
    return () => stop.abort();
  }, [load]);
  const list = useMemo(
    () => [
      ...(data ? stockProposals(data) : []),
      ...(data && full && full !== 'failed' ? reviewProposals(full.findings, data.hidden) : []),
    ],
    [data, full]
  );
  const unread =
    full && full !== 'failed'
      ? full.sections.filter((s) => s.state === 'missing').map((s) => sectionNames[s.section])
      : [];
  const open = list.filter((p) => !gone.has(p.key));
  const old =
    !!data?.stock_day && Date.parse(cairoToday()) - Date.parse(data.stock_day) > 2 * 86400000;
  return (
    <section className="space-y-3" aria-label="اعتماد الصبح">
      <div className="dawaa-card rounded-2xl p-3 text-sm">
        <strong className="dawaa-title">اعتماد الصبح</strong>
        <p className="dawaa-caption mt-1 text-xs leading-5">
          مفيش حاجة بتروح لموظف غير لما تضغط «اعتمد وابعت».
          {data?.stock_day &&
            ' الرصيد من ملف يوم ' +
              data.stock_day.split('-').reverse().map(Number).slice(0, 2).join('/') +
              '.'}
        </p>
        {old && (
          <p role="alert" className="mt-1 text-xs font-bold">
            ملف الرصيد قديم. ارفع ملف جديد قبل ما تعتمد تحويل أو شراء.
          </p>
        )}
        {data && !data.stock_day && (
          <p className="mt-1 text-xs">مفيش ملف رصيد، فماقدرش أحسب النواقص.</p>
        )}
      </div>
      {said.length > 0 && (
        <ul role="status" className="dawaa-card space-y-1 rounded-2xl p-3 text-xs">
          {said.map((s) => (
            <li key={s}>✓ {s}</li>
          ))}
        </ul>
      )}
      {!!data?.checks.length && (
        <div className="dawaa-card space-y-1 rounded-2xl p-3 text-xs leading-5">
          <strong>اللي اعتمدته قبل كده، بعد آخر ملف رصيد</strong>
          {data.checks.map((c) => (
            <p key={c.item_id}>
              {c.still.length ? '⚠️ ' : '✅ '}
              {c.title}: رجع رصيد {(c.total - c.still.length).toLocaleString('ar-EG')} من{' '}
              {c.total.toLocaleString('ar-EG')}
              {c.still.length && c.staff_state === 'done'
                ? '. ' + (c.name || 'الموظف') + ' كتب «خلصت» والرصيد لسه ناقص.'
                : '.'}
            </p>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="dawaa-alert dawaa-alert--danger text-sm">
          {error}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            جرّب تاني
          </button>
        </p>
      )}
      {!data && !error && <p className="text-sm">بحسب النواقص…</p>}
      {data &&
        open.map((p) => (
          <Card
            key={p.key + p.lines.map((l) => l.code).join()}
            p={p}
            targets={targets}
            team={team}
            decided={(text) => {
              setGone((s) => new Set(s).add(p.key));
              setSaid((s) => [...s, text]);
              changed();
              void load();
            }}
          />
        ))}
      {data && review && !full && <p className="dawaa-caption text-xs">بقرا باقي الأقسام…</p>}
      {full === 'failed' && (
        <p role="alert" className="text-xs">
          باقي الأقسام ماتقرتش. ده مش معناه إنها سليمة. اكتب «راجعلي الشغل» وجرّب تاني.
        </p>
      )}
      {unread.length > 0 && (
        <p role="alert" className="text-xs leading-5">
          بيانات ناقصة، فماقدرش أحكم عليها: {unread.join('، ')}.
        </p>
      )}
      {data && !open.length && (!review || full) && (
        <p className="dawaa-caption text-sm">مفيش حاجة مستنية اعتمادك دلوقتي.</p>
      )}
    </section>
  );
}
