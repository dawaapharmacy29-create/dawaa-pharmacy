import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw, Save, Sprout } from 'lucide-react';
import { toast } from 'sonner';
import { Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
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

  return (
    <div className="space-y-4" dir="rtl">
      <Panel>
        <div className="flex flex-wrap items-start gap-2">
          <SectionTitle
            icon={<Sprout size={18} />}
            title="حضانة العملاء"
            subtitle="كل شهر كل فرع بياخد دفعة من العملاء اللي بيقلّوا أو بطّلوا (فئة A و B). نشتغل على أغلبهم ٣ شهور بعرض يناسب هو بيشتري إيه، وجزء بنسيبه من غير تواصل عشان نعرف الفرق الحقيقي اللي عملته المكالمات."
          />
          <button
            className="btn-secondary mr-auto"
            onClick={() => void load()}
            disabled={loading}
            aria-label="تحديث"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          </button>
        </div>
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
                دفعة {b} للشهر ده اتعملت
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
        <p className="mt-2 text-xs opacity-70">
          بيتختاروا من ملفات العملاء: ٤٠٪ غايبين من ٢ لـ ٤ شهور، ٣٥٪ بيقلّوا، و٢٥٪ بطّلوا من أقل من
          سنة، الأعلى قيمة الأول. اللي دخل دفعة في آخر ٣ شهور مابيدخلش تاني. مكالمات الحضانة بتنزل
          في الشيت (لحد ١٠ في اليوم لكل فرع): العرض أول مرة، وبعد ٣٠ و٦٠ يوم لو لسه مااشتراش. العميل
          المهم بيروح لمسئولة خدمة العملاء.
        </p>
      </Panel>

      {months.length ? (
        <Panel>
          <SectionTitle
            title="النتيجة"
            subtitle="المجموعة الضابطة مابنكلمهاش: الفرق بينها وبين اللي اشتغلنا عليهم هو اللي عملته الحضانة فعلًا"
          />
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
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
                return (
                  <div
                    key={`${month}-${b}`}
                    className="rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs font-bold"
                  >
                    <div className="mb-2 text-sm font-black">
                      {b} · دفعة {month.slice(0, 7)} · يوم {n(inc?.days_in ?? ctl?.days_in ?? 0)} من
                      ٩٠
                    </div>
                    <table className="w-full">
                      <thead>
                        <tr className="text-right opacity-70">
                          <th className="p-1" />
                          <th className="p-1">العدد</th>
                          <th className="p-1">رجع اشترى</th>
                          <th className="p-1">رجع مرتين+</th>
                          <th className="p-1">متوسط ٣٠ يوم</th>
                          <th className="p-1">متوسط ٩٠ يوم</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[
                          ['اشتغلنا عليهم', inc],
                          ['مجموعة ضابطة', ctl],
                        ].map(([label, c]) =>
                          c && typeof c !== 'string' ? (
                            <tr
                              key={label as string}
                              className="border-t border-[var(--dawaa-theme-border)]"
                            >
                              <td className="p-1">{label as string}</td>
                              <td className="p-1">{n(c.members)}</td>
                              <td className="p-1">
                                {n(c.returned)} ({pct(c.members ? c.returned / c.members : null)})
                              </td>
                              <td className="p-1">{n(c.returned_twice)}</td>
                              <td className="p-1">{n(c.spend_30)} ج</td>
                              <td className="p-1">{n(c.spend_90)} ج</td>
                            </tr>
                          ) : null
                        )}
                      </tbody>
                    </table>
                    {inc ? (
                      <div className="mt-2 opacity-80">
                        اتكلمنا مع {n(inc.reached)} من {n(inc.members)} · شهرهم العادي قبل ما يقلّوا{' '}
                        {n(inc.baseline_month)} ج
                        {lift.extraReturned != null
                          ? ` · رجّعنا ${n(Math.max(0, lift.extraReturned))} عميل زيادة عن الضابطة`
                          : ''}
                        {lift.extraPerMember != null
                          ? ` · ${lift.extraPerMember >= 0 ? 'زيادة' : 'نقص'} ${n(Math.abs(lift.extraPerMember))} ج للعميل`
                          : ''}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
          {data.reasons.length ? (
            <div className="mt-3 text-xs font-bold">
              <span className="font-black">ليه قلّوا أو بطّلوا (من المكالمات): </span>
              {data.reasons
                .map(
                  (r) =>
                    `${choiceLabel(REASON_CHOICES, r.leave_reason) ?? r.leave_reason} ${n(r.n)}`
                )
                .join(' · ')}
            </div>
          ) : null}
        </Panel>
      ) : null}

      <Panel>
        <SectionTitle
          title="العروض حسب نوع العميل"
          subtitle="النوع بيتحدد من اللي اشتراه في السنة: علاج بيتكرر، أدوات أطفال، تجميل… العرض بيتكتب للعميل في مكالمته، والفرع بيطبقه على الفاتورة. التعديل بيمشي على الدفعات الجاية."
        />
        <div className="mt-3 space-y-2">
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
      </Panel>

      {data.members.length ? (
        <Panel>
          <div className="flex flex-wrap items-center gap-2">
            <SectionTitle
              title={`عملاء دفعة ${data.members[0].cohort_month.slice(0, 7)}`}
              subtitle="بيتحدّث كل ليلة من المبيعات ومن نتايج الشيت"
            />
            <select
              className="input-field mr-auto w-auto"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
            >
              <option value="">الفرعين</option>
              {BRANCHES.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
            <select
              className="input-field w-auto"
              value={arm}
              onChange={(e) => setArm(e.target.value as typeof arm)}
            >
              <option value="incubate">اللي بنشتغل عليهم</option>
              <option value="control">المجموعة الضابطة</option>
              <option value="">الكل</option>
            </select>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-right opacity-70">
                  <th className="p-2">العميل</th>
                  <th className="p-2">دخل وهو</th>
                  <th className="p-2">النوع والعرض</th>
                  <th className="p-2">المكالمات</th>
                  <th className="p-2">من ساعة ما دخل</th>
                  <th className="p-2">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {members.slice(0, 300).map((m) => (
                  <tr key={m.id} className="border-t border-[var(--dawaa-theme-border)] align-top">
                    <td className="p-2">
                      <span className="font-bold">{m.name ?? m.code}</span>
                      <span className="block text-xs opacity-60">
                        {m.code} · {m.branch.replace('فرع ', '')} · فئة {m.tier}
                      </span>
                    </td>
                    <td className="p-2 text-xs">
                      {STAGE_LABELS[m.entry_stage] ?? m.entry_stage}
                      <span className="block opacity-60">شهره العادي {n(m.baseline_month)} ج</span>
                    </td>
                    <td className="p-2 text-xs">
                      <span className="font-bold">{SEGMENT_LABELS[m.segment] ?? m.segment}</span>
                      {m.arm === 'incubate' ? (
                        <span className="block">{m.offer_text}</span>
                      ) : (
                        <span className="block opacity-60">ضابطة: مابنكلمهوش</span>
                      )}
                      {m.top_items ? (
                        <span className="block opacity-60">كان بياخد: {m.top_items}</span>
                      ) : null}
                    </td>
                    <td className="p-2 text-xs">
                      {m.arm === 'incubate'
                        ? `${n(m.answered_calls)} رد من ${n(m.attempts)} محاولة`
                        : '—'}
                      {m.leave_reason ? (
                        <span className="block font-bold">
                          السبب: {choiceLabel(REASON_CHOICES, m.leave_reason) ?? m.leave_reason}
                        </span>
                      ) : null}
                      {m.leave_note ? (
                        <span className="block opacity-70">{m.leave_note}</span>
                      ) : null}
                    </td>
                    <td className="p-2 text-xs">
                      {m.first_buy_after ? (
                        <span className="text-[var(--dawaa-status-success-text)]">
                          رجع يوم {m.first_buy_after} · {n(m.visits_after)} مرة · {n(m.spend_90)} ج
                        </span>
                      ) : (
                        <span className="opacity-60">لسه مارجعش</span>
                      )}
                    </td>
                    <td className="p-2 text-xs">
                      {STATUS_LABELS[m.status]}
                      {m.status === 'active' || m.status === 'removed' ? (
                        <button
                          className="mt-1 block text-[11px] font-bold underline opacity-70"
                          disabled={busyId === m.id}
                          onClick={() => void toggle(m)}
                        >
                          {m.status === 'removed' ? 'رجّعه' : 'شيله من الحضانة'}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
