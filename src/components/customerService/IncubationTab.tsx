import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, Save, Sprout } from 'lucide-react';
import { toast } from 'sonner';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import CsHint, { CsFold } from '@/components/customerService/CsHint';
import {
  SEGMENT_LABELS,
  STAGE_LABELS,
  cohortLift,
  loadIncubation,
  saveOffers,
  setMemberStatus,
  startCohort,
  type IncubationData,
  type IncubationMember,
  type IncubationOffer,
} from '@/lib/customerServiceTasks/incubation';
import { REASON_CHOICES, choiceLabel } from '@/lib/customerServiceTasks/tasks';

// تبويب «الحضانة»: دفعة كل شهر لكل فرع، العروض حسب نوع العميل، والنتيجة مقارنة بالمجموعة الضابطة.

const BRANCHES = ['فرع شكري', 'فرع الشامي'] as const;
const n = (v: number) => Math.round(v).toLocaleString('ar-EG');
const pct = (v: number | null) =>
  v == null ? '—' : `${Math.round(v * 100).toLocaleString('ar-EG')}٪`;

const STATUS_LABELS: Record<IncubationMember['status'], string> = {
  active: 'شغالين عليه',
  ended: 'خلصت مدته',
  closed: 'اتقفل (سافر / العلاج خلص)',
  removed: 'اتشال',
};

