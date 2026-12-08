import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { loadOverview, type Overview, type TaskSettings } from '@/lib/customerServiceTasks/api';
import {
  leadChecklist,
  loadLeadTicks,
  markLeadItem,
  type LeadItemState,
  type LeadLive,
  type LeadTicks,
} from '@/lib/customerServiceTasks/leadChecklist';
import type { LeadCustomersData } from '@/lib/customerServiceTasks/leadCustomers';
import {
  cycleStartOf,
  listReviewSamples,
  type ReviewSample,
} from '@/lib/evaluationLab/reviewSamples';
import { loadQuality, type QualityData } from '@/lib/customerServiceTasks/quality';
import { loadRouting, routingSummary } from '@/lib/customerServiceTasks/routing';
import { loadOwnerNotes, unseenNotes } from '@/lib/customerServiceTasks/ownerNotes';
import { cairoDay } from '@/lib/customerServiceTasks/morningFiles';
import { useAuth } from '@/hooks/useAuth';

const LeadCustomersCard = lazy(() => import('@/components/customerService/LeadCustomersCard'));

// تبويب «النهارده» لمسئولة خدمة العملاء: ٣ حاجات كل يوم، وجنب كل واحدة رقمها الحي وزرار يفتحها. اللي خلص بيتلم تحت.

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
  const [routing, setRouting] = useState<LeadLive['routing'] | null>(null);
  // The important-customers card loads its own list and tells the checklist (one load, refreshed on each call).
  const [leadCustomers, setLeadCustomers] = useState<LeadLive['leadCustomers']>(undefined);
  const onLeadCustomers = useCallback(
    (d: LeadCustomersData | null) =>
      setLeadCustomers(
        d
          ? {
              waiting: d.customers.length,
              complaints: d.customers.filter((c) => c.state === 'complaint').length,
              calledToday: d.recent.filter((r) => cairoDay(r.created_at) === today).length,
            }
          : null
      ),
    [today]
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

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
            ...routingSummary(rt.value.followups),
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
    if (tk.status === 'fulfilled') setTicks(tk.value);
    else toast.error(tk.reason instanceof Error ? tk.reason.message : 'تعذر تحميل التشيك ليست');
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
        leadCustomers,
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
    leadCustomers,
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

  const toggle = async (item: LeadItemState) => {
    const ticked = mine.has(item.key);
    setBusy(item.key);
    try {
      await markLeadItem(item.key, !ticked, null);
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

  const open = items.filter((x) => !isDone(x));
  const finished = items.filter(isDone);
  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-black">شغل النهارده</h2>
        <span className="rounded-full bg-[var(--dawaa-status-success-bg)] px-3 py-1 text-sm font-black text-[var(--dawaa-status-success-text)]">
          {doneCount.toLocaleString('ar-EG')} من {items.length.toLocaleString('ar-EG')}
        </span>
        <button
          type="button"
          className="btn-secondary mr-auto"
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

      {open.length === 0 ? (
        <div className="dawaa-card p-4 text-center text-sm font-black text-[var(--dawaa-status-success-text)]">
          كله خلص النهارده ✓
        </div>
      ) : null}
      {open.map((item) => {
        const tick = mine.get(item.key);
        const byOthers = others.filter((r) => r.item_key === item.key);
        return (
          <div
            key={item.key}
            className={`dawaa-card flex items-start gap-3 p-4 ${item.urgent ? 'border-[var(--dawaa-status-danger-border)]' : ''}`}
          >
            <button
              type="button"
              className="mt-0.5 disabled:opacity-50"
              onClick={() => void toggle(item)}
              disabled={busy === item.key}
              aria-label="علّمي إنها خلصت"
            >
              {busy === item.key ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : (
                <Circle className="h-6 w-6 text-[var(--dawaa-theme-muted)]" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-base font-black">{item.title}</div>
              {item.metric ? (
                <div
                  className={`mt-1 whitespace-pre-line text-sm font-black ${item.urgent ? 'text-[var(--dawaa-status-danger-text)]' : ''}`}
                >
                  {item.metric}
                </div>
              ) : null}
              <div className="mt-1 text-xs font-bold text-[var(--dawaa-theme-muted)]">
                {item.todo}
              </div>
              {tick
                ? null
                : byOthers.map((r) => (
                    <div key={r.staff_account_id} className="mt-1 text-[11px] font-bold">
                      {r.name} علّمتها {time(r.done_at)}
                    </div>
                  ))}
            </div>
            {item.link.startsWith('#') ? (
              <button
                type="button"
                className="btn-primary shrink-0 text-sm"
                onClick={() =>
                  document
                    .getElementById(item.link.slice(1))
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
              >
                افتح
              </button>
            ) : (
              <Link to={item.link} className="btn-primary shrink-0 text-sm">
                افتح
              </Link>
            )}
          </div>
        );
      })}

      {/* العملاء المهمين: تحت الخطوات المفتوحة على طول، عشان دي المكالمات اللي هي بس تعملها. */}
      <Suspense fallback={null}>
        <LeadCustomersCard today={today} onData={onLeadCustomers} />
      </Suspense>

      {finished.length ? (
        <details className="rounded-xl bg-[var(--dawaa-status-success-bg)] px-3 py-2">
          <summary className="cursor-pointer select-none text-xs font-black text-[var(--dawaa-status-success-text)]">
            خلص ✓ ({finished.length.toLocaleString('ar-EG')})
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
    </div>
  );
}
