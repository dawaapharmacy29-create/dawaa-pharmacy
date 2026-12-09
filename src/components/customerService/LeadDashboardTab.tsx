import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, LayoutDashboard, Loader2, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import CsHint from '@/components/customerService/CsHint';
import { DailyReportPanel } from '@/components/customerService/OwnerNotesPanel';
import {
  branchDays,
  deadDays,
  incubationRows,
  loadDashboard,
  pct,
  personFlags,
  type DashboardData,
  type DayCell,
  type IncubationGroup,
} from '@/lib/customerServiceTasks/dashboard';

// تبويب «لوحة الفريق» لمسئولة خدمة العملاء: في شاشة واحدة مين خلّص شيته ومين لأ، والأيام اللي فرع ماتكلمش فيها حد،
// والحضانة (اللي هي كلمتهم قصاد الفريق قصاد الضابطة)، وطلبات العملاء، وشغلها هي. الأرقام من أول الدورة (٢٦).

const BRANCHES = ['فرع شكري', 'فرع الشامي'] as const;
const n = (v: number) => Math.round(v).toLocaleString('ar-EG');
const p = (v: number | null) => (v == null ? '—' : `${n(v)}٪`);
const shortDay = (d: string) => d.slice(5).split('-').reverse().join('/');
const muted = 'text-[var(--dawaa-theme-muted)]';
const GROUP_LABEL: Record<IncubationGroup, string> = {
  lead: 'انتي كلمتيهم',
  team: 'الفريق كلمهم',
  not_reached: 'لسه محدش وصلّهم',
  control: 'الضابطة (مابنكلمهاش)',
};
const tone = (v: number | null, good: number, ok: number) =>
  v == null
    ? muted
    : v >= good
      ? 'text-[var(--dawaa-status-success-text)]'
      : v >= ok
        ? 'text-[var(--dawaa-status-warning-text)]'
        : 'text-[var(--dawaa-status-danger-text)]';