export default function IncubationTab() {
  const [data, setData] = useState<IncubationData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [offers, setOffers] = useState<IncubationOffer[]>([]);
  const [savingOffers, setSavingOffers] = useState(false);
  const [starting, setStarting] = useState('');
  const [size, setSize] = useState('100');
  const [control, setControl] = useState('25');
  const [branch, setBranch] = useState('');
  const [arm, setArm] = useState<'incubate' | 'control' | ''>('incubate');
  const [busyId, setBusyId] = useState('');
  const [limit, setLimit] = useState(30);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await loadIncubation();
      setData(d);
      setOffers(d.offers);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const thisMonth = data?.month ?? '';
  const started = useMemo(
    () =>
      new Set(
        (data?.cohorts ?? []).filter((c) => c.cohort_month === thisMonth).map((c) => c.branch)
      ),
    [data, thisMonth]
  );
  const months = useMemo(
    () => [...new Set((data?.cohorts ?? []).map((c) => c.cohort_month))].sort().reverse(),
    [data]
  );

  async function start(b: string) {
    const s = Number(size);
    const c = Number(control);
    if (!(s >= 10 && s <= 200) || !(c >= 0 && c <= 100)) {
      toast.error('العدد بين ١٠ و ٢٠٠، والمجموعة الضابطة بين ٠ و ١٠٠');
      return;
    }
    if (
      !window.confirm(
        `هتبدأ دفعة ${b} للشهر ده: ${s} عميل نشتغل عليهم و${c} مجموعة ضابطة من غير تواصل، لمدة ٣ شهور. مكالماتهم هتنزل في الشيت من «جهّز» الجاية. نبدأ؟`
      )
    )
      return;
    setStarting(b);
    try {
      const r = await startCohort(b, Math.round(s), Math.round(c));
      toast.success(`اتعملت: ${r.members} عميل`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setStarting('');
    }
  }

  async function storeOffers() {
    if (offers.some((o) => o.offer_text.trim().length < 3)) {
      toast.error('كل عرض لازم يتكتب');
      return;
    }
    setSavingOffers(true);
    try {
      await saveOffers(offers);
      toast.success('العروض اتحفظت، وهتتطبق على الدفعات الجاية');
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingOffers(false);
    }
  }

  async function toggle(m: IncubationMember) {
    const next = m.status === 'removed' ? 'active' : 'removed';
    const note =
      next === 'removed' ? window.prompt('ليه بيتشال؟ (طلب مايتكلمش، رقم غلط…)', '') : null;
    if (next === 'removed' && note === null) return;
    setBusyId(m.id);
    try {
      await setMemberStatus(m.id, next, note);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId('');
    }
  }

  if (loading && !data)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="animate-spin" />
      </div>
    );
  if (error && !data)
    return (
      <Panel>
        <div className="text-sm font-bold text-[var(--dawaa-status-danger-text)]">{error}</div>
        <button className="btn-secondary mt-2" onClick={() => void load()}>
          إعادة المحاولة
        </button>
      </Panel>
    );
  if (!data) return null;

  const members = data.members.filter(
    (m) => (!branch || m.branch === branch) && (!arm || m.arm === arm)
  );

  const allStarted = BRANCHES.every((b) => started.has(b));
  const shown = members.slice(0, limit);

  return (
    <div className="space-y-4" dir="rtl">
      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <Sprout size={18} className="text-[var(--dawaa-theme-primary)]" />
          <h2 className="text-lg font-black">حضانة العملاء</h2>
          <button
            className="btn-secondary mr-auto px-3 py-1.5"
            onClick={() => void load()}
            disabled={loading}
            aria-label="تحديث"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          </button>
        </div>
        {allStarted ? (
          <div className="mt-2 text-sm font-black text-[var(--dawaa-status-success-text)]">
            دفعة الشهر ده اتعملت للفرعين ✓
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
            <label>
              نشتغل على
              <input
                className="input-field mt-1 w-24"
                type="number"
                min={10}
                max={200}
                value={size}
                onChange={(e) => setSize(e.target.value)}
              />
            </label>
            <label>
              مجموعة ضابطة
              <input
                className="input-field mt-1 w-24"
                type="number"
                min={0}
                max={100}
                value={control}
                onChange={(e) => setControl(e.target.value)}
              />
            </label>
            {BRANCHES.map((b) =>
              started.has(b) ? (
                <span
                  key={b}
                  className="rounded-lg bg-[var(--dawaa-status-success-bg)] px-3 py-2 text-xs font-black text-[var(--dawaa-status-success-text)]"
                >
                  دفعة {b} اتعملت
                </span>
              ) : (
                <button
                  key={b}
                  className="btn-primary inline-flex items-center gap-1"
                  disabled={!!starting}
                  onClick={() => void start(b)}
                >
                  {starting === b ? <Loader2 size={16} className="animate-spin" /> : null}
                  ابدأ دفعة {b}
                </button>
              )
            )}
          </div>
        )}
        <CsHint className="mt-2">
          كل شهر كل فرع بياخد دفعة من العملاء اللي بيقلّوا أو بطّلوا (فئة A و B). نشتغل على أغلبهم ٣
          شهور بعرض يناسب هو بيشتري إيه، وجزء بنسيبه من غير تواصل (مجموعة ضابطة) عشان نعرف الفرق
          الحقيقي اللي عملته المكالمات. بيتختاروا: ٤٠٪ غايبين من ٢ لـ ٤ شهور، ٣٥٪ بيقلّوا، و٢٥٪
          بطّلوا من أقل من سنة، الأعلى قيمة الأول. مكالماتهم بتنزل في الشيت (لحد ١٠ في اليوم لكل
          فرع): العرض أول مرة، وبعد ٣٠ و٦٠ يوم لو لسه مااشتراش. العميل المهم بيروح لمسئولة خدمة
          العملاء.
        </CsHint>
      </Panel>

      {months.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {months.flatMap((month) =>
            BRANCHES.map((b) => {
              const inc = data.cohorts.find(
                (c) => c.cohort_month === month && c.branch === b && c.arm === 'incubate'
              );
              const ctl = data.cohorts.find(
                (c) => c.cohort_month === month && c.branch === b && c.arm === 'control'
              );
              if (!inc && !ctl) return null;
              const lift = cohortLift(inc, ctl);
              const day = inc?.days_in ?? ctl?.days_in ?? 0;
              return (
                <Panel key={`${month}-${b}`}>
                  <div className="flex items-baseline gap-2">
                    <span className="text-base font-black">{b}</span>
                    <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                      دفعة {month.slice(0, 7)}
                    </span>
                    <span className="mr-auto text-xs font-black">يوم {n(day)} من ٩٠</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--dawaa-theme-surface-2)]">
                    <div
                      className="h-full rounded-full bg-[var(--dawaa-theme-primary)]"
                      style={{ width: `${Math.min(100, Math.round((day / 90) * 100))}%` }}
                    />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {(
                      [
                        ['اشتغلنا عليهم', inc],
                        ['الضابطة (مابنكلمهاش)', ctl],
                      ] as const
                    ).map(([label, c]) => (
                      <div
                        key={label}
                        className="rounded-xl bg-[var(--dawaa-theme-surface-2)] p-3 text-center"
                      >
                        <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
                          {label}
                        </div>
                        <div className="mt-1 text-2xl font-black">
                          {pct(c && c.members ? c.returned / c.members : null)}
                        </div>
                        <div className="text-xs font-bold">
                          رجع {n(c?.returned ?? 0)} من {n(c?.members ?? 0)}
                        </div>
                        <div className="mt-1 text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
                          متوسط ٣٠ يوم {n(c?.spend_30 ?? 0)} ج · ٩٠ يوم {n(c?.spend_90 ?? 0)} ج
                        </div>
                      </div>
                    ))}
                  </div>
                  {inc ? (
                    <div className="mt-2 text-xs font-bold">
                      اتكلمنا مع {n(inc.reached)} من {n(inc.members)}
                      {lift.extraReturned != null
                        ? ` · رجّعنا ${n(Math.max(0, lift.extraReturned))} زيادة عن الضابطة`
                        : ''}
                      <span className="block text-[var(--dawaa-theme-muted)]">
                        شهرهم العادي قبل ما يقلّوا {n(inc.baseline_month)} ج
                      </span>
                    </div>
                  ) : null}
                </Panel>
              );
            })
          )}
          {data.reasons.length ? (
            <div className="text-xs font-bold lg:col-span-2">
              <span className="font-black">ليه قلّوا أو بطّلوا (من المكالمات): </span>
              {data.reasons
                .map(
                  (r) =>
                    `${choiceLabel(REASON_CHOICES, r.leave_reason) ?? r.leave_reason} ${n(r.n)}`
                )
                .join(' · ')}
            </div>
          ) : null}
        </div>
      ) : null}

      <CsFold title="العروض حسب نوع العميل" meta={`${n(offers.length)} أنواع`}>
        <CsHint className="mb-2">
          النوع بيتحدد من اللي اشتراه في السنة: علاج بيتكرر، أدوات أطفال، تجميل… العرض بيتكتب للعميل
          في مكالمته، والفرع بيطبقه على الفاتورة. التعديل بيمشي على الدفعات الجاية.
        </CsHint>
        <div className="space-y-2">
          {offers.map((o, i) => (
            <div
              key={o.segment}
              className="grid gap-2 rounded-lg border border-[var(--dawaa-theme-border)] p-2 text-sm sm:grid-cols-[10rem_1fr_6rem_8rem]"
            >
              <span className="font-black">{SEGMENT_LABELS[o.segment] ?? o.title}</span>
              <input
                className="input-field"
                value={o.offer_text}
                maxLength={300}
                onChange={(e) =>
                  setOffers(
                    offers.map((x, j) => (j === i ? { ...x, offer_text: e.target.value } : x))
                  )
                }
              />
              <label className="inline-flex items-center gap-1 text-xs">
                خصم ٪
                <input
                  className="input-field w-16 py-1"
                  type="number"
                  min={0}
                  max={50}
                  value={o.discount_pct}
                  onChange={(e) =>
                    setOffers(
                      offers.map((x, j) =>
                        j === i ? { ...x, discount_pct: Number(e.target.value) } : x
                      )
                    )
                  }
                />
              </label>
              <label className="inline-flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={o.free_delivery}
                  onChange={(e) =>
                    setOffers(
                      offers.map((x, j) =>
                        j === i ? { ...x, free_delivery: e.target.checked } : x
                      )
                    )
                  }
                />
                توصيل مجاني
              </label>
            </div>
          ))}
        </div>
        <button
          className="btn-primary mt-3 inline-flex items-center gap-1"
          disabled={savingOffers}
          onClick={() => void storeOffers()}
        >
          {savingOffers ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} احفظ
          العروض
        </button>
      </CsFold>

      {data.members.length ? (
        <Panel>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-black">
              عملاء دفعة {data.members[0].cohort_month.slice(0, 7)}
            </h3>
            <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
              {n(members.length)} عميل · بيتحدّث كل ليلة
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <select
              className="input-field w-auto py-1.5"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
            >
              <option value="">الفرعين</option>
              {BRANCHES.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
            <select
              className="input-field w-auto py-1.5"
              value={arm}
              onChange={(e) => setArm(e.target.value as typeof arm)}
            >
              <option value="incubate">اللي بنشتغل عليهم</option>
              <option value="control">المجموعة الضابطة</option>
              <option value="">الكل</option>
            </select>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-2">
            {shown.map((m) => (
              <MemberCard key={m.id} m={m} busy={busyId === m.id} onToggle={() => void toggle(m)} />
            ))}
          </div>
          {members.length > shown.length ? (
            <button className="btn-secondary mt-3 w-full" onClick={() => setLimit(limit + 30)}>
              اعرض كمان ({n(members.length - shown.length)} فاضلين)
            </button>
          ) : null}
        </Panel>
      ) : null}
    </div>
  );
}

