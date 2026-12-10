import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, RefreshCw, Route, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import CsHint, { CsFold } from '@/components/customerService/CsHint';
import {
  followupState,
  guessName,
  importantFirst,
  isSoft,
  ROUTING_PAGE,
  loadRouting,
  needsDecision,
  routeFollowup,
  skipMany,
  searchCustomers,
  type CustomerHit,
  type FollowupState,
  type RoutingData,
  type RoutingFollowup,
  type RoutingMember,
  type StuckRequest,
} from '@/lib/customerServiceTasks/routing';
import { FOLLOWUP_KINDS } from '@/lib/customerServiceTasks/followupUnderstanding';
import { OUTCOME_CHOICES, REACH_CHOICES, choiceLabel } from '@/lib/customerServiceTasks/tasks';
import { REQUEST_STATUSES } from '@/lib/customerServiceTasks/groups';

// تبويب «توجيه الجروبات» لمسئولة خدمة العملاء: متابعات جروب الدكاترة تروح لمين، وطلبات العملاء اتنفذ إيه ولسه إيه وليه.

const BRANCHES = ['فرع شكري', 'فرع الشامي'] as const;
const n = (v: number) => Math.round(v).toLocaleString('ar-EG');
const chip = 'rounded-full bg-[var(--dawaa-theme-surface-2)] px-2 py-0.5 text-[11px] font-black';
const shortDay = (d: string) => d.slice(5, 10).split('-').reverse().join('/');
const clock = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('ar-EG', {
        timeZone: 'Africa/Cairo',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(iso))
    : '';
const when = (iso: string) =>
  new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

type View = 'needs' | 'sheet' | 'all';

export default function RoutingTab() {
  const [data, setData] = useState<RoutingData | null>(null);
  const [days, setDays] = useState(3);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>('needs');
  const [branch, setBranch] = useState('');
  const [shown, setShown] = useState(ROUTING_PAGE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError('');
      setData(await loadRouting(days));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [days]);
  useEffect(() => {
    void load();
  }, [load]);

  // «نطمّن» / متابعة عامة من غير عميل: بتتقفل مع بعض تحت، مش كارت كارت (كانوا ١٢٣ كارت 2026-12-08).
  const softRows = useMemo(
    () =>
      needsDecision((data?.followups ?? []).filter((f) => !branch || f.branch === branch)).filter(
        isSoft
      ),
    [data, branch]
  );
  const [softNote, setSoftNote] = useState('نطمّن من غير كود عميل');
  const [skipping, setSkipping] = useState(false);
  const closeSoft = async () => {
    if (!softNote.trim()) {
      toast.error('اكتبي السبب');
      return;
    }
    setSkipping(true);
    try {
      const done = await skipMany(
        softRows.map((f) => f.fingerprint),
        softNote.trim()
      );
      toast.success(`اتقفل ${n(done)}`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSkipping(false);
    }
  };

  const rows = useMemo(() => {
    const all = (data?.followups ?? []).filter((f) => !branch || f.branch === branch);
    if (view === 'needs') return importantFirst(needsDecision(all).filter((f) => !isSoft(f)));
    if (view === 'sheet') return all.filter((f) => followupState(f) === 'in_sheet');
    return all;
  }, [data, view, branch]);

  if (!data && loading)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="animate-spin" />
      </div>
    );
  if (error || !data)
    return (
      <Panel>
        <div className="text-sm font-bold text-[var(--dawaa-status-danger-text)]">{error}</div>
        <button className="btn-secondary mt-2" onClick={() => void load()}>
          إعادة المحاولة
        </button>
      </Panel>
    );

  const counts = data.followups.reduce(
    (acc, f) => ({ ...acc, [followupState(f)]: (acc[followupState(f)] ?? 0) + 1 }),
    {} as Partial<Record<FollowupState, number>>
  );

  const softAll = needsDecision(data.followups).filter(isSoft).length;

  const onRouted = (fp: string, patch: Partial<RoutingFollowup>) =>
    setData((d) =>
      d
        ? {
            ...d,
            followups: d.followups.map((f) => (f.fingerprint === fp ? { ...f, ...patch } : f)),
          }
        : d
    );

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <Route size={18} className="text-[var(--dawaa-theme-primary)]" />
          <h2 className="text-lg font-black">توجيه الجروبات</h2>
          <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
            من {shortDay(data.from)}
          </span>
          <div className="mr-auto flex items-center gap-2">
            <select
              className="input h-9 w-28 text-xs"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              aria-label="الفترة"
            >
              <option value={1}>امبارح والنهارده</option>
              <option value={3}>آخر ٣ أيام</option>
              <option value={7}>آخر أسبوع</option>
            </select>
            <button
              className="btn-secondary h-9"
              onClick={() => void load()}
              disabled={loading}
              aria-label="تحديث"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            </button>
          </div>
        </div>
        <CsHint className="mt-2">
          الأهم بيظهر الأول، ١٠ في المرة. اختاري عميلها وابعتيها لحد. «نطمّن» من غير عميل اقفليها كلها مرة واحدة تحت.
        </CsHint>
        <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
          <span
            className={`${chip} ${counts.needs_customer ? 'text-[var(--dawaa-status-danger-text)]' : ''}`}
          >
            مهمة من غير عميل {n((counts.needs_customer ?? 0) - softAll)}
          </span>
          <span className={chip}>نطمّن من غير عميل {n(softAll)}</span>
          <span className={chip}>في الشيتات {n(counts.in_sheet ?? 0)}</span>
          <span className={chip}>اتعملت {n(counts.done ?? 0)}</span>
          <span className={chip}>اتشالت {n(counts.skipped ?? 0)}</span>
        </div>
      </Panel>

      <Panel>
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['needs', 'محتاجة قرار'],
              ['sheet', 'في الشيتات'],
              ['all', 'الكل'],
            ] as Array<[View, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              className={`${view === k ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
              onClick={() => setView(k)}
            >
              {label}
            </button>
          ))}
          <span className="mx-1 text-[var(--dawaa-theme-muted)]">·</span>
          {['', ...BRANCHES].map((b) => (
            <button
              key={b || 'all'}
              className={`${branch === b ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
              onClick={() => setBranch(b)}
            >
              {b ? b.replace('فرع ', '') : 'الفرعين'}
            </button>
          ))}
        </div>
        {rows.length === 0 ? (
          <p className="mt-3 text-sm font-bold text-[var(--dawaa-status-success-text)]">
            {view === 'needs' ? 'كل المتابعات ليها مسئول ✓' : 'مفيش متابعات هنا'}
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-2">
            {rows.slice(0, view === 'needs' ? shown : 80).map((f) => (
              <FollowupCard
                key={f.fingerprint}
                f={f}
                me={data.me}
                members={data.members}
                onRouted={onRouted}
              />
            ))}
          </div>
        )}
        {view === 'needs' && rows.length > shown ? (
          <button type="button" className="btn-secondary mt-2 text-xs" onClick={() => setShown(shown + ROUTING_PAGE)}>
            الأهم ظاهر الأول. اعرضي {n(Math.min(ROUTING_PAGE, rows.length - shown))} كمان (فاضل {n(rows.length - shown)})
          </button>
        ) : null}
        {view !== 'needs' && rows.length > 80 ? (
          <p className="mt-2 text-xs font-bold text-[var(--dawaa-theme-muted)]">
            ظاهر أول ٨٠ من {n(rows.length)}. اختاري فرع عشان تشوفي الباقي.
          </p>
        ) : null}
      </Panel>

      {view === 'needs' && softRows.length ? (
        <Panel>
          <CsFold
            title="نطمّن ومتابعة عامة من غير عميل"
            meta={`${n(softRows.length)} رسالة · مفيش كود ولا رقم، فمش هتتعمل`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                className="input h-9 min-w-0 flex-1 text-sm"
                value={softNote}
                onChange={(e) => setSoftNote(e.target.value)}
                aria-label="السبب"
              />
              <button
                className="btn-primary h-9 text-sm"
                onClick={() => void closeSoft()}
                disabled={skipping}
              >
                {skipping ? <Loader2 size={16} className="animate-spin" /> : null}
                اقفلي الـ {n(softRows.length)} مرة واحدة
              </button>
            </div>
            <p className="mt-1 text-xs font-bold text-[var(--dawaa-theme-muted)]">
              لو فيه واحدة مهمة، ابعتيها لحد من تحت الأول وبعدين اقفلي الباقي.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-2">
              {softRows.slice(0, 40).map((f) => (
                <FollowupCard
                  key={f.fingerprint}
                  f={f}
                  me={data.me}
                  members={data.members}
                  onRouted={onRouted}
                />
              ))}
            </div>
          </CsFold>
        </Panel>
      ) : null}

      <RequestsPanel data={data} />
    </div>
  );
}