export default function LeadDashboardTab() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [range, setRange] = useState<{ from: string | null; to: string | null }>({
    from: null,
    to: null,
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError('');
      setData(await loadDashboard(range.from, range.to));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [range]);
  useEffect(() => {
    void load();
  }, [load]);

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

  const team = data.people.filter((x) => !x.is_lead);
  const sum = (k: 'tasks' | 'done' | 'reached' | 'bought_after') =>
    team.reduce((s, x) => s + x[k], 0);
  const stuck = data.requests.reduce((s, r) => s + r.stuck, 0);

  return (
    <div className="space-y-4">
      {/* ملاحظات المالك اتخبت 2026-12-08 بطلبه (ماحدش استخدمها)؛ OwnerNotesPanel لسه موجودة. */}
      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <LayoutDashboard size={18} className="text-[var(--dawaa-theme-primary)]" />
          <h2 className="text-lg font-black">لوحة الفريق</h2>
          <span className={`text-xs font-bold ${muted}`}>
            من {shortDay(data.from)} لـ {shortDay(data.to)}
          </span>
          <div className="mr-auto flex flex-wrap items-center gap-2">
            <input
              type="date"
              className="input h-9 w-36 text-xs"
              value={data.from}
              max={data.to}
              onChange={(e) => e.target.value && setRange({ from: e.target.value, to: data.to })}
              aria-label="من يوم"
            />
            <input
              type="date"
              className="input h-9 w-36 text-xs"
              value={data.to}
              min={data.from}
              max={data.today}
              onChange={(e) => e.target.value && setRange({ from: data.from, to: e.target.value })}
              aria-label="لحد يوم"
            />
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
          «خلّصت» = المهمة اتسجلت نتيجتها. «رد» = العميل رد فعلًا. «اشترى بعدها» = العميل جه اشترى
          من نفس الفرع في الأسبوع اللي بعد المكالمة. الجودة متوسط درجات العينة اللي انتي قيّمتيها.
          الأيام الحمرا = فرع كان عنده مهام ومحدش خلّص ولا واحدة. الفترة من أول الدورة (يوم ٢٦)
          وتقدري تغيريها لحد شهرين.
        </CsHint>

        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-5">
          <Stat
            label="الفريق خلّص"
            value={p(pct(sum('done'), sum('tasks')))}
            sub={`${n(sum('done'))} من ${n(sum('tasks'))}`}
          />
          <Stat
            label="ردوا"
            value={p(pct(sum('reached'), sum('done')))}
            sub={`${n(sum('reached'))} عميل`}
          />
          <Stat
            label="اشتروا بعد المكالمة"
            value={n(sum('bought_after'))}
            sub={p(pct(sum('bought_after'), sum('done')))}
          />
          <Stat
            label="متابعات جروب من غير عميل"
            value={n(data.followups.stranded)}
            sub={`من ${n(data.followups.total)}`}
            warn={data.followups.stranded > 0}
            to="/customer-service-tasks?tab=route"
          />
          <Stat
            label="طلبات واقفة +٣ أيام"
            value={n(stuck)}
            sub="من غير سبب"
            warn={stuck > 0}
            to="/customer-service-tasks?tab=route"
          />
        </div>
      </Panel>

      <PeopleTable data={data} />
      <DaysStrip data={data} />

      {/* الباقي مقفول لحد ما تفتحه (2026-12-08): الصفحة كانت ٧ أجزاء ورا بعض. */}
      <details className="group space-y-4">
        <summary className="dawaa-card cursor-pointer select-none p-3 text-sm font-black">
          تفاصيل أكتر: الدكاترة من غير كود، الحضانة، الطلبات، شغلك، تقرير امبارح
        </summary>
        <div className="mt-4 space-y-4">
          <DoctorCodesPanel data={data} />
          <Incubation data={data} />
          <div className="grid gap-4 md:grid-cols-2">
            <Requests data={data} />
            <LeadWork data={data} />
          </div>
          <DailyReportPanel />
        </div>
      </details>
      <MorePages />
    </div>
  );
}

// الصفحات اللي اتشالت من تبويباتها (مش اتمسحت): وقت الحاجة بس.
const MORE_PAGES: Array<[string, string]> = [
  ['/customer-service-tasks?tab=team', 'إعدادات الفريق والتوزيع'],
  ['/customer-service-tasks?tab=incubation', 'الحضانة بالتفصيل'],
  ['/customer-service-tasks?tab=groups', 'ملفات الجروبات وحالة الطلبات'],
  ['/customer-service-tasks?tab=conversations', 'محادثات العملاء'],
  ['/customer-service-tasks?tab=competition', 'المسابقة والكريديت'],
  ['/customer-service-report', 'تقرير خدمة العملاء'],
];
function MorePages() {
  return (
    <Panel>
      <details>
        <summary className={`cursor-pointer text-sm font-black ${muted}`}>صفحات تانية</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          {MORE_PAGES.map(([to, label]) => (
            <Link key={to} to={to} className="btn-secondary rounded-full px-3 py-1 text-xs">
              {label}
            </Link>
          ))}
        </div>
      </details>
    </Panel>
  );
}

