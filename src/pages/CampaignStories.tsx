import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Clock, Copy, ExternalLink, Loader2, MessageCircle, RefreshCw } from 'lucide-react';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import {
  CAMPAIGN_SITE_URL,
  CAMPAIGN_SLOT_TIMES,
  campaignBranchLink,
  campaignErrorMessage,
  loadCampaignAdminState,
  renewCampaignLink,
  type CampaignAdminState,
  type CampaignBranch,
} from '@/lib/campaignStories';

const REFRESH_MS = 60 * 1000;
const day = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString('ar-EG', {
    weekday: 'short',
    day: 'numeric',
    month: 'numeric',
  });
const time = (value: string) =>
  new Date(value).toLocaleTimeString('ar-EG', {
    timeZone: 'Africa/Cairo',
    hour: 'numeric',
    minute: '2-digit',
  });

/** «الاستوريز»: who published today's batches, what ran out, and each branch's link to the publishing site. */
export default function CampaignStories() {
  const [state, setState] = useState<CampaignAdminState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    try {
      const next = await loadCampaignAdminState();
      if (!alive.current) return;
      setState(next);
      setError(null);
    } catch (err) {
      if (alive.current) setError(campaignErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void reload();
    const timer = window.setInterval(() => {
      if (!document.hidden) void reload();
    }, REFRESH_MS);
    return () => {
      alive.current = false;
      window.clearInterval(timer);
    };
  }, [reload]);

  const stockOld = state && state.stock_day !== state.day;

  return (
    <div className="space-y-4" dir="rtl">
      <Panel className="min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="dawaa-title text-xl">الاستوريز</h1>
            {state ? (
              <p className="dawaa-caption mt-1 text-xs font-bold">{day(state.day)}</p>
            ) : null}
          </div>
          <a
            href={CAMPAIGN_SITE_URL}
            target="_blank"
            rel="noreferrer"
            className="dawaa-badge dawaa-badge--info inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-black"
          >
            <ExternalLink className="h-4 w-4" /> موقع الدكاترة
          </a>
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm font-bold text-[var(--dawaa-status-danger-text)]">
            {error}
          </p>
        ) : null}
        {!state && !error ? (
          <p className="dawaa-caption mt-3 flex items-center gap-2 text-sm font-bold">
            <Loader2 className="h-4 w-4 animate-spin" /> بنحمّل…
          </p>
        ) : null}
        {state ? (
          <p
            className={`mt-3 text-sm font-bold ${stockOld ? 'text-[var(--dawaa-status-warning-text)]' : 'dawaa-caption'}`}
          >
            {state.stock_day
              ? stockOld
                ? `ملف الرصيد لسه ما اترفعش النهارده. الموقع شغال برصيد ${day(state.stock_day)}.`
                : 'ملف رصيد النهارده اترفع، والموقع شغال بيه.'
              : 'مفيش ملف رصيد مرفوع.'}
          </p>
        ) : null}
        {state && (!state.plan_until || state.plan_until < state.day) ? (
          <p className="mt-2 text-sm font-bold text-[var(--dawaa-status-warning-text)]">
            جدول الحملة خلص. محتاجين جدول جديد.
          </p>
        ) : null}
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {state?.branches.map((branch) => (
          <BranchPanel key={branch.name} branch={branch} today={state.day} onChanged={reload} />
        ))}
      </div>

      {state ? (
        <Panel className="min-w-0 p-4 sm:p-5">
          <h2 className="dawaa-title text-base">آخر 7 أيام</h2>
          <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {state.history.map((entry) => (
              <li key={entry.day} className="dawaa-theme-border rounded-xl border p-2 text-center">
                <p className="dawaa-caption text-xs font-bold">{day(entry.day)}</p>
                <p className="text-base font-black tabular-nums">
                  {entry.total ? `${entry.done} من ${entry.total}` : '—'}
                </p>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

function BranchPanel({
  branch,
  today,
  onChanged,
}: {
  branch: CampaignBranch;
  today: string;
  onChanged: () => Promise<void>;
}) {
  const done = branch.slots.filter((slot) => slot.at).length;
  return (
    <Panel className="min-w-0 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="dawaa-title text-lg">{branch.name}</h2>
        <span
          className={`dawaa-badge rounded-xl px-3 py-1 text-xs font-black ${branch.slots.length && done === branch.slots.length ? 'dawaa-badge--success' : 'dawaa-badge--warning'}`}
        >
          {branch.slots.length ? `${done} من ${branch.slots.length} دفعات` : 'مفيش جدول النهارده'}
        </span>
      </div>

      <ul className="mt-3 space-y-2">
        {branch.slots.map((slot) => (
          <li
            key={slot.slot}
            className="dawaa-theme-border flex items-center gap-3 rounded-xl border px-3 py-2"
          >
            {slot.at ? (
              <Check className="h-5 w-5 shrink-0 text-[var(--dawaa-status-success-text)]" />
            ) : (
              <Clock className="dawaa-caption h-5 w-5 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black">
                {CAMPAIGN_SLOT_TIMES[slot.slot] ?? slot.slot + 1}
              </p>
              <p className="dawaa-caption text-xs font-bold">
                {slot.at ? `${slot.by} · ${time(slot.at)}` : `لسه ما اتنشرتش · ${slot.items} أصناف`}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <h3 className="mt-5 text-sm font-black">أصناف متشالة من الموقع ({branch.out.length})</h3>
      {branch.out.length ? (
        <ul className="mt-2 space-y-1.5">
          {branch.out.map((item) => (
            <li key={item.code} className="text-sm font-bold">
              {item.title} <bdi className="dawaa-caption">{item.code}</bdi>
              <span className="dawaa-caption block text-xs">
                {item.by && item.at ? `${item.by} قال خلص ${time(item.at)}` : 'رصيده صفر في الملف'}{' '}
                · {item.next_day === today ? 'في جدول النهارده' : `في جدول ${day(item.next_day)}`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="dawaa-caption mt-1 text-xs font-bold">كل أصناف الجدول متاحة.</p>
      )}

      <BranchLink branch={branch} onChanged={onChanged} />
    </Panel>
  );
}

function BranchLink({
  branch,
  onChanged,
}: {
  branch: CampaignBranch;
  onChanged: () => Promise<void>;
}) {
  const [copied, setCopied] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const link = campaignBranchLink(branch);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setShowLink(true);
    }
  };

  const renew = async () => {
    // The old link stops at once for the whole branch, so it takes a second press.
    if (!confirming) return setConfirming(true);
    setBusy(true);
    setError(null);
    try {
      await renewCampaignLink(branch.name);
      setConfirming(false);
      await onChanged();
      setNote('اتعمل لينك جديد، والقديم وقف. ابعت الجديد للفرع.');
    } catch (err) {
      setError(campaignErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const button =
    'dawaa-badge inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-sm font-black';
  return (
    <section className="mt-5">
      <h3 className="text-sm font-black">لينك {branch.name}</h3>
      <p className="dawaa-caption mt-1 text-xs font-bold">
        ابعته لدكاترة الفرع بس. اللي معاه اللينك يقدر يسجّل بأي اسم في الفرع.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => void copy()} className={`${button} dawaa-badge--info`}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? 'اتنسخ' : 'انسخ اللينك'}
        </button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(`لينك استوريز ${branch.name}:\n${link}`)}`}
          target="_blank"
          rel="noreferrer"
          className={`${button} dawaa-badge--success`}
        >
          <MessageCircle className="h-4 w-4" /> ابعته واتساب
        </a>
        <button
          type="button"
          disabled={busy}
          onClick={() => void renew()}
          className={`${button} ${confirming ? 'dawaa-badge--warning' : ''}`}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          {confirming ? 'أكّد: القديم هيقف' : 'غيّر اللينك'}
        </button>
      </div>
      {showLink ? (
        <input
          readOnly
          dir="ltr"
          value={link}
          aria-label={`لينك ${branch.name}`}
          onFocus={(event) => event.target.select()}
          className="dawaa-theme-border mt-2 min-h-[44px] w-full rounded-xl border bg-transparent px-3 text-xs"
        />
      ) : null}
      {note ? (
        <p role="status" className="mt-2 text-xs font-bold">
          {note}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-xs font-bold text-[var(--dawaa-status-danger-text)]">
          {error}
        </p>
      ) : null}

      <h3 className="mt-5 text-sm font-black">
        الأسماء اللي بتظهر للفرع ({branch.doctors.length})
      </h3>
      <p className="mt-1 text-sm font-bold">
        {branch.doctors.map((doctor) => doctor.name).join('، ') || 'مفيش دكاترة شغالين في الفرع.'}
      </p>
    </section>
  );
}