function RequestsPanel({ data }: { data: RoutingData }) {
  return (
    <Panel>
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-base font-black">طلبات العملاء</h3>
        <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">آخر ٣٠ يوم</span>
        <Link
          to="/customer-service-tasks?tab=groups"
          className="mr-auto text-xs font-black text-[var(--dawaa-theme-primary)]"
        >
          افتحي الطلبات ←
        </Link>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {data.requests.map((r) => (
          <div
            key={r.branch}
            className="min-w-0 rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs font-bold"
          >
            <div className="text-sm font-black">{r.branch}</div>
            <div className="mt-1">
              {n(r.total)} طلب · اشترى {n(r.bought)} · العميل رد على المكالمة {n(r.answered)} ·
              اتقفل {n(r.closed)}
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              <span className={chip}>لسه جديد (أقل من ٣ أيام) {n(r.waiting)}</span>
              <span
                className={`${chip} ${r.stuck ? 'text-[var(--dawaa-status-danger-text)]' : ''}`}
              >
                لسه ومفيش سبب {n(r.stuck)}
              </span>
            </div>
          </div>
        ))}
      </div>
      {data.stuck.length ? (
        <div className="mt-3">
          <CsFold title="لسه ليه؟" meta={`أقدم ${n(data.stuck.length)} طلب مااشتروش ومحدش سألهم`}>
            <div className="space-y-2">
              {data.stuck.map((s) => (
                <StuckRow key={s.fingerprint} s={s} />
              ))}
            </div>
          </CsFold>
        </div>
      ) : null}
    </Panel>
  );
}

