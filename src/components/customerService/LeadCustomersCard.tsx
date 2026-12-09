import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, MessageCircle, Phone } from 'lucide-react';
import { toast } from 'sonner';
import {
  LEAD_STATE_LABEL,
  OUTCOME_CHOICES,
  REACH_CHOICES,
  addLeadFollowup,
  followupLabel,
  loadLeadCustomers,
  type LeadCustomer,
  type LeadCustomersData,
  type LeadOutcome,
  type LeadReach,
  type LooseComplaint,
} from '@/lib/customerServiceTasks/leadCustomers';
import { cleanCustomerName, whatsappNumber } from '@/lib/customerServiceTasks/tasks';
import { closeCustomerVoice, daysAgo } from '@/lib/customerServiceTasks/customerFile';

const CustomerFileDrawer = lazy(() => import('@/components/customerService/CustomerFileDrawer'));

// «عملاءك المهمين» تحت شغل النهارده عند د علياء: الشكاوي والعملاء المهمين اللي بيبعدوا أو فات ميعادهم.
// تكلّمه، تسجّل في سطر، يختفي ٧ أيام. فوق: كلمتي كام ورجع كام آخر ٣٠ يوم.

const SHOW = 6;
const n = (x: number) => x.toLocaleString('ar-EG');
const short = (branch: string) => branch.replace('فرع ', '');
const keyOf = (c: Pick<LeadCustomer, 'branch' | 'code'>) => `${c.branch}|${c.code}`;

