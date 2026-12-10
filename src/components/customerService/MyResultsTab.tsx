import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, RefreshCw } from 'lucide-react';
import { MiniBox, Panel } from '@/components/dashboard/DashboardPrimitives';
import {
  compareToUsual,
  loadMyResults,
  todayProgress,
  type Baseline,
  type ImpactGroup,
  type MemberResult,
  type MyResults,
} from '@/lib/customerServiceTasks/results';

// «نتيجتي» (صاحب الصيدلية 2026-12-10): كل واحدة تشوف نتيجة شغلها بجد عشان تتشجع:
// النهارده، مين رجع اشترى بعد مكالمتها قصاد اللي ماحدش كلمه، والشغل اللي مش باين (المشتريات والتحويلات).

const n = (v: number) => Math.round(v || 0).toLocaleString('en-US');
const pct = (v: number) => `${Math.round(v * 100)}٪`;
const dm = (iso: string) => {
  const [, m, d] = iso.split('-');
  return `${Number(d)}/${Number(m)}`;
};

function Impact({
  title,
  who,
  group,
  base,
}: {
  title: string;
  who: string;
  group?: ImpactGroup;
  base?: Baseline;
}) {
  const g = group ?? { reached: 0, back: 0, value: 0, matured: 0, matured_back: 0, rate: null };
  const c = compareToUsual(group, base);
  return (
    <div className="rounded-2xl border border-[var(--dawaa-status-success-border)] bg-[var(--dawaa-status-success-bg)] p-4">
      <p className="text-xs font-black text-[var(--dawaa-theme-text)]">{title}</p>
      <p className="mt-2 text-2xl font-black text-[var(--dawaa-theme-heading)]">
        {n(g.back)} <span className="text-sm font-bold opacity-70">من {n(g.reached)} {who}</span>
      </p>
      {g.value > 0 ? <p className="text-sm font-bold">اشتروا بـ {n(g.value)} ج في أسبوعين</p> : null}
      <p className="mt-1 text-xs font-bold opacity-80">
        {c.kind === 'wait'
          ? 'المقارنة بالعادي بتبان بعد أسبوع من المكالمات.'
          : c.kind === 'better'
            ? `أحسن من العادي: ${pct(c.mine)} رجعوا بعد مكالمتك، و${pct(c.usual)} بس من اللي ماحدش كلمهم.`
            : c.kind === 'same'
              ? `قريب من العادي (${pct(c.mine)} قصاد ${pct(c.usual)}). الكلام عن العرض أو الصنف اللي بيحتاجه هو اللي بيفرق.`
              : `أقل من العادي (${pct(c.mine)} قصاد ${pct(c.usual)}). راجعي مع د علياء الكلام في المكالمة.`}
      </p>
    </div>
  );
}

function MemberCard({ m, data, self }: { m: MemberResult; data: MyResults; self: boolean }) {
  const t = m.today;
  const progress = todayProgress(t);
  return (
    <Panel className="space-y-3 p-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-base font-black">{self ? 'نتيجتك' : m.name}</h3>
        <span className="text-xs font-bold opacity-70">من {dm(data.cycle_start)} لحد النهارده</span>
      </div>

      <div className="rounded-2xl border border-[var(--dawaa-theme-accent-border)] p-3">
        <div className="flex flex-wrap justify-between gap-2 text-sm font-bold">
          <span>
            النهارده: ردّوا {n(t.answered)} · محاولات {n(t.attempts)}
          </span>
          <span className="opacity-70">
            {t.tasks ? `فاضل ${n(t.left)} من ${n(t.tasks)}` : 'المهام لسه ماتجهزتش'}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--dawaa-theme-accent-soft)]">
          <div
            className="h-full rounded-full bg-[var(--dawaa-theme-primary-strong)]"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Impact
          title="عملاء جداد رجعوا اشتروا تاني بعد مكالمتك"
          who="رديتي عليهم"
          group={m.impact.new}
          base={data.baseline.new}
        />
        <Impact
          title="عملاء الحضانة واللي اختفوا رجعوا اشتروا"
          who="رديتي عليهم"
          group={m.impact.back}
          base={data.baseline.back}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <MiniBox label="مكالمات حد رد فيها" value={n(m.work.answered)} />
        <MiniBox label="حالات دكاترة خلصت" value={n(m.work.doctor_cases)} tone="blue" />
        <MiniBox label="فواتير مشتريات راجعتيها" value={n(m.purchases_checked)} tone="amber" />
        <MiniBox label="تحويلات راجعتيها" value={n(m.transfers_checked)} tone="amber" />
        <MiniBox label="أيام رفعتي فيها الشيت" value={n(m.work.days)} tone="green" />
      </div>
    </Panel>
  );
}

export default function MyResultsTab({ onCompetition }: { onCompetition?: () => void }) {
  const [data, setData] = useState<MyResults | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setError('');
      setData(await loadMyResults());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error)
    return (
      <Panel className="p-4 text-sm font-bold text-[var(--dawaa-status-danger-text)]">
        {error}{' '}
        <button type="button" className="btn-secondary mr-2" onClick={() => void load()}>
          جرّب تاني
        </button>
      </Panel>
    );
  if (!data)
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="animate-spin" />
      </div>
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-bold opacity-80">
          المهم مش عدد الرسايل: المكالمة اللي حد بيرد فيها هي اللي بترجّع العميل. أقصى {n(data.daily_max)} مهمة في
          اليوم بالأهم الأول.
        </p>
        <div className="mr-auto flex gap-2">
          {onCompetition && !data.all ? (
            <button type="button" className="btn-secondary" onClick={onCompetition}>
              ترتيبك في المسابقة
            </button>
          ) : null}
          {!data.all ? (
            <Link to="/points" className="btn-secondary">
              نقاطي وحافزي
            </Link>
          ) : null}
          <button type="button" className="btn-secondary" onClick={() => void load()} aria-label="تحديث">
            <RefreshCw size={16} />
          </button>
        </div>
      </div>
      {data.members.length ? (
        data.members.map((m) => (
          <MemberCard key={m.staff_account_id} m={m} data={data} self={m.staff_account_id === data.me} />
        ))
      ) : (
        <Panel className="p-4 text-sm opacity-70">مفيش حد في الفريق لسه.</Panel>
      )}
    </div>
  );
}