function StuckRow({ s }: { s: StuckRequest }) {
  const why = s.status_note
    ? s.status_note
    : s.task
      ? s.task.done
        ? `اتسأل في شيت ${s.task.assigned ?? ''} ومستني الرد يتسجل`
        : `هيتسأل في شيت ${s.task.assigned ?? '—'} يوم ${shortDay(s.task.date)}`
      : s.customer_code
        ? 'مفيش سبب ولا مكالمة لسه'
        : 'من غير كود عميل: مش هيتسأل لوحده';
  return (
    <div className="min-w-0 rounded-lg border border-[var(--dawaa-theme-border)] p-2 text-xs font-bold">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-black">{s.customer_name ?? s.customer_code ?? 'عميل'}</span>
        <span className="text-[var(--dawaa-theme-muted)]">
          {s.branch.replace('فرع ', '')} · {shortDay(s.day)} · {s.doctor ?? '—'}
        </span>
        <span className={`${chip} mr-auto`}>
          {REQUEST_STATUSES[s.status as keyof typeof REQUEST_STATUSES] ?? s.status}
        </span>
      </div>
      {s.details ? <div className="mt-1 break-words">{s.details}</div> : null}
      <div
        className={`mt-1 ${s.status_note || s.task ? '' : 'text-[var(--dawaa-status-danger-text)]'}`}
      >
        لسه ليه؟ {why}
      </div>
    </div>
  );
}