function Row({
  c,
  today,
  onOpen,
  onSaved,
  onClosed,
}: {
  c: LeadCustomer;
  today: string;
  onOpen: () => void;
  onSaved: () => void;
  /** Her complaint got closed here (the list itself refreshes overnight). */
  onClosed: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reach, setReach] = useState<LeadReach | null>(null);
  const [outcome, setOutcome] = useState<LeadOutcome | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const wa = whatsappNumber(c.phone);
  const choice = OUTCOME_CHOICES.find((o) => o.key === outcome);
  const ready =
    !!reach &&
    (reach !== 'answered' || !!outcome) &&
    (!choice?.needsNote || note.trim().length > 0);

  const save = async () => {
    if (!reach) return;
    setSaving(true);
    try {
      await addLeadFollowup(c.branch, c.code, reach, outcome, note);
      toast.success('اتسجلت');
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setSaving(false);
    }
  };

  const team = c.team_last;
  // الشكوى تتقفل من هنا بس لو العميل رد واتكلم مع الفريق؛ «اتبعتت رسالة» أو «اتبلغ الفرع» مش كفاية (اتقفلت كده
  // شكوى 1923 غلط، 2026-12-08).
  const after = c.complaint_id && c.complaint_team?.talked ? c.complaint_team : null;
  const closeAfterTeam = async () => {
    if (!c.complaint_id || !after) return;
    setSaving(true);
    try {
      await closeCustomerVoice(
        c.complaint_id,
        `اتقفلت بعد مكالمة الفريق ${after.day}: ${after.result ?? '—'}`
      );
      toast.success('الشكوى اتقفلت');
      onClosed();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setSaving(false);
    }
  };
  return (
    <li className="border-t border-[var(--dawaa-theme-border)] py-3 first:border-t-0">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="text-base font-black underline-offset-2 hover:underline"
              onClick={onOpen}
            >
              {c.name ? cleanCustomerName(c.name, c.code) : `عميل ${c.code}`}
            </button>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-black ${
                c.state === 'complaint'
                  ? 'bg-[var(--dawaa-status-danger-bg)] text-[var(--dawaa-status-danger-text)]'
                  : 'bg-[var(--dawaa-status-warning-bg)] text-[var(--dawaa-status-warning-text)]'
              }`}
            >
              {LEAD_STATE_LABEL[c.state]}
            </span>
            <span className="text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
              {short(c.branch)} · كود {c.code}
              {c.spend_365 ? ` · صرف السنة ${n(c.spend_365)} ج` : ''}
            </span>
          </div>
          <div className="mt-1 text-sm font-bold">
            {c.complaint ? `الشكوى: ${c.complaint}` : c.reason}
          </div>
          {after ? (
            <div className="mt-1 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--dawaa-status-success-bg)] px-2 py-1 text-xs font-bold text-[var(--dawaa-status-success-text)]">
              <span>
                الفريق كلّمه بعد الشكوى ورد: {after.staff ?? '—'} {daysAgo(after.day, today)} ·{' '}
                {after.result ?? '—'}
              </span>
              <button
                type="button"
                className="btn-secondary px-2 py-0.5 text-xs"
                disabled={saving}
                onClick={() => void closeAfterTeam()}
              >
                اقفلي الشكوى
              </button>
            </div>
          ) : team ? (
            <div className="mt-0.5 text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
              الفريق: {team.staff ?? '—'} {daysAgo(team.day, today)} · {team.result ?? '—'}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-1">
          {c.phone ? (
            <a className="btn-secondary p-2" href={`tel:${c.phone}`} aria-label="اتصلي">
              <Phone className="h-4 w-4" />
            </a>
          ) : null}
          {wa ? (
            <a
              className="btn-secondary p-2"
              href={`https://wa.me/${wa}`}
              target="_blank"
              rel="noreferrer"
              aria-label="واتساب"
            >
              <MessageCircle className="h-4 w-4" />
            </a>
          ) : null}
          {!open ? (
            <button
              type="button"
              className="btn-primary px-3 py-1 text-sm"
              onClick={() => setOpen(true)}
            >
              سجّلي
            </button>
          ) : null}
        </div>
      </div>

      {open ? (
        <div className="mt-2 space-y-2 rounded-xl bg-[var(--dawaa-theme-surface-2,rgba(0,0,0,0.03))] p-2">
          <div className="flex flex-wrap gap-1">
            {REACH_CHOICES.map((r) => (
              <button
                key={r.key}
                type="button"
                className={`${reach === r.key ? 'btn-primary' : 'btn-secondary'} px-3 py-1 text-xs`}
                onClick={() => {
                  setReach(r.key);
                  if (r.key !== 'answered') setOutcome(null);
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
          {reach === 'answered' ? (
            <div className="flex flex-wrap gap-1">
              {OUTCOME_CHOICES.filter((o) => !o.complaintOnly || c.complaint).map((o) => (
                <button
                  key={o.key}
                  type="button"
                  className={`${outcome === o.key ? 'btn-primary' : 'btn-secondary'} px-3 py-1 text-xs`}
                  onClick={() => setOutcome(o.key)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          ) : null}
          {reach ? (
            <input
              className="input-field w-full text-sm"
              placeholder={choice?.needsNote ? 'اكتبي في سطر إيه اللي حصل' : 'ملاحظة (لو فيه)'}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          ) : null}
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary px-3 py-1 text-sm"
              disabled={!ready || saving}
              onClick={() => void save()}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'سجّلي'}
            </button>
            <button
              type="button"
              className="btn-secondary px-3 py-1 text-sm"
              onClick={() => setOpen(false)}
            >
              رجوع
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** An open complaint with no customer code: she reads it and closes it with one line. */
function LooseRow({
  v,
  today,
  onClosed,
}: {
  v: LooseComplaint;
  today: string;
  onClosed: () => void;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const close = async () => {
    setSaving(true);
    try {
      await closeCustomerVoice(v.id, note);
      toast.success('الشكوى اتقفلت');
      onClosed();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر الحفظ');
    } finally {
      setSaving(false);
    }
  };
  return (
    <li className="space-y-1 border-t border-[var(--dawaa-theme-border)] py-2 first:border-t-0">
      <div className="text-[11px] font-bold text-[var(--dawaa-theme-muted)]">
        {short(v.branch)} · {daysAgo(v.at, today)}
      </div>
      <div className="whitespace-pre-line text-sm font-bold">{v.body ?? '—'}</div>
      <div className="flex gap-2">
        <input
          className="input-field min-w-0 flex-1 text-sm"
          placeholder="اتحلّت إزاي؟ (سطر)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <button
          type="button"
          className="btn-secondary px-3 py-1 text-sm"
          disabled={!note.trim() || saving}
          onClick={() => void close()}
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'اقفليها'}
        </button>
      </div>
    </li>
  );
}

export default function LeadCustomersCard({
  today,
  onData,
}: {
  today: string;
  /** Tells her checklist what the list says (null = did not load). */
  onData?: (d: LeadCustomersData | null) => void;
}) {
  const [data, setData] = useState<LeadCustomersData | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [fileOf, setFileOf] = useState<{ branch: string; code: string } | null>(null);
  // شكاوي اتقفلت هنا: القايمة نفسها بتتحدث بالليل، فبنخفيها من عندها لحد كده.
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const hide = (key: string) => setClosed((s) => new Set(s).add(key));

  const load = useCallback(async () => {
    try {
      const d = await loadLeadCustomers();
      setData(d);
      onData?.(d);
      setFailed(false);
    } catch {
      setFailed(true);
      onData?.(null);
    }
  }, [onData]);
  useEffect(() => {
    void load();
  }, [load]);

  if (failed)
    return (
      <div className="dawaa-card p-4 text-sm font-bold">
        عملاءك المهمين ماتحملوش.{' '}
        <button type="button" className="underline" onClick={() => void load()}>
          جربي تاني
        </button>
      </div>
    );
  if (!data)
    return (
      <div className="dawaa-card flex justify-center p-4">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );

  const list = data.customers.filter((c) => !closed.has(keyOf(c)));
  const loose = data.loose.filter((v) => !closed.has(v.id));
  const complaints = list.filter((c) => c.state === 'complaint').length;
  const shown = all ? list : list.slice(0, SHOW);
  const m = data.month;
  return (
    <div id="lead-customers" className="dawaa-card scroll-mt-20 space-y-2 p-4" dir="rtl">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-black">عملاءك المهمين</h3>
        <span className="rounded-full bg-[var(--dawaa-status-warning-bg)] px-3 py-0.5 text-xs font-black text-[var(--dawaa-status-warning-text)]">
          {list.length ? `${n(list.length)} مستنيينك` : 'مفيش حد مستنيكي'}
          {complaints ? ` · ${n(complaints)} شكوى` : ''}
        </span>
      </div>
      <div className="text-xs font-bold text-[var(--dawaa-theme-muted)]">
        {m.called
          ? `آخر ٣٠ يوم: كلمتي ${n(m.called)} عميل · ${n(m.answered)} ردّوا · ${n(m.returned)} رجعوا اشتروا`
          : 'دول أهم عملاء الفرعين محتاجين مكالمة منك إنتي. كلّمي وسجّلي في سطر، والعميل بيختفي أسبوع.'}
      </div>

      {list.length ? (
        <ul>
          {shown.map((c) => (
            <Row
              key={keyOf(c)}
              c={c}
              today={today}
              onOpen={() => setFileOf({ branch: c.branch, code: c.code })}
              onSaved={() => void load()}
              onClosed={() => hide(keyOf(c))}
            />
          ))}
        </ul>
      ) : null}
      {list.length > SHOW ? (
        <button
          type="button"
          className="text-xs font-black underline"
          onClick={() => setAll((x) => !x)}
        >
          {all ? 'اعرضي أقل' : `فاضل ${n(list.length - SHOW)} عميل`}
        </button>
      ) : null}

      {loose.length ? (
        <details className="rounded-xl bg-[var(--dawaa-status-danger-bg)] px-3 py-2">
          <summary className="cursor-pointer select-none text-xs font-black text-[var(--dawaa-status-danger-text)]">
            شكاوي مفتوحة من غير كود عميل ({n(loose.length)})
          </summary>
          <ul className="mt-1">
            {loose.map((v) => (
              <LooseRow key={v.id} v={v} today={today} onClosed={() => hide(v.id)} />
            ))}
          </ul>
        </details>
      ) : null}

      {data.recent.length ? (
        <details className="rounded-xl bg-[var(--dawaa-status-success-bg)] px-3 py-2">
          <summary className="cursor-pointer select-none text-xs font-black text-[var(--dawaa-status-success-text)]">
            كلمتيهم الأسبوع ده ({n(data.recent.length)})
          </summary>
          <ul className="mt-1 space-y-1">
            {data.recent.map((f) => (
              <li
                key={`${f.branch}|${f.code}|${f.created_at}`}
                className="flex items-center gap-2 text-xs font-bold"
              >
                <span className="min-w-0 flex-1 truncate">
                  {f.name ? cleanCustomerName(f.name, f.code) : `عميل ${f.code}`} ·{' '}
                  {followupLabel(f)}
                  {f.note ? ` · ${f.note}` : ''}
                </span>
                {f.returned ? (
                  <span className="inline-flex items-center gap-1 text-[var(--dawaa-status-success-text)]">
                    <CheckCircle2 className="h-3.5 w-3.5" /> رجع اشترى
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {fileOf ? (
        <Suspense fallback={null}>
          <CustomerFileDrawer
            branch={fileOf.branch}
            code={fileOf.code}
            onClose={() => setFileOf(null)}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
