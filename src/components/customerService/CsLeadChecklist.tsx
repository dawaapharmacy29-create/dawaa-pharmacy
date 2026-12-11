import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Loader2, RefreshCw, Users } from 'lucide-react';
import { loadOverview, type Overview, type TaskSettings } from '@/lib/customerServiceTasks/api';
import { leadWorkList, type LeadLive } from '@/lib/customerServiceTasks/leadChecklist';
import { loadDue } from '@/lib/customerServiceTasks/leadWorkspace';
import { loadLeadCustomers, type LeadCustomersData } from '@/lib/customerServiceTasks/leadCustomers';
import {
  cycleStartOf,
  isOwnerSample,
  listReviewSamples,
  type ReviewSample,
} from '@/lib/evaluationLab/reviewSamples';
import { loadQuality, type QualityData } from '@/lib/customerServiceTasks/quality';
import { loadRouting, routingSummary } from '@/lib/customerServiceTasks/routing';
import { cairoDay } from '@/lib/customerServiceTasks/morningFiles';
import { useAuth } from '@/hooks/useAuth';


// تبويب «النهارده» لمسئولة خدمة العملاء (صاحب الصيدلية 2026-12-10 «بذكاء مش كمية»): سطر واحد عن الفريق،
// وتحته شغلها بالترتيب، كل سطر رقمه وزرار «ابدئي». اللي خلص بيختفي لوحده؛ مفيش علامات بالإيد.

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
  const [due, setDue] = useState<number | null | undefined>(undefined);
  const [quality, setQuality] = useState<QualityData | null>(null);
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

  const load = useCallback(async () => {
    setLoading(true);
    // كل جزء لوحده: لو حاجة وقعت الباقي يفضل ظاهر.
    const [ov, sm, du, ql, rt, lc] = await Promise.allSettled([
      loadOverview(today, today),
      canCamera ? listReviewSamples(cycleStartOf(today)) : Promise.resolve([] as ReviewSample[]),
      loadDue(),
      loadQuality(null),
      // نفس الـ٣ أيام اللي صفحة الجروبات بتفتح عليها، عشان الرقم هنا يطابق اللي هناك.
      loadRouting(3),
      // عملاءها المهمين بقوا في «العملاء» بس (صاحب الصيدلية 2026-12-10)؛ هنا الرقم بس.
      loadLeadCustomers(),
    ]);
    onLeadCustomers(lc.status === 'fulfilled' ? lc.value : null);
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
          : sm.value.filter((s) => s.staffId !== myStaffId && !isOwnerSample(s))
    );
    setDue(du.status === 'fulfilled' ? du.value.length : null);
    setLoading(false);
    setFirstLoad(false);
  }, [today, canCamera, isOwner, myStaffId, onLeadCustomers]);
  useEffect(() => {
    void load();
  }, [load]);

  const work = useMemo(() => {
    const pending = (samples ?? []).filter((s) => s.kind === 'invoice' && s.status === 'pending');
    const deadlines = pending.map((s) => s.deadline).sort();
    return leadWorkList(
      {
        members: settings.members,
        overview,
        cameraLoaded: canCamera && samples != null,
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
        leadCustomers,
        myTasks:
          overview && settings.lead_staff_account_id === settings.me
            ? (() => {
                const row = overview.members.find((m) => m.staff_account_id === settings.me);
                return row ? { tasks: row.tasks, done: row.done } : null;
              })()
            : null,
        due,
      }
    );
  }, [
    samples,
    quality,
    routing,
    leadCustomers,
    firstLoad,
    settings.members,
    settings.lead_staff_account_id,
    settings.me,
    overview,
    today,
    canCamera,
    due,
  ]);

  if (firstLoad)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="animate-spin" />
      </div>
    );

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-black">شغل النهارده</h2>
        <button
          type="button"
          className="btn-secondary mr-auto"
          onClick={() => void load()}
          disabled={loading}
          aria-label="تحديث"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </button>
      </div>

      <Link
        to="/customer-service-tasks?tab=reports"
        className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${
          work.team.urgent
            ? 'bg-[var(--dawaa-status-danger-bg)] text-[var(--dawaa-status-danger-text)]'
            : 'bg-[var(--dawaa-status-success-bg)] text-[var(--dawaa-status-success-text)]'
        }`}
      >
        <Users className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1">الفريق: {work.team.text}</span>
      </Link>

      {work.rows.length === 0 ? (
        <div className="dawaa-card p-4 text-center text-sm font-black text-[var(--dawaa-status-success-text)]">
          كله خلص النهارده ✓
        </div>
      ) : (
        <ol className="dawaa-card divide-y divide-[var(--dawaa-theme-border)] p-0">
          {work.rows.map((row, i) => (
            <li key={row.key} className="flex items-center gap-3 px-4 py-3">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-black ${
                  row.urgent
                    ? 'bg-[var(--dawaa-status-danger-bg)] text-[var(--dawaa-status-danger-text)]'
                    : 'bg-[var(--dawaa-theme-surface)]'
                }`}
              >
                {(i + 1).toLocaleString('ar-EG')}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-base font-black">{row.title}</div>
                <div
                  className={`text-sm font-bold ${row.urgent ? 'text-[var(--dawaa-status-danger-text)]' : 'text-[var(--dawaa-theme-muted)]'}`}
                >
                  {row.metric}
                </div>
              </div>
              <Link to={row.link} className="btn-primary shrink-0 text-sm">
                ابدئي
              </Link>
            </li>
          ))}
        </ol>
      )}

      {work.done.length ? (
        <div className="flex items-center gap-1 text-xs font-bold text-[var(--dawaa-status-success-text)]">
          <CheckCircle2 className="h-4 w-4" /> خلص: {work.done.join('، ')}
        </div>
      ) : null}
    </div>
  );
}