function FollowupCard({
  f,
  me,
  members,
  onRouted,
}: {
  f: RoutingFollowup;
  me: string;
  members: RoutingMember[];
  onRouted: (fp: string, patch: Partial<RoutingFollowup>) => void;
}) {
  const state = followupState(f);
  const [code, setCode] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState(f.lead_note ?? '');
  const [busy, setBusy] = useState('');
  // موظفة فرع الرسالة الأول وبلون واضح، والتانية جنبها لو محتاجة تحوّل.
  const team = members
    .filter((m) => !m.lead && m.id !== me)
    .sort((a, b) => Number(b.branch === f.branch) - Number(a.branch === f.branch));
  const needsCustomer = state === 'needs_customer';
  const canAct = state === 'needs_customer' || state === 'in_sheet';

  const act = async (action: 'team' | 'self' | 'skip', staff: string | null) => {
    if (action === 'skip' && !note.trim()) {
      toast.error('اكتبي في التوجيه ليه مش محتاجة متابعة');
      return;
    }
    if (action !== 'skip' && needsCustomer && !code.trim()) {
      toast.error('اختاري العميل الأول (ابحثي بالاسم أو الكود أو الرقم)');
      return;
    }
    setBusy(action + (staff ?? ''));
    try {
      const r = await routeFollowup(
        f.fingerprint,
        action,
        staff,
        needsCustomer ? code.trim() : null,
        note
      );
      const who = members.find((m) => m.id === r.staff);
      onRouted(f.fingerprint, {
        lead_action: action,
        lead_note: note.trim() || null,
        lead_staff_account_id: r.staff,
        ...(action === 'skip'
          ? {}
          : {
              task_id: r.task_id,
              assigned_id: r.staff,
              assigned_name: who?.name ?? null,
              customer_code: f.customer_code ?? (code.trim() || null),
            }),
      });
      toast.success(action === 'skip' ? 'اتشالت' : `راحت لـ ${who?.name ?? 'الشيت'}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setBusy('');
    }
  };

  const invoiceName = (c: string) => f.invoices?.find((i) => i.code === c)?.name;

  return (
    <div
      className={`min-w-0 rounded-xl border p-3 text-xs font-bold ${
        needsCustomer
          ? 'border-[var(--dawaa-status-warning-border)]'
          : state === 'done'
            ? 'border-[var(--dawaa-status-success-border)]'
            : 'border-[var(--dawaa-theme-border)]'
      } ${state === 'skipped' ? 'opacity-60' : ''}`}
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-sm font-black">{f.doctor ?? '—'}</span>
        <span className="text-[var(--dawaa-theme-muted)]">
          {f.branch.replace('فرع ', '')} · {when(f.sent_at)}
        </span>
        <span className="mr-auto flex gap-1">
          {f.urgent ? (
            <span className={`${chip} text-[var(--dawaa-status-danger-text)]`}>ضروري</span>
          ) : null}
          {f.kind ? <span className={chip}>{FOLLOWUP_KINDS[f.kind] ?? f.kind}</span> : null}
        </span>
      </div>
      <div className="mt-2 whitespace-pre-wrap break-words leading-6">{f.body}</div>
      {f.items?.length ? (
        <div className="mt-1 text-[var(--dawaa-theme-muted)]">الأصناف: {f.items.join('، ')}</div>
      ) : null}
      {f.due_date ? (
        <div className="mt-1 text-[var(--dawaa-theme-muted)]">ميعادها: {shortDay(f.due_date)}</div>
      ) : null}

      <div className="mt-2 border-t border-[var(--dawaa-theme-border)] pt-2">
        {state === 'done' ? (
          <div className="text-[var(--dawaa-status-success-text)]">
            اتعملت مع {f.customer_name ?? f.customer_code} · {f.assigned_name ?? ''} ·{' '}
            {[choiceLabel(REACH_CHOICES, f.reach), choiceLabel(OUTCOME_CHOICES, f.outcome)]
              .filter(Boolean)
              .join(' · ')}
            {f.result_note ? ` · ${f.result_note}` : ''}
          </div>
        ) : state === 'skipped' ? (
          <div>
            اتشالت: {f.lead_note} {f.lead_by_name ? `(${f.lead_by_name})` : ''}
          </div>
        ) : state === 'in_sheet' ? (
          <div>
            {f.customer_name ?? f.customer_code ?? f.customer_phone} · في شيت{' '}
            <span className="font-black">{f.assigned_name ?? '—'}</span>
            {f.task_date ? ` يوم ${shortDay(f.task_date)}` : ''}
            {f.lead_note ? ` · توجيهك: ${f.lead_note}` : ''}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="text-[var(--dawaa-status-warning-text)]">
              مفيش كود ولا رقم عميل في الرسالة.
            </div>
            {f.invoices?.length ? (
              <div>
                <div className="mb-1 text-[var(--dawaa-theme-muted)]">
                  فواتير {f.doctor ?? 'الدكتور'} قبل الرسالة (قارنيها بكلامه):
                </div>
                <div className="flex flex-wrap gap-1">
                  {f.invoices.map((i) => (
                    <button
                      key={i.code}
                      type="button"
                      className={`${code === i.code ? 'btn-primary' : 'btn-secondary'} rounded-lg px-2 py-1 text-right text-[11px]`}
                      onClick={() => {
                        setCode(code === i.code ? '' : i.code);
                        setPicked(code === i.code ? null : i.name);
                      }}
                    >
                      {i.name ?? i.code} · {i.code} · {clock(i.at)}
                      {i.net != null ? ` · ${n(i.net)} ج` : ''}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <CustomerSearch
              branch={f.branch}
              initial={guessName(f.body) ?? ''}
              code={code}
              onPick={(c, name) => {
                setCode(c);
                setPicked(name);
              }}
            />
            {code ? (
              <div className="flex items-center gap-2">
                <span className="text-[var(--dawaa-status-success-text)]">
                  العميل: {picked ?? invoiceName(code) ?? ''} ({code})
                </span>
                <button
                  type="button"
                  className="text-[11px] text-[var(--dawaa-theme-muted)] underline"
                  onClick={() => {
                    setCode('');
                    setPicked(null);
                  }}
                >
                  غيّري
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {canAct ? (
        <div className="mt-2 space-y-2">
          <input
            className="input h-9 w-full text-xs"
            placeholder="توجيهك للي هتتابع (أو ليه مش محتاجة)"
            maxLength={600}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap gap-1">
            {team
              .filter((m) => m.id !== f.assigned_id)
              .map((m) => (
                <button
                  key={m.id}
                  className={`${m.branch === f.branch ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
                  disabled={!!busy}
                  onClick={() => void act('team', m.id)}
                >
                  {busy === 'team' + m.id ? <Loader2 size={12} className="animate-spin" /> : null}
                  {state === 'in_sheet' ? 'حوّليها لـ' : 'لـ'} {m.name}
                </button>
              ))}
            {f.assigned_id !== me ? (
              <button
                className="btn-secondary rounded-full px-3 py-1 text-xs"
                disabled={!!busy}
                onClick={() => void act('self', null)}
              >
                أنا هتابعها
              </button>
            ) : null}
            {needsCustomer ? (
              <button
                className="btn-secondary rounded-full px-3 py-1 text-xs"
                disabled={!!busy}
                onClick={() => void act('skip', null)}
              >
                مش محتاجة
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Find the customer of a message by name, code or phone (the name the doctor wrote is filled in to start with). */
function CustomerSearch({
  branch,
  initial,
  code,
  onPick,
}: {
  branch: string;
  initial: string;
  code: string;
  onPick: (code: string, name: string | null) => void;
}) {
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<CustomerHit[] | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (q.trim().length < 3) {
      toast.error('اكتبي ٣ حروف على الأقل');
      return;
    }
    setBusy(true);
    try {
      setHits(await searchCustomers(branch, q));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر البحث');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1">
      <form
        className="flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <input
          className="input h-9 min-w-0 flex-1 text-xs"
          placeholder="ابحثي بالاسم أو الكود أو الرقم"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="submit" className="btn-secondary h-9 px-3 text-xs" disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
          ابحثي
        </button>
      </form>
      {hits ? (
        hits.length ? (
          <div className="flex flex-wrap gap-1">
            {hits.map((h) => (
              <button
                key={h.code}
                type="button"
                className={`${code === h.code ? 'btn-primary' : 'btn-secondary'} rounded-lg px-2 py-1 text-right text-[11px]`}
                onClick={() => onPick(h.code, h.name)}
              >
                {h.name ?? h.code} · {h.code}
                {h.branch && h.branch !== branch ? ` · ${h.branch.replace('فرع ', '')}` : ''}
                {h.last_visit ? ` · آخر زيارة ${shortDay(h.last_visit)}` : ''}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-[var(--dawaa-theme-muted)]">
            مفيش عميل بالاسم ده. جرّبي جزء من الاسم أو اسأليه الدكتور.
          </div>
        )
      ) : null}
    </div>
  );
}