function Stat({
  label,
  value,
  sub,
  warn,
  to,
}: {
  label: string;
  value: string;
  sub?: string;
  warn?: boolean;
  to?: string;
}) {
  const body = (
    <>
      <div className={`text-[11px] font-black ${muted}`}>{label}</div>
      <div
        className={`text-xl font-black ${warn ? 'text-[var(--dawaa-status-danger-text)]' : 'text-[var(--dawaa-theme-heading)]'}`}
      >
        {value}
      </div>
      {sub && <div className={`text-[11px] font-bold ${muted}`}>{sub}</div>}
    </>
  );
  const cls =
    'block rounded-2xl border border-[var(--dawaa-theme-border)] bg-[var(--dawaa-theme-surface-2)] p-3';
  return to ? (
    <Link to={to} className={`${cls} hover:border-[var(--dawaa-theme-primary)]`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function PeopleTable({ data }: { data: DashboardData }) {
  return (
    <Panel>
      <h3 className="text-base font-black">كل واحدة في الفريق</h3>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className={`text-right text-[11px] font-black ${muted}`}>
              <th className="p-2">الاسم</th>
              <th className="p-2">خلّصت</th>
              <th className="p-2">ردوا</th>
              <th className="p-2">اشتروا بعدها</th>
              <th className="p-2">حالات الدكاترة</th>
              <th className="p-2">الحضانة (ردوا)</th>
              <th className="p-2">اللي وجّهتيه ليها</th>
              <th className="p-2">الجودة</th>
              <th className="p-2">أيام شغل</th>
            </tr>
          </thead>
          <tbody>
            {/* سطر المسئولة اتشال: نصيبها من الشيت راح للفريق (#950)، فكان بيبان «٠ من ٣٥» من مهام قديمة.
                شغلها في «شغلك انتي» تحت. */}
            {data.people
              .filter((x) => !x.is_lead)
              .map((x) => {
                const done = pct(x.done, x.tasks);
                const flags = personFlags(x);
                return (
                  <tr
                    key={x.staff_account_id}
                    className="border-t border-[var(--dawaa-theme-border)] align-top"
                  >
                    <td className="p-2">
                      <div className="font-black">
                        {x.name}
                        {x.is_lead && <span className={`mr-1 text-[11px] ${muted}`}>(انتي)</span>}
                        {!x.active && (
                          <span className="mr-1 rounded-full bg-[var(--dawaa-theme-surface-2)] px-2 py-0.5 text-[11px] font-black">
                            سابت الشغل
                          </span>
                        )}
                      </div>
                      {flags.map((f) => (
                        <div
                          key={f.text}
                          className={`mt-0.5 flex items-center gap-1 text-[11px] font-bold ${f.tone === 'danger' ? 'text-[var(--dawaa-status-danger-text)]' : 'text-[var(--dawaa-status-warning-text)]'}`}
                        >
                          <AlertTriangle size={12} />
                          {f.text}
                        </div>
                      ))}
                    </td>
                    <td className="p-2">
                      <div className={`font-black ${x.is_lead ? '' : tone(done, 80, 50)}`}>
                        {p(done)}
                      </div>
                      <div className={`text-[11px] ${muted}`}>
                        {n(x.done)} من {n(x.tasks)}
                      </div>
                      <Bar value={done} />
                    </td>
                    <td className="p-2">
                      <div className="font-black">{p(pct(x.reached, x.done))}</div>
                      <div className={`text-[11px] ${muted}`}>{n(x.reached)}</div>
                    </td>
                    <td className="p-2 font-black">{n(x.bought_after)}</td>
                    <td className="p-2">
                      {x.doctor_tasks ? (
                        `${n(x.doctor_done)} من ${n(x.doctor_tasks)}`
                      ) : (
                        <span className={muted}>—</span>
                      )}
                    </td>
                    <td className="p-2">
                      {x.inc_tasks ? (
                        <>
                          {n(x.inc_done)} من {n(x.inc_tasks)}
                          <div className={`text-[11px] ${muted}`}>ردوا {n(x.inc_reached)}</div>
                        </>
                      ) : (
                        <span className={muted}>—</span>
                      )}
                    </td>
                    <td className="p-2">
                      {x.routed ? (
                        `${n(x.routed_done)} من ${n(x.routed)}`
                      ) : (
                        <span className={muted}>—</span>
                      )}
                    </td>
                    <td className="p-2">
                      <div className={`font-black ${tone(x.quality, 80, 60)}`}>
                        {x.quality == null ? '—' : n(x.quality)}
                      </div>
                      {x.quality_n > 0 && (
                        <div className={`text-[11px] ${muted}`}>{n(x.quality_n)} متقيّمة</div>
                      )}
                    </td>
                    <td className="p-2">{n(x.days_worked)}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Bar({ value }: { value: number | null }) {
  return (
    <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-[var(--dawaa-theme-surface-2)]">
      <div
        className="h-full rounded-full bg-[var(--dawaa-theme-primary)]"
        style={{ width: `${Math.min(100, value ?? 0)}%` }}
      />
    </div>
  );
}

function cellClass(c: DayCell, today: string): string {
  // Today is not over: no red for it yet.
  if (c.tasks === 0 || (c.day === today && c.done === 0))
    return 'border-dashed border-[var(--dawaa-theme-border)] text-[var(--dawaa-theme-muted)]';
  if (c.done === 0)
    return 'border-[var(--dawaa-status-danger-border)] bg-[var(--dawaa-status-danger-bg)] text-[var(--dawaa-status-danger-text)]';
  if ((c.rate ?? 0) < 50)
    return 'border-[var(--dawaa-status-warning-border)] bg-[var(--dawaa-status-warning-bg)] text-[var(--dawaa-status-warning-text)]';
  return 'border-[var(--dawaa-status-success-border)] bg-[var(--dawaa-status-success-bg)] text-[var(--dawaa-status-success-text)]';
}

function DaysStrip({ data }: { data: DashboardData }) {
  const rows = BRANCHES.map((b) => ({
    branch: b,
    cells: branchDays(data.days, b, data.from, data.to),
  }));
  const dead = rows.flatMap((r) =>
    deadDays(r.cells, data.today).map((c) => ({ branch: r.branch, day: c.day }))
  );
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-black">يوم بيوم</h3>
        <span className={`text-[11px] font-bold ${muted}`}>
          الرقم = اللي اتخلّص من مهام اليوم (من غير مهامك انتي)
        </span>
      </div>
      {dead.length > 0 && (
        <div className="mt-2 rounded-xl border border-[var(--dawaa-status-danger-border)] bg-[var(--dawaa-status-danger-bg)] p-2 text-xs font-bold text-[var(--dawaa-status-danger-text)]">
          أيام كان فيها مهام ومحدش خلّص ولا واحدة:{' '}
          {dead.map((d) => `${d.branch.replace('فرع ', '')} ${shortDay(d.day)}`).join('، ')}
        </div>
      )}
      <div className="mt-2 space-y-2">
        {rows.map((r) => (
          <div key={r.branch} className="flex items-center gap-2">
            <div className="w-14 shrink-0 text-xs font-black">{r.branch.replace('فرع ', '')}</div>
            <div className="flex flex-1 gap-1 overflow-x-auto pb-1">
              {r.cells.map((c) => (
                <div
                  key={c.day}
                  title={`${shortDay(c.day)}: ${c.tasks ? `${c.done} من ${c.tasks}` : 'مفيش مهام'}`}
                  className={`flex h-11 w-10 shrink-0 flex-col items-center justify-center rounded-lg border text-[10px] font-black ${cellClass(c, data.today)} ${c.friday ? 'opacity-60' : ''}`}
                >
                  <span className="font-bold opacity-80">{shortDay(c.day)}</span>
                  <span>{c.tasks ? n(c.done) : '—'}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className={`mt-2 flex flex-wrap gap-3 text-[11px] font-bold ${muted}`}>
        <span className="text-[var(--dawaa-status-success-text)]">■ نص المهام أو أكتر</span>
        <span className="text-[var(--dawaa-status-warning-text)]">■ أقل من النص</span>
        <span className="text-[var(--dawaa-status-danger-text)]">■ ولا واحدة</span>
        <span>▢ مفيش مهام</span>
      </div>
    </Panel>
  );
}

function Incubation({ data }: { data: DashboardData }) {
  const [branch, setBranch] = useState<string>('');
  const rows = useMemo(() => incubationRows(data.incubation, branch || null), [data, branch]);
  const calls = (who: 'lead' | 'team') => data.incubation_calls.find((c) => c.who === who);
  const control = rows.find((r) => r.group === 'control');
  if (!data.incubation.length) return null;
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-black">الحضانة: رجعوا يشتروا؟</h3>
        <div className="mr-auto flex gap-1">
          {['', ...BRANCHES].map((b) => (
            <button
              key={b || 'all'}
              className={`${branch === b ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
              onClick={() => setBranch(b)}
            >
              {b ? b.replace('فرع ', '') : 'الكل'}
            </button>
          ))}
        </div>
      </div>
      <CsHint className="mt-1">
        العملاء الجداد اتقسموا: جزء بنكلمه وجزء «ضابطة» مابنكلمهوش خالص. لو اللي اتكلموا رجعوا
        يشتروا أكتر من الضابطة يبقى الكلام بيفرق. «رجعوا» = اشتروا مرة على الأقل بعد ما دخلوا
        الحضانة.
      </CsHint>
      <div className="mt-3 space-y-2">
        {rows.map((r) => (
          <div key={r.group} className="grid grid-cols-[9rem_1fr_6rem] items-center gap-2 text-sm">
            <div className="font-black">{GROUP_LABEL[r.group]}</div>
            <div className="h-3 overflow-hidden rounded-full bg-[var(--dawaa-theme-surface-2)]">
              <div
                className={`h-full rounded-full ${r.group === 'control' ? 'bg-[var(--dawaa-theme-muted)]' : 'bg-[var(--dawaa-theme-primary)]'}`}
                style={{ width: `${r.rate ?? 0}%` }}
              />
            </div>
            <div className="text-xs font-bold">
              {p(r.rate)}{' '}
              <span className={muted}>
                ({n(r.returned)} من {n(r.members)})
              </span>
            </div>
          </div>
        ))}
      </div>
      {control && control.members > 0 && (
        <div className={`mt-2 text-[11px] font-bold ${muted}`}>
          الأرقام لسه بدري: أول نتيجة تتقري حوالي ٤/١ لما الدفعة الأولى تخلص.
        </div>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-bold">
        {(['lead', 'team'] as const).map((who) => {
          const c = calls(who);
          return (
            <div key={who} className="rounded-xl bg-[var(--dawaa-theme-surface-2)] p-2">
              <div className="font-black">
                {who === 'lead' ? 'مكالماتك انتي' : 'مكالمات الفريق'}
              </div>
              {c ? (
                <div className={muted}>
                  {n(c.done)} اتعملت من {n(c.tasks)} · ردوا {n(c.reached)}
                </div>
              ) : (
                <div className={muted}>لسه مفيش</div>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

// القاعدة: كود العميل أو رقمه في أول سطر من أي رسالة في الجروبين. الرسالة اللي من غيره محدش بيكلم عميلها.
function DoctorCodesPanel({ data }: { data: DashboardData }) {
  const rows = data.doctor_codes;
  if (!rows.length) return null;
  const total = rows.reduce((s, r) => s + r.total, 0);
  const noCode = rows.reduce((s, r) => s + r.no_code, 0);
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-black">رسايل الجروبات من غير كود عميل</h3>
        <span
          className={`text-xs font-bold ${noCode ? 'text-[var(--dawaa-status-danger-text)]' : muted}`}
        >
          {n(noCode)} من {n(total)} رسالة
        </span>
      </div>
      <CsHint className="mt-1">
        القاعدة: الدكتور يكتب كود العميل أو رقمه في أول سطر من أي رسالة في جروب الطلبات أو
        المتابعات. الرسالة اللي من غيره مابتبقاش مهمة ومحدش بيكلم العميل، والدكتور مابياخدش عليها
        كريديت. الاسم زي ما هو في الواتساب لو البرنامج ماعرفش الدكتور.
      </CsHint>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className={`text-right text-[11px] font-black ${muted}`}>
              <th className="p-1.5">الدكتور</th>
              <th className="p-1.5">الفرع</th>
              <th className="p-1.5">رسايل</th>
              <th className="p-1.5">من غير كود</th>
              <th className="p-1.5">بكود</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const withCode = pct(r.total - r.no_code, r.total);
              return (
                <tr
                  key={`${r.branch}:${r.doctor}`}
                  className="border-t border-[var(--dawaa-theme-border)]"
                >
                  <td className="p-1.5 font-black">{r.doctor}</td>
                  <td className="p-1.5">{r.branch.replace('فرع ', '')}</td>
                  <td className="p-1.5">
                    {n(r.total)}
                    <span className={`mr-1 text-[11px] ${muted}`}>
                      ({n(r.followups)} متابعة · {n(r.requests)} طلب)
                    </span>
                  </td>
                  <td
                    className={`p-1.5 font-black ${r.no_code ? 'text-[var(--dawaa-status-danger-text)]' : ''}`}
                  >
                    {n(r.no_code)}
                  </td>
                  <td className={`p-1.5 font-black ${tone(withCode, 90, 50)}`}>{p(withCode)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Requests({ data }: { data: DashboardData }) {
  const f = data.followups;
  return (
    <Panel>
      <h3 className="text-base font-black">طلبات العملاء ومتابعات الجروب</h3>
      <table className="mt-2 w-full text-sm">
        <thead>
          <tr className={`text-right text-[11px] font-black ${muted}`}>
            <th className="p-1.5">الفرع</th>
            <th className="p-1.5">طلبات</th>
            <th className="p-1.5">اشتروا</th>
            <th className="p-1.5">اتقفلت</th>
            <th className="p-1.5">واقفة</th>
          </tr>
        </thead>
        <tbody>
          {data.requests.map((r) => (
            <tr key={r.branch} className="border-t border-[var(--dawaa-theme-border)]">
              <td className="p-1.5 font-black">{r.branch.replace('فرع ', '')}</td>
              <td className="p-1.5">{n(r.total)}</td>
              <td className="p-1.5">{n(r.bought)}</td>
              <td className="p-1.5">{n(r.closed)}</td>
              <td
                className={`p-1.5 font-black ${r.stuck ? 'text-[var(--dawaa-status-danger-text)]' : ''}`}
              >
                {n(r.stuck)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 text-xs font-bold leading-6">
        متابعات الجروب: {n(f.total)} رسالة · بقت مهمة {n(f.with_task)} · اتعملت {n(f.done)} · قلتي
        مش محتاجة {n(f.skipped)}
        {f.stranded > 0 && (
          <div className="text-[var(--dawaa-status-danger-text)]">
            {n(f.stranded)} من غير عميل ولا قرار.{' '}
            <Link to="/customer-service-tasks?tab=route" className="underline">
              وجّهيهم
            </Link>
          </div>
        )}
      </div>
    </Panel>
  );
}

function LeadWork({ data }: { data: DashboardData }) {
  const w = data.lead_work;
  const rows: Array<[string, string]> = [
    ['أيام التشيك ليست', `${n(w.checklist_days)} من ${n(w.work_days)} يوم شغل`],
    ['عينة الجودة اللي اتراجعت', `${n(w.reviewed)} من ${n(w.samples)}`],
    ['متابعات جروب وجّهتيها', n(w.routed)],
  ];
  return (
    <Panel>
      <h3 className="text-base font-black">شغلك انتي</h3>
      <div className="mt-2 space-y-1.5 text-sm">
        {rows.map(([k, v]) => (
          <div
            key={k}
            className="flex justify-between gap-2 border-b border-[var(--dawaa-theme-border)] pb-1.5"
          >
            <span className={`font-bold ${muted}`}>{k}</span>
            <span className="font-black">{v}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}
