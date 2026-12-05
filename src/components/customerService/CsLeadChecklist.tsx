import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { loadOverview, type Overview, type TaskSettings } from '@/lib/customerServiceTasks/api';
import {
  LEAD_SLOTS,
  leadChecklist,
  loadLeadTicks,
  markLeadItem,
  weeklyReminder,
  type LeadItemState,
  type LeadTicks,
} from '@/lib/customerServiceTasks/leadChecklist';
import {
  cycleStartOf,
  listReviewSamples,
  type ReviewSample,
} from '@/lib/evaluationLab/reviewSamples';
import { loadQuality, type QualityData } from '@/lib/customerServiceTasks/quality';
import { loadRouting, needsDecision } from '@/lib/customerServiceTasks/routing';
import { loadOwnerNotes, unseenNotes } from '@/lib/customerServiceTasks/ownerNotes';
import CsHint from '@/components/customerService/CsHint';
import { useAuth } from '@/hooks/useAuth';

// تبويب «التشيك ليست» في مهام خدمة العملاء: يوم مسئولة خدمة العملاء بند بند، وجنب كل بند رقمه الحي وزرار يفتحه.

const time = (iso: string) =>
  new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

export default function CsLeadChecklist({
  today,
  settings,
}: {
  today: string;
  settings: TaskSettings;
}) {
  const { user, checkPermission } = useAuth();
  const canCamera =
    checkPermission('evaluation_camera_reviews') || checkPermission('manage_evaluation_rules');
  const isOwner = checkPermission('manage_evaluation_rules');
  const myStaffId = user?.staffId || '';
  const [overview, setOverview] = useState<Overview | null>(null);
  // null = didn't load: the checklist then says «تعذر التحميل» instead of reading it as zero.
  const [samples, setSamples] = useState<ReviewSample[] | null>(null);
  const [firstLoad, setFirstLoad] = useState(true);
  const [ticks, setTicks] = useState<LeadTicks | null>(null);
  const [quality, setQuality] = useState<QualityData | null>(null);
  const [ownerNotes, setOwnerNotes] = useState<number | null>(null);
  const [routing, setRouting] = useState<{ needsCustomer: number; stuckRequests: number } | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    // كل جزء لوحده: لو حاجة وقعت الباقي يفضل ظاهر.
    const [ov, sm, tk, ql, rt, on] = await Promise.allSettled([
      loadOverview(today, today),
      canCamera ? listReviewSamples(cycleStartOf(today)) : Promise.resolve([] as ReviewSample[]),
      loadLeadTicks(today),
      loadQuality(null),
      loadRouting(1),
      loadOwnerNotes(),
    ]);
    setOwnerNotes(on.status === 'fulfilled' ? unseenNotes(on.value.notes) : null);
    setRouting(
      rt.status === 'fulfilled'
        ? {
            needsCustomer: needsDecision(rt.value.followups).length,
            stuckRequests: rt.value.requests.reduce((s, r) => s + r.stuck, 0),
          }
        : null
    );
    setQuality(ql.status === 'fulfilled' ? ql.value : null);
    setOverview(ov.status === 'fulfilled' ? ov.value : null);
    setSamples(
      sm.status !== 'fulfilled'
        ? null
        : isOwner || !myStaffId
          ? sm.value
          : sm.value.filter((s) => s.staffId !== myStaffId)
    );
    if (tk.status === 'fulfilled') {
      setTicks(tk.value);
      setNote(
        tk.value.rows.find(
          (r) => r.item_key === 'day_summary' && r.staff_account_id === tk.value.me
        )?.note ?? ''
      );
    } else toast.error(tk.reason instanceof Error ? tk.reason.message : 'تعذر تحميل التشيك ليست');
    setLoading(false);
    setFirstLoad(false);
  }, [today, canCamera, isOwner, myStaffId]);
  useEffect(() => {
    void load();
  }, [load]);

  const items = useMemo(() => {
    const pending = (samples ?? []).filter((s) => s.kind === 'invoice' && s.status === 'pending');
    const deadlines = pending.map((s) => s.deadline).sort();
    return leadChecklist(
      {
        members: settings.members,
        overview,
        cameraLoaded: samples != null,
        cameraPending: pending.length,
        cameraNextDeadline: deadlines[0] ?? null,
        cameraExpiringToday: pending.filter((s) => s.deadline <= today).length,
        conversationsToReview: (samples ?? []).filter(
          (s) => s.kind === 'conversation' && s.status === 'to_review'
        ).length,
        quality: quality
          ? {
              day: quality.day,
              sheets: quality.sheets,
              samples: quality.samples.length,
              pending: quality.samples.filter((s) => s.status === 'pending').length,
            }
          : firstLoad
            ? undefined
            : null,
        routing: routing ?? (firstLoad ? undefined : null),
        ownerNotes: ownerNotes ?? (firstLoad ? undefined : null),
        myTasks:
          overview && settings.lead_staff_account_id === settings.me
            ? (() => {
                const row = overview.members.find((m) => m.staff_account_id === settings.me);
                return row ? { tasks: row.tasks, done: row.done } : null;
              })()
            : null,
      },
      today
    ).filter((item) => canCamera || item.key !== 'camera_reviews');
  }, [
    samples,
    quality,
    routing,
    ownerNotes,
    firstLoad,
    settings.members,
    settings.lead_staff_account_id,
    settings.me,
    overview,
    today,
    canCamera,
  ]);

  const me = ticks?.me ?? settings.me;
  const mine = new Map(
    (ticks?.rows ?? []).filter((r) => r.staff_account_id === me).map((r) => [r.item_key, r])
  );
  const others = (ticks?.rows ?? []).filter((r) => r.staff_account_id !== me);
  const isDone = (item: LeadItemState) => item.auto || mine.has(item.key);
  const doneCount = items.filter(isDone).length;
  const reminder = weeklyReminder(today);

  const toggle = async (item: LeadItemState) => {
    const ticked = mine.has(item.key);
    if (!ticked && item.needsNote && !note.trim()) {
      toast.error('اكتبي الملخص الأول');
      return;
    }
    setBusy(item.key);
    try {
      await markLeadItem(item.key, !ticked, item.needsNote ? note.trim() : null);
      setTicks(await loadLeadTicks(today));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setBusy('');
    }
  };

  if (firstLoad)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="animate-spin" />
      </div>
    );

  return (
    <div className="space-y-4" dir="rtl">
      <section className="dawaa-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-lg font-black">التشيك ليست اليومية لخدمة العملاء</h2>
            <CsHint>
              البند بيتعلّم لوحده لما البيانات تقول إنه خلص، والباقي علّميه بعد ما تخلصيه. المدير
              العام بيشوف اللي اتعلّم. اللي خلص بيتلم تحت كل جزء.
            </CsHint>
          </div>
          <div className="mr-auto flex items-center gap-2">
            <span className="rounded-full bg-[var(--dawaa-status-success-bg)] px-3 py-1 text-sm font-black text-[var(--dawaa-status-success-text)]">
              {doneCount.toLocaleString('ar-EG')} من {items.length.toLocaleString('ar-EG')}
            </span>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void load()}
              disabled={loading}
              aria-label="تحديث"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
        {reminder ? (
          <div className="mt-3 rounded-xl border border-[var(--dawaa-status-warning-border)] bg-[var(--dawaa-status-warning-bg)] p-2 text-xs font-black text-[var(--dawaa-status-warning-text)]">
            {reminder}
          </div>
        ) : null}
      </section>

      {LEAD_SLOTS.map((slot) => {
        const list = items.filter((item) => item.slot === slot.key);
        const finished = list.filter(isDone);
        return (
          <section key={slot.key} className="dawaa-card p-4">
            <div className="mb-2 flex items-baseline gap-2">
              <h3 className="text-base font-black">{slot.title}</h3>
              <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">{slot.hint}</span>
              <span className="mr-auto text-xs font-black text-[var(--dawaa-theme-muted)]">
                {list.filter(isDone).length.toLocaleString('ar-EG')}/
                {list.length.toLocaleString('ar-EG')}
              </span>
            </div>
            <div className="space-y-2">
              {list
                .filter((x) => !isDone(x))
                .map((item) => {
                  const done = isDone(item);
                  const tick = mine.get(item.key);
                  const byOthers = others.filter((r) => r.item_key === item.key);
                  return (
                    <div
                      key={item.key}
                      className={`rounded-xl border p-3 ${
                        done
                          ? 'border-[var(--dawaa-status-success-border)] bg-[var(--dawaa-status-success-bg)]'
                          : item.urgent
                            ? 'border-[var(--dawaa-status-danger-border)]'
                            : 'border-[var(--dawaa-theme-border)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start gap-3">
                        <button
                          type="button"
                          className="mt-0.5 disabled:opacity-50"
                          onClick={() => void toggle(item)}
                          disabled={busy === item.key || (item.auto && !tick)}
                          aria-label={tick ? 'شيلي العلامة' : 'علّمي إنها خلصت'}
                          title={item.auto && !tick ? 'خلصت لوحدها من البيانات' : undefined}
                        >
                          {busy === item.key ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : done ? (
                            <CheckCircle2 className="h-5 w-5 text-[var(--dawaa-status-success-text)]" />
                          ) : (
                            <Circle className="h-5 w-5 text-[var(--dawaa-theme-muted)]" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-black">{item.title}</div>
                          <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                            {item.todo}
                          </div>
                          {item.metric ? (
                            <div
                              className={`mt-1 text-xs font-black ${
                                item.urgent && !done ? 'text-[var(--dawaa-status-danger-text)]' : ''
                              }`}
                            >
                              {item.metric}
                            </div>
                          ) : null}
                          {tick ? (
                            <div className="mt-1 text-[11px] font-bold text-[var(--dawaa-status-success-text)]">
                              علّمتيها {time(tick.done_at)}
                            </div>
                          ) : item.auto ? (
                            <div className="mt-1 text-[11px] font-bold text-[var(--dawaa-status-success-text)]">
                              خلصت لوحدها من البيانات
                            </div>
                          ) : null}
                          {byOthers.map((r) => (
                            <div key={r.staff_account_id} className="mt-1 text-[11px] font-bold">
                              {r.name} علّمتها {time(r.done_at)}
                              {r.note ? `: ${r.note}` : ''}
                            </div>
                          ))}
                          {item.needsNote ? (
                            <textarea
                              className="mt-2 w-full rounded-xl border p-2 text-sm"
                              rows={2}
                              maxLength={500}
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                              placeholder="مثال: الفريق خلّص ٩٠٪، في شكوى في الشامي محتاجة قرار في الخصم…"
                            />
                          ) : null}
                        </div>
                        {item.key !== 'day_summary' ? (
                          <Link to={item.link} className="btn-secondary text-xs">
                            افتح
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
            </div>
            {finished.length ? (
              <details className="mt-2 rounded-xl bg-[var(--dawaa-status-success-bg)] px-3 py-2">
                <summary className="cursor-pointer select-none text-xs font-black text-[var(--dawaa-status-success-text)]">
                  {finished.length === list.length ? 'كله خلص' : 'خلص'} ✓ (
                  {finished.length.toLocaleString('ar-EG')})
                </summary>
                <ul className="mt-1 space-y-1">
                  {finished.map((item) => {
                    const tick = mine.get(item.key);
                    return (
                      <li key={item.key} className="flex items-center gap-2 text-xs font-bold">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--dawaa-status-success-text)]" />
                        <span className="min-w-0 flex-1 truncate">{item.title}</span>
                        <span className="text-[11px] text-[var(--dawaa-theme-muted)]">
                          {tick ? time(tick.done_at) : 'من البيانات'}
                        </span>
                        {tick ? (
                          <button
                            type="button"
                            className="text-[11px] underline opacity-70"
                            disabled={busy === item.key}
                            onClick={() => void toggle(item)}
                          >
                            رجّعها
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </details>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