const chip = 'rounded-full bg-[var(--dawaa-theme-surface-2)] px-2 py-0.5 text-[11px] font-black';

/** عميل واحد في الدفعة: مين، دخل إزاي، عرضه، المكالمات، ورجع ولا لأ. */
function MemberCard({
  m,
  busy,
  onToggle,
}: {
  m: IncubationMember;
  busy: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className={`min-w-0 rounded-xl border p-3 text-xs font-bold ${
        m.first_buy_after
          ? 'border-[var(--dawaa-status-success-border)]'
          : 'border-[var(--dawaa-theme-border)]'
      } ${m.status === 'removed' ? 'opacity-50' : ''}`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-black">{m.name ?? m.code}</div>
          <div className="text-[var(--dawaa-theme-muted)]">
            {m.code} · {m.branch.replace('فرع ', '')} · شهره العادي {n(m.baseline_month)} ج
          </div>
        </div>
        <span className={chip}>فئة {m.tier}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        <span className={chip}>{STAGE_LABELS[m.entry_stage] ?? m.entry_stage}</span>
        <span className={chip}>{SEGMENT_LABELS[m.segment] ?? m.segment}</span>
      </div>
      <div className="mt-2">
        {m.arm === 'incubate' ? (
          m.offer_text
        ) : (
          <span className="text-[var(--dawaa-theme-muted)]">ضابطة: مابنكلمهوش</span>
        )}
      </div>
      {m.top_items ? (
        <div className="mt-1 truncate text-[var(--dawaa-theme-muted)]" title={m.top_items}>
          كان بياخد: {m.top_items}
        </div>
      ) : null}
      {m.leave_reason || m.leave_note ? (
        <div className="mt-1">
          {m.leave_reason
            ? `السبب: ${choiceLabel(REASON_CHOICES, m.leave_reason) ?? m.leave_reason}`
            : ''}
          {m.leave_note ? ` · ${m.leave_note}` : ''}
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--dawaa-theme-border)] pt-2">
        {m.arm === 'incubate' ? (
          <span>
            {n(m.answered_calls)} رد من {n(m.attempts)} محاولة
          </span>
        ) : null}
        {m.first_buy_after ? (
          <span className="text-[var(--dawaa-status-success-text)]">
            رجع {m.first_buy_after.slice(5).split('-').reverse().join('/')} · {n(m.visits_after)}{' '}
            مرة · {n(m.spend_90)} ج
          </span>
        ) : (
          <span className="text-[var(--dawaa-theme-muted)]">لسه مارجعش</span>
        )}
        <span className="mr-auto">{STATUS_LABELS[m.status]}</span>
        {m.status === 'active' || m.status === 'removed' ? (
          <button className="underline opacity-70" disabled={busy} onClick={onToggle}>
            {m.status === 'removed' ? 'رجّعه' : 'شيله'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
