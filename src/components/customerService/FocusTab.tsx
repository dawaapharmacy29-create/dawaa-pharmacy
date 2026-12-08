import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, MessageCircle, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { listTasks, submitSheet, type DailyTask } from '@/lib/customerServiceTasks/api';
import { sourceLabel } from '@/lib/customerServiceTasks/tasks';
import { addCustomerVoice } from '@/lib/customerServiceTasks/customerFile';
import {
  ANSWERED,
  SAY,
  loadMyProgress,
  orderTasks,
  type MyProgress,
} from '@/lib/customerServiceTasks/focus';

const CustomerFileDrawer = lazy(() => import('@/components/customerService/CustomerFileDrawer'));

// «شغلي النهارده»: الموظفة شايفة ٣ حاجات بس — أنا فين، العميل الجاي (ليه وأقول إيه)، وحققت إيه.
// التسجيل بيروح لنفس دالة رفع الشيت، فالشيت الإكسيل والشاشة دي شغالين على نفس المهام.

const ar = (n: number) => n.toLocaleString('ar-EG');

export default function FocusTab({ today, me }: { today: string; me: string }) {
  const [tasks, setTasks] = useState<DailyTask[] | null>(null);
  const [progress, setProgress] = useState<MyProgress | null>(null);
  const [later, setLater] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileOpen, setFileOpen] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    listTasks(today, { staffAccountId: me })
      .then((t) => setTasks(orderTasks(t)))
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : String(e)));
    loadMyProgress(me)
      .then(setProgress)
      .catch(() => setProgress(null));
  }, [today, me]);
  useEffect(load, [load]);

  const open = useMemo(() => (tasks ?? []).filter((t) => !t.result), [tasks]);
  const queue = useMemo(
    () => [
      ...open.filter((t) => !later.includes(t.id)),
      ...open.filter((t) => later.includes(t.id)),
    ],
    [open, later]
  );
  const current = queue.find((t) => t.id === picked) ?? queue[0] ?? null;
  const total = tasks?.length ?? 0;
  const done = total - open.length;

  const reset = () => {
    setAnswered(false);
    setChoice(null);
    setNote('');
    setPicked(null);
  };

  const save = async (u: {
    reach: string;
    channel?: string;
    outcome?: string;
    thanks?: boolean;
  }) => {
    if (!current) return;
    setBusy(true);
    try {
      const res = await submitSheet(
        [
          {
            id: current.id,
            reach: u.reach,
            channel: u.channel ?? 'call',
            outcome: u.outcome ?? null,
            note: note.trim(),
            next_date: null,
          },
        ],
        []
      );
      if (res.skipped?.length) throw new Error(String(res.skipped[0].why ?? 'ماتسجلش'));
      if (u.thanks && current.customer_code)
        await addCustomerVoice(current.branch, current.customer_code, 'thanks', note.trim());
      setTasks((ts) =>
        (ts ?? []).map((t) => (t.id === current.id ? { ...t, result: 'saved' } : t))
      );
      setProgress((p) => (p ? { ...p, today_done: p.today_done + 1 } : p));
      reset();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (err) return <p className="text-sm text-[var(--dawaa-status-danger-text)]">{err}</p>;
  if (!tasks)
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="animate-spin" />
      </div>
    );

  const pct = total ? Math.round((done / total) * 100) : 0;
  const chosen = ANSWERED.find((a) => a.key === choice);
  const phone = current?.customer_phone?.replace(/\D/g, '') ?? '';

  return (
    <div className="mx-auto max-w-xl space-y-3">
      {/* أنا فين */}
      <div className="dawaa-card dawaa-card--raised rounded-3xl p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-base font-black">النهارده</span>
          <span className="text-sm font-black">
            {ar(done)} من {ar(total)}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--dawaa-theme-surface)]">
          <div className="h-full bg-[var(--dawaa-theme-primary)]" style={{ width: `${pct}%` }} />
        </div>
        {progress && progress.week_contacted > 0 ? (
          <p className="mt-2 text-xs font-bold">
            الأسبوع ده كلمتي {ar(progress.week_contacted)} عميل ·{' '}
            <span className="text-[var(--dawaa-status-success-text)]">
              {ar(progress.week_returned)} منهم رجعوا اشتروا
            </span>
          </p>
        ) : null}
      </div>

      {/* أعمل إيه */}
      {!total ? (
        <div className="dawaa-card rounded-3xl p-4 text-sm font-bold">
          مفيش مهام عليكي النهارده لسه. لما المسئولة تجهّز الشيت هتظهر هنا.
        </div>
      ) : !current ? (
        <div className="dawaa-card rounded-3xl p-4 text-center text-base font-black">
          خلّصتي مهام النهارده كلها
        </div>
      ) : (
        <div className="dawaa-card dawaa-card--raised rounded-3xl border-2 border-[var(--dawaa-theme-primary)] p-4">
          <div className="text-xs font-black text-[var(--dawaa-theme-primary)]">
            العميل الجاي · {sourceLabel(current.source)}
            {current.attempt_no > 1 ? ` · محاولة ${ar(current.attempt_no)}` : ''}
          </div>
          <div className="mt-1 flex items-start justify-between gap-2">
            <div>
              {current.customer_code ? (
                <button
                  type="button"
                  className="text-lg font-black underline-offset-2 hover:underline"
                  onClick={() => setFileOpen(true)}
                >
                  {current.customer_name}
                </button>
              ) : (
                <span className="text-lg font-black">{current.customer_name}</span>
              )}
              <div className="text-xs font-bold opacity-70">
                {current.customer_phone ?? 'من غير رقم'}
                {current.customer_code ? ` · كود ${current.customer_code}` : ''}
              </div>
            </div>
            <div className="flex gap-1">
              {phone ? (
                <a className="btn-secondary p-2" href={`tel:${phone}`} aria-label="اتصلي">
                  <Phone size={16} />
                </a>
              ) : null}
              {phone ? (
                <a
                  className="btn-secondary p-2"
                  href={`https://wa.me/2${phone.replace(/^2/, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="واتساب"
                >
                  <MessageCircle size={16} />
                </a>
              ) : null}
            </div>
          </div>

          <p className="mt-3 text-sm">
            <span className="font-black">ليه: </span>
            {current.reason ?? '—'}
          </p>
          {SAY[current.source] ? (
            <p className="mt-1 text-sm">
              <span className="font-black">قولي: </span>
              {SAY[current.source]}
            </p>
          ) : null}

          {!answered ? (
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-primary"
                disabled={busy}
                onClick={() => setAnswered(true)}
              >
                ردّ
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void save({ reach: 'no_answer', channel: 'call' })}
              >
                مردّش
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void save({ reach: 'no_answer', channel: 'whatsapp' })}
              >
                مردّش وبعتّله واتساب
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={() => void save({ reach: 'wrong_number' })}
              >
                الرقم غلط
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-2">
              <div className="text-xs font-black">حصل إيه؟</div>
              <div className="flex flex-wrap gap-2">
                {ANSWERED.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    className={`${choice === a.key ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-sm`}
                    onClick={() => setChoice(a.key)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              <input
                className="input-field w-full"
                placeholder={chosen?.needsNote ? 'اكتبي قال إيه بالظبط' : 'ملاحظة (لو فيه)'}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-primary flex-1"
                  disabled={busy || !chosen || (chosen.needsNote && !note.trim())}
                  onClick={() =>
                    chosen &&
                    void save({ reach: 'answered', outcome: chosen.outcome, thanks: chosen.thanks })
                  }
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : 'سجّلي وهاتي اللي بعده'}
                </button>
                <button type="button" className="btn-secondary" onClick={() => setAnswered(false)}>
                  رجوع
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            className="mt-3 text-xs font-bold opacity-70 hover:opacity-100"
            onClick={() => {
              setLater((l) => [...l.filter((x) => x !== current.id), current.id]);
              reset();
            }}
          >
            سيبيه لآخر اليوم
          </button>
        </div>
      )}

      {/* الباقي */}
      {queue.length > 1 ? (
        <details className="dawaa-card rounded-3xl p-4">
          <summary className="cursor-pointer text-sm font-black">
            فاضل {ar(queue.length)} عميل
          </summary>
          <ul className="mt-2">
            {queue.map((t) => (
              <li key={t.id} className="border-t border-[var(--dawaa-theme-border)]">
                <button
                  type="button"
                  className="flex w-full justify-between py-2 text-right text-sm"
                  onClick={() => {
                    reset();
                    setPicked(t.id);
                  }}
                >
                  <span className="font-bold">{t.customer_name}</span>
                  <span className="text-xs opacity-70">{sourceLabel(t.source)}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {fileOpen && current?.customer_code ? (
        <Suspense fallback={null}>
          <CustomerFileDrawer
            branch={current.branch}
            code={current.customer_code}
            onClose={() => setFileOpen(false)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
