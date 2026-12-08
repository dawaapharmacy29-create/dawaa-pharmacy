import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import CsHint from '@/components/customerService/CsHint';
import {
  QUALITY_DIMENSIONS,
  loadQuality,
  saveQuality,
  type QualityData,
  type QualitySample,
  type QualityScores,
} from '@/lib/customerServiceTasks/quality';
import {
  FOLLOWUP_CHOICES,
  OUTCOME_CHOICES,
  REACH_CHOICES,
  REASON_CHOICES,
  CHANNEL_CHOICES,
  choiceLabel,
  cleanCustomerName,
  sourceLabel,
} from '@/lib/customerServiceTasks/tasks';

// تبويب «مراجعة الجودة» لمسئولة خدمة العملاء: كل صبح الشيتات اترفعت ولا لأ، وعينة عشوائية ٥ من كل فرع من متابعات
// امبارح تتقيّم، ودرجة جودة كل واحدة في الفريق من أول الدورة.

const BRANCHES = ['فرع شكري', 'فرع الشامي'] as const;
const n = (v: number) => Math.round(v).toLocaleString('ar-EG');
const chip = 'rounded-full bg-[var(--dawaa-theme-surface-2)] px-2 py-0.5 text-[11px] font-black';
const shortDay = (d: string) => d.slice(5).split('-').reverse().join('/');
const dayName = (d: string) =>
  new Intl.DateTimeFormat('ar-EG', { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(`${d}T00:00:00Z`)
  );
const scoreTone = (s: number | null) =>
  s == null
    ? 'text-[var(--dawaa-theme-muted)]'
    : s >= 80
      ? 'text-[var(--dawaa-status-success-text)]'
      : s >= 60
        ? 'text-[var(--dawaa-status-warning-text)]'
        : 'text-[var(--dawaa-status-danger-text)]';

export default function QualityTab({ today }: { today: string }) {
  const [data, setData] = useState<QualityData | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [branch, setBranch] = useState<string>('');
  const [onlyPending, setOnlyPending] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError('');
      setData(await loadQuality(day));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [day]);
  useEffect(() => {
    void load();
  }, [load]);

  const samples = useMemo(
    () =>
      (data?.samples ?? []).filter(
        (s) => (!branch || s.branch === branch) && (!onlyPending || s.status === 'pending')
      ),
    [data, branch, onlyPending]
  );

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

  const all = data.samples;
  const reviewed = all.filter((s) => s.status !== 'pending').length;
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000)
    .toISOString()
    .slice(0, 10);

  const onSaved = (updated: QualitySample) => {
    setData((d) =>
      d ? { ...d, samples: d.samples.map((s) => (s.id === updated.id ? updated : s)) } : d
    );
    // Next pending one opens by itself, so the review goes one after another.
    const next = samples.find((s) => s.id !== updated.id && s.status === 'pending');
    setOpen(next?.id ?? null);
    // The team's averages are computed in the database: fetch them again quietly.
    loadQuality(data.day)
      .then((fresh) => setData((d) => (d ? { ...d, team: fresh.team } : fresh)))
      .catch(() => undefined);
  };

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <ClipboardCheck size={18} className="text-[var(--dawaa-theme-primary)]" />
          <h2 className="text-lg font-black">مراجعة الجودة</h2>
          <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
            شغل {dayName(data.day)} {shortDay(data.day)}
          </span>
          <div className="mr-auto flex items-center gap-2">
            <input
              type="date"
              className="input h-9 w-36 text-xs"
              value={data.day}
              max={yesterday}
              onChange={(e) => e.target.value && setDay(e.target.value)}
              aria-label="يوم العينة"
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
          كل يوم البرنامج بيسحب لوحده ٥ متابعات من كل فرع من اللي الفريق خلّصها في آخر يوم شغل،
          متوزعين على أنواع المتابعة (فاتورة كبيرة، عميل جديد، قلّل، اختفى…)، واللي ليها محادثة
          متصدّرة بتيجي الأول. انتي ماتختاريش، عشان العينة تبقى عادلة. قيّمي كل واحدة من ١ لـ ٥،
          واكتبي كان ممكن تبقى أحسن إزاي. لو مفيش محادثة، سيبي الرسالة والرد فاضيين وقيّمي التسجيل
          والفرصة بس. الدرجة من ١٠٠ ومتوسطها بيبان لكل واحدة في الفريق من أول الدورة (
          {shortDay(data.from)}).
        </CsHint>
        <SheetsCheck data={data} />
      </Panel>

      <TeamQuality data={data} />

      <Panel>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-black">العينة</h3>
          <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
            اتراجع {n(reviewed)} من {n(all.length)}
          </span>
          <div className="mr-auto flex flex-wrap gap-1">
            {['', ...BRANCHES].map((b) => (
              <button
                key={b || 'all'}
                className={`${branch === b ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
                onClick={() => setBranch(b)}
              >
                {b ? b.replace('فرع ', '') : 'الكل'}
              </button>
            ))}
            <button
              className={`${onlyPending ? 'btn-primary' : 'btn-secondary'} rounded-full px-3 py-1 text-xs`}
              onClick={() => setOnlyPending((v) => !v)}
            >
              المستني بس
            </button>
          </div>
        </div>
        {all.length === 0 ? (
          <p className="mt-3 text-sm font-bold text-[var(--dawaa-theme-muted)]">
            مفيش متابعات خلصانة في اليوم ده عشان تتسحب منها عينة.
          </p>
        ) : samples.length === 0 ? (
          <p className="mt-3 text-sm font-bold text-[var(--dawaa-status-success-text)]">
            {onlyPending ? 'العينة كلها اتراجعت ✓' : 'مفيش عينة للفرع ده'}
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {samples.map((s) => (
              <SampleCard
                key={s.id}
                s={s}
                open={open === s.id}
                onToggle={() => setOpen(open === s.id ? null : s.id)}
                onSaved={onSaved}
              />
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

/** Morning check: each one in the team, how much of that day's sheet she finished and uploaded. */
function SheetsCheck({ data }: { data: QualityData }) {
  return (
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
      {BRANCHES.map((b) => {
        const rows = data.sheets.filter((r) => r.branch === b);
        const tasks = rows.reduce((s, r) => s + r.tasks, 0);
        const done = rows.reduce((s, r) => s + r.done, 0);
        const bad = tasks > 0 && done === 0;
        return (
          <div
            key={b}
            className={`min-w-0 rounded-xl border p-3 text-xs font-bold ${
              bad
                ? 'border-[var(--dawaa-status-danger-border)] bg-[var(--dawaa-status-danger-bg)]'
                : 'border-[var(--dawaa-theme-border)]'
            }`}
          >
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-black">{b}</span>
              <span className="mr-auto">
                الشيت: اتعمل {n(done)} من {n(tasks)}
              </span>
            </div>
            {bad ? (
              <div className="mt-1 text-[var(--dawaa-status-danger-text)]">
                الشيت ماترفعش خالص. اسألي ليه، ووزّعي المتابعات النهارده.
              </div>
            ) : null}
            {rows.map((r) => (
              <div key={r.staff_account_id ?? '-'} className="mt-1 flex gap-2">
                <span className="truncate">{r.staff_name ?? 'من غير مسئول'}</span>
                <span
                  className={`mr-auto ${r.done === 0 ? 'text-[var(--dawaa-status-danger-text)]' : ''}`}
                >
                  {n(r.done)} من {n(r.tasks)}
                </span>
              </div>
            ))}
            {rows.length === 0 ? (
              <div className="mt-1 text-[var(--dawaa-theme-muted)]">مفيش مهام اليوم ده</div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function TeamQuality({ data }: { data: QualityData }) {
  if (!data.team.length) return null;
  return (
    <Panel>
      <div className="flex items-baseline gap-2">
        <h3 className="text-base font-black">جودة الفريق</h3>
        <span className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
          من {shortDay(data.from)} لحد النهارده
        </span>
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {data.team.map((t) => (
          <div
            key={t.staff_account_id ?? '-'}
            className="min-w-0 rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-xs font-bold"
          >
            <div className="flex items-baseline gap-2">
              <span className="truncate text-sm font-black">{t.staff_name ?? '—'}</span>
              <span className={`mr-auto text-2xl font-black ${scoreTone(t.score)}`}>
                {t.score == null ? '—' : n(t.score)}
              </span>
              <span className="text-[var(--dawaa-theme-muted)]">/ ١٠٠</span>
            </div>
            <div className="mt-1 text-[var(--dawaa-theme-muted)]">
              اتراجع {n(t.reviewed)}
              {t.pending ? ` · مستني ${n(t.pending)}` : ''}
            </div>
            {t.reviewed === 0 ? (
              <div className="mt-2 text-[var(--dawaa-theme-muted)]">
                لسه مفيش تقييم. الدرجة بتطلع من أول عينة تتقيّم تحت.
              </div>
            ) : null}
            <div className={`mt-2 flex flex-wrap gap-1 ${t.reviewed === 0 ? 'hidden' : ''}`}>
              {QUALITY_DIMENSIONS.map((d) => (
                <span key={d.key} className={chip}>
                  {d.label} {t[d.key] == null ? '—' : t[d.key]!.toLocaleString('ar-EG')}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function SampleCard({
  s,
  open,
  onToggle,
  onSaved,
}: {
  s: QualitySample;
  open: boolean;
  onToggle: () => void;
  onSaved: (s: QualitySample) => void;
}) {
  // ٣ زراير بدل ٤ درجات من ٥ وخانتين (2026-12-08: ماكانتش بتتراجع خالص). الدرجة بتتحفظ زي ما هي: تمام = ٥،
  // محتاجة تتحسن = ٣، غلط = ١ في التسجيل والفرصة، وفي الرسالة والرد كمان لو فيه محادثة.
  const [better, setBetter] = useState(s.better_note ?? '');
  const [busy, setBusy] = useState(false);

  const save = async (status: 'done' | 'skipped' | 'pending', v?: 1 | 3 | 5) => {
    const scores: QualityScores = {
      s_message: v && s.chat ? v : null,
      s_reply: v && s.chat ? v : null,
      s_record: v ?? null,
      s_chance: v ?? null,
    };
    if (status === 'done' && v !== 5 && !better.trim()) {
      toast.error('اكتبي في سطر كان المفروض يحصل إيه');
      return;
    }
    if (status === 'skipped' && !better.trim()) {
      toast.error('اكتبي في السطر ليه بتشيليها من العينة');
      return;
    }
    const note = status === 'skipped' ? better : (s.note ?? '');
    setBusy(true);
    try {
      const { score } = await saveQuality(
        s.id,
        status,
        scores,
        status === 'done' ? better : '',
        note
      );
      const done = status === 'done';
      onSaved({
        ...s,
        status,
        score,
        s_message: done ? scores.s_message : null,
        s_reply: done ? scores.s_reply : null,
        s_record: done ? scores.s_record : null,
        s_chance: done ? scores.s_chance : null,
        better_note: done ? better.trim() || null : s.better_note,
        note: note.trim() || null,
      });
      toast.success(status === 'pending' ? 'رجعت للمستني' : 'اتحفظ');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setBusy(false);
    }
  };

  const recorded = [
    choiceLabel(CHANNEL_CHOICES, s.contact_channel),
    choiceLabel(REACH_CHOICES, s.reach),
    choiceLabel(OUTCOME_CHOICES, s.outcome),
    s.reason_code ? `السبب: ${choiceLabel(REASON_CHOICES, s.reason_code) ?? s.reason_code}` : null,
    s.followup_choice
      ? `المتابعة: ${choiceLabel(FOLLOWUP_CHOICES, s.followup_choice) ?? s.followup_choice}`
      : null,
  ].filter(Boolean);

  return (
    <div
      className={`min-w-0 rounded-xl border text-xs font-bold ${
        s.status === 'done'
          ? 'border-[var(--dawaa-status-success-border)]'
          : 'border-[var(--dawaa-theme-border)]'
      } ${s.status === 'skipped' ? 'opacity-60' : ''}`}
    >
      <button className="flex w-full items-center gap-2 p-3 text-right" onClick={onToggle}>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-black">
            {s.customer_name
              ? cleanCustomerName(s.customer_name, s.customer_code)
              : (s.customer_code ?? '—')}
          </div>
          <div className="text-[var(--dawaa-theme-muted)]">
            {s.branch.replace('فرع ', '')} · {s.staff_name ?? '—'} · {sourceLabel(s.source ?? '')}
          </div>
        </div>
        {s.chat ? <span className={chip}>💬 محادثة</span> : null}
        {s.status === 'done' ? (
          <span className={`text-lg font-black ${scoreTone(s.score)}`}>
            {s.score == null ? '—' : n(s.score)}
          </span>
        ) : s.status === 'skipped' ? (
          <span className={chip}>اتشالت</span>
        ) : (
          <span className={chip}>مستنية</span>
        )}
      </button>
      {open ? (
        <div className="space-y-3 border-t border-[var(--dawaa-theme-border)] p-3">
          <div className="space-y-1">
            <div>
              الكود {s.customer_code ?? '—'}
              {s.customer_phone ? ` · ${s.customer_phone}` : ''}
              {s.task_reason ? ` · ${s.task_reason}` : ''}
            </div>
            <div>
              <span className="text-[var(--dawaa-theme-muted)]">اللي اتسجل: </span>
              {recorded.length ? recorded.join(' · ') : 'مفيش'}
            </div>
            {s.result_note ? (
              <div>
                <span className="text-[var(--dawaa-theme-muted)]">ملاحظتها: </span>
                {s.result_note}
              </div>
            ) : null}
            <div
              className={
                s.bought
                  ? 'text-[var(--dawaa-status-success-text)]'
                  : 'text-[var(--dawaa-theme-muted)]'
              }
            >
              {s.bought
                ? `اشترى ${shortDay(s.bought.day)} بـ ${n(s.bought.net)} ج`
                : 'مااشتراش في الأسبوع اللي بعدها'}
            </div>
          </div>
          {s.chat ? (
            <details open>
              <summary className="cursor-pointer select-none">
                المحادثة
                {s.chat.message_count ? ` · ${n(s.chat.message_count)} رسالة` : ''}
                {s.chat.staff_name ? ` · ${s.chat.staff_name}` : ''}
              </summary>
              <pre className="mt-1 max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--dawaa-theme-surface-2)] p-2 font-sans text-xs leading-6">
                {s.chat.text ?? ''}
              </pre>
            </details>
          ) : (
            <div className="text-[var(--dawaa-theme-muted)]">
              مفيش محادثة: بصّي على اللي اتسجل في الشيت، وهل اشترى بعدها.
            </div>
          )}
          <div className="text-[11px] text-[var(--dawaa-theme-muted)]">
            تمام = التسجيل مطابق واستغلت المكالمة{s.chat ? '، والرسالة والرد كويسين' : ''}.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-primary" disabled={busy} onClick={() => void save('done', 5)}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : null}
              👍 تمام
            </button>
            <button className="btn-secondary" disabled={busy} onClick={() => void save('done', 3)}>
              محتاجة تتحسن
            </button>
            <button
              className="btn-secondary text-[var(--dawaa-status-danger-text)]"
              disabled={busy}
              onClick={() => void save('done', 1)}
            >
              غلط
            </button>
          </div>
          <input
            className="input h-9 w-full text-xs"
            placeholder="كان المفروض يحصل إيه؟ (لازم مع «محتاجة تتحسن» و«غلط»)"
            value={better}
            maxLength={1000}
            onChange={(e) => setBetter(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            {s.status === 'pending' ? (
              <button
                className="text-[11px] font-bold text-[var(--dawaa-theme-muted)] underline"
                disabled={busy}
                onClick={() => void save('skipped')}
              >
                شيليها من العينة (اكتبي السبب في السطر)
              </button>
            ) : (
              <button
                className="btn-secondary"
                disabled={busy}
                onClick={() => void save('pending')}
              >
                رجّعيها مستنية
              </button>
            )}
          </div>
          {s.reviewed_by_name ? (
            <div className="text-[var(--dawaa-theme-muted)]">قيّمتها {s.reviewed_by_name}</div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
