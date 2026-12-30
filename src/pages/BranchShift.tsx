import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { branchShiftAccountBranch } from '@/lib/core/permissionSystem';
import { SHIFT_HANDOVER_BRANCHES, shiftWithDay } from '@/lib/shiftHandoverCoverage';
import { Pills, clockLabel, money, shortDay, timeLabel } from '@/components/shift-handovers/shared';
import {
  CHECKLIST,
  EXPENSE_CATEGORIES,
  FOLLOWUPS_TARGET,
  branchShiftError,
  cancelBranchShift,
  defaultSlot,
  loadBranchShiftPage,
  readAmount,
  receiveBranchShift,
  shiftSlots,
  submitBranchShift,
  targetProgress,
  type BranchShiftPageData,
  type ChecklistKey,
  type Slot,
} from '@/lib/branchShift';

const n = (value: number) => Math.round(value).toLocaleString('ar-EG');
const pct = (value: number) => `${(Math.round(value * 10) / 10).toLocaleString('ar-EG')}٪`;
const PAYMENTS = [
  ['cash', 'كاش'],
  ['visa', 'فيزا'],
  ['insta', 'إنستا باي'],
  ['vodafone', 'فودافون كاش'],
  ['other', 'تحويلات تانية'],
] as const;
type PaymentKey = (typeof PAYMENTS)[number][0];
const EMPTY_AMOUNTS: Record<PaymentKey, string> = { cash: '', visa: '', insta: '', vodafone: '', other: '' };
const EMPTY_CHECKS: Record<ChecklistKey, boolean | null> = { devices: null, scanner: null, shelves: null, cash_recorded: null };

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section
      className="rounded-2xl border p-4"
      style={{ borderColor: 'var(--dawaa-theme-border)', background: 'var(--dawaa-theme-surface)' }}
    >
      {title ? <h2 className="dawaa-title mb-3 text-lg">{title}</h2> : null}
      {children}
    </section>
  );
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl p-3" style={{ background: 'var(--dawaa-theme-surface-raised)' }}>
      <p className="dawaa-caption text-xs font-bold">{label}</p>
      <p className="mt-1 text-xl font-black" style={{ color: 'var(--dawaa-theme-heading)' }}>
        {value}
      </p>
      {hint ? <p className="dawaa-caption mt-0.5 text-xs font-bold">{hint}</p> : null}
    </div>
  );
}

function ErrorLine({ text }: { text: string }) {
  return (
    <p role="alert" aria-live="polite" className="min-h-5 text-sm font-black" style={{ color: 'var(--dawaa-status-danger-text)' }}>
      {text}
    </p>
  );
}

function PersonSelect({ id, label, value, people, onChange }: {
  id: string;
  label: string;
  value: string;
  people: BranchShiftPageData['people'];
  onChange: (value: string) => void;
}) {
  return (
    <label htmlFor={id} className="block text-sm font-bold">
      {label}
      <select id={id} className="dawaa-input mt-1 w-full" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">اختار اسمك</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function BranchNumbers({ data }: { data: BranchShiftPageData }) {
  const t = targetProgress(data);
  const today = data.sales.days.find((d) => d.day === data.today);
  const last = data.sales.days[data.sales.days.length - 1];
  const day = today ?? last;
  const followups = data.followups;
  return (
    <>
      <Card>
        {t.target ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm font-bold">تارجت الدورة {money(t.target)}</span>
              <b className="text-2xl" style={{ color: 'var(--dawaa-theme-heading)' }}>
                {pct(t.percent ?? 0)}
              </b>
            </div>
            <div
              className="my-2 h-3 overflow-hidden rounded-full"
              style={{ background: 'var(--dawaa-theme-surface-raised)' }}
              role="progressbar"
              aria-label="المتحقق من التارجت"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round(t.percent ?? 0))}
            >
              <div
                className="h-full"
                style={{ width: `${Math.min(100, t.percent ?? 0)}%`, background: 'var(--dawaa-theme-primary)' }}
              />
            </div>
            <p className="dawaa-caption mb-3 text-xs font-bold">
              المفروض نكون وصلنا {pct(t.due)} لحد آخر يوم متسجل
            </p>
          </>
        ) : (
          <p className="mb-3 text-sm font-bold">تارجت الدورة لسه ماتسجلش</p>
        )}
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <Figure label="اتحقق" value={money(t.done)} />
          <Figure label="الباقي" value={t.target ? money(t.remaining) : '-'} hint={`${n(t.daysLeft)} يوم`} />
          <Figure label="المطلوب كل يوم" value={t.target ? money(t.perDay) : '-'} />
          <Figure
            label={today ? 'مبيعات النهارده' : day ? `مبيعات ${shortDay(day.day)}` : 'مبيعات النهارده'}
            value={day ? money(day.total) : 'لسه'}
            hint={day ? `${n(day.invoices)} فاتورة` : 'الفواتير ماترفعتش'}
          />
        </div>
        <p className="dawaa-caption mt-2 text-xs font-bold">
          المبيعات من الفواتير المرفوعة. آخر رفع: {timeLabel(data.sales.updated_at)}
        </p>
      </Card>
      <div className="grid gap-2 sm:grid-cols-3">
        <Figure
          label="متوسط الفاتورة"
          value={t.average ? money(t.average) : '-'}
          hint={data.previous_average ? `الدورة اللي فاتت ${money(data.previous_average)}` : undefined}
        />
        <Figure
          label="المتابعات"
          value={`${n(followups.count)} من ${n(FOLLOWUPS_TARGET)}`}
          hint={followups.last_day ? `متسجلة لحد ${shortDay(followups.last_day)}` : 'لسه ماتسجلش حاجة'}
        />
        <Figure
          label="عجز الرصيد والإكسبير"
          value={data.losses ? money(Number(data.losses.stock_shortage) + Number(data.losses.expired_value)) : 'لسه'}
          hint={
            data.losses
              ? `عجز ${money(Number(data.losses.stock_shortage))} · إكسبير ${money(Number(data.losses.expired_value))}`
              : 'ماتسجلش الدورة دي'
          }
        />
      </div>
    </>
  );
}

function ReceiveCard({ slot, people, onDone }: { slot: Slot; people: BranchShiftPageData['people']; onDone: (text: string) => void }) {
  const h = slot.handover!;
  const [who, setWho] = useState('');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const missing = CHECKLIST.filter(([key]) => h.checklist?.[key] === false);
  const canCancel = Boolean(h.recorded_at) && Date.now() - Date.parse(h.recorded_at as string) < 3 * 36e5;
  const run = async (action: () => Promise<void>, text: string) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onDone(text);
    } catch (e) {
      setError(branchShiftError(e));
      setBusy(false);
    }
  };
  return (
    <Card title={`استلام شيفت ${shiftWithDay(slot.day, slot.shift)}`}>
      <p className="text-sm font-bold">
        سلّمه {h.submitted_by} الساعة {clockLabel(h.recorded_at)} · المبيعات {money(h.total_sales)} · كاش اتسلّم{' '}
        {money(h.cash_handover ?? 0)}
      </p>
      {h.notes ? <p className="mt-2 text-sm font-bold">ملاحظة: {h.notes}</p> : null}
      {missing.length ? (
        <p className="mt-2 text-sm font-bold" style={{ color: 'var(--dawaa-status-warning-text)' }}>
          اتجاوب «لأ» على: {missing.map(([, label]) => label).join('، ')}
        </p>
      ) : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <PersonSelect
          id={`receive-${h.id}`}
          label="مين بيستلم؟"
          value={who}
          people={people.filter((p) => p.id !== h.submitted_by_staff_id)}
          onChange={setWho}
        />
        <label className="block text-sm font-bold">
          لقيت حاجة ناقصة؟
          <input className="dawaa-input mt-1 w-full" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="اختياري" />
        </label>
      </div>
      <ErrorLine text={error} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy}
          className="dawaa-button-primary"
          onClick={() =>
            who ? void run(() => receiveBranchShift(h.id, who, note), 'تم الاستلام') : setError('اختار اسمك الأول')
          }
        >
          استلمت الشيفت
        </button>
        {canCancel && reason === null ? (
          <button type="button" className="dawaa-caption text-sm font-black underline" onClick={() => setReason('')}>
            فيه غلطة في التسليم؟
          </button>
        ) : null}
      </div>
      {reason !== null ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-48 flex-1 text-sm font-bold">
            إيه الغلطة؟ التسليم هيتلغي ويتسجل من جديد
            <input className="dawaa-input mt-1 w-full" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={busy}
            className="dawaa-button-secondary"
            onClick={() =>
              reason.trim()
                ? void run(() => cancelBranchShift(h.id, reason), 'التسليم اتلغى، سجّله من جديد')
                : setError('اكتب السبب')
            }
          >
            إلغاء التسليم
          </button>
        </div>
      ) : null}
    </Card>
  );
}

function HandoverForm({ data, slots, onDone, onDirty }: {
  data: BranchShiftPageData;
  slots: Slot[];
  onDone: (text: string) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const choices = slots.filter((s) => s.status === 'open' || s.status === 'late');
  const first = defaultSlot(slots);
  const [slotKey, setSlotKey] = useState(first ? `${first.day}|${first.shift}` : '');
  const [who, setWho] = useState('');
  const [amounts, setAmounts] = useState(EMPTY_AMOUNTS);
  const [expenses, setExpenses] = useState<{ category: string; description: string; amount: string }[]>([]);
  const [checks, setChecks] = useState(EMPTY_CHECKS);
  const [notes, setNotes] = useState('');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const dirty = Boolean(who || notes || expenses.length || Object.values(amounts).some(Boolean));
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const slot = choices.find((s) => `${s.day}|${s.shift}` === slotKey) ?? null;
  const parsed = Object.fromEntries(PAYMENTS.map(([key]) => [key, readAmount(amounts[key])])) as Record<PaymentKey, number | null>;
  const spent = expenses.reduce((sum, e) => sum + (readAmount(e.amount) ?? 0), 0);
  const total = PAYMENTS.reduce((sum, [key]) => sum + (parsed[key] ?? 0), 0);
  const toHand = (parsed.cash ?? 0) - spent;

  if (!choices.length)
    return (
      <Card title="تسليم الشيفت">
        <p className="text-sm font-bold">مفيش شيفت مستني تسليم دلوقتي.</p>
      </Card>
    );

  const problem = () => {
    if (!slot) return 'اختار الشيفت';
    if (!who) return 'اختار اسمك الأول';
    if (!amounts.cash.trim()) return 'اكتب الكاش (لو مفيش اكتب صفر)';
    const bad = PAYMENTS.find(([key]) => parsed[key] === null);
    if (bad) return `راجع مبلغ ${bad[1]}`;
    if (expenses.some((e) => !e.description.trim() || !(readAmount(e.amount) ?? 0))) return 'كل مصروف لازم يكون له مبلغ وسبب';
    if (toHand < 0) return 'المصروفات أكبر من الكاش';
    if (Object.values(checks).some((v) => v === null)) return 'جاوب على بنود التسليم الأربعة';
    return '';
  };
  const next = () => {
    const text = problem();
    setError(text);
    if (!text) setReview(true);
  };
  const send = async () => {
    if (!slot) return;
    setBusy(true);
    setError('');
    try {
      await submitBranchShift(data.branch, {
        shift_type: slot.shift,
        shift_date: slot.day,
        staff_id: who,
        ...(parsed as Record<PaymentKey, number>),
        expenses: expenses.map((e) => ({ ...e, amount: readAmount(e.amount) ?? 0 })),
        checklist: checks as Record<ChecklistKey, boolean>,
        notes,
      });
      onDirty(false);
      onDone(`شيفت ${shiftWithDay(slot.day, slot.shift)} اتسلّم`);
    } catch (e) {
      setError(branchShiftError(e));
      setBusy(false);
    }
  };

  if (review && slot)
    return (
      <Card title="راجع قبل التسليم">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure label="الشيفت" value={shiftWithDay(slot.day, slot.shift)} />
          <Figure label="بيسلّم" value={data.people.find((p) => p.id === who)?.name ?? '-'} />
          <Figure label="إجمالي الشيفت" value={money(total)} />
          <Figure label="كاش يتسلّم" value={money(toHand)} hint={spent ? `بعد مصروفات ${money(spent)}` : undefined} />
        </div>
        <ErrorLine text={error} />
        <div className="flex gap-3">
          <button type="button" disabled={busy} className="dawaa-button-primary" onClick={() => void send()}>
            {busy ? 'بيتسجل…' : 'تمام، سلّم الشيفت'}
          </button>
          <button type="button" disabled={busy} className="dawaa-button-secondary" onClick={() => setReview(false)}>
            رجوع
          </button>
        </div>
      </Card>
    );

  return (
    <Card title="تسليم الشيفت">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-bold">
          الشيفت
          <select className="dawaa-input mt-1 w-full" value={slotKey} onChange={(e) => setSlotKey(e.target.value)}>
            <option value="">اختار الشيفت</option>
            {choices.map((s) => (
              <option key={`${s.day}|${s.shift}`} value={`${s.day}|${s.shift}`}>
                {shiftWithDay(s.day, s.shift)}
                {s.status === 'late' ? ' (متأخر)' : ''}
              </option>
            ))}
          </select>
        </label>
        <PersonSelect id="handover-person" label="مين بيسلّم؟" value={who} people={data.people} onChange={setWho} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
        {PAYMENTS.map(([key, label]) => (
          <label key={key} className="block text-sm font-bold">
            {label}
            <input
              className="dawaa-input mt-1 w-full"
              inputMode="decimal"
              value={amounts[key]}
              placeholder="0"
              aria-invalid={parsed[key] === null}
              onChange={(e) => setAmounts((v) => ({ ...v, [key]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      <div className="mt-3 space-y-2">
        {expenses.map((e, i) => {
          const change = (patch: Partial<typeof e>) =>
            setExpenses((list) => list.map((item, j) => (j === i ? { ...item, ...patch } : item)));
          return (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:grid-cols-[9rem_8rem_1fr_auto]">
              <select aria-label="نوع المصروف" className="dawaa-input" value={e.category} onChange={(x) => change({ category: x.target.value })}>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <input aria-label="مبلغ المصروف" className="dawaa-input" inputMode="decimal" placeholder="المبلغ" value={e.amount} onChange={(x) => change({ amount: x.target.value })} />
              <input
                aria-label="سبب المصروف"
                className="dawaa-input order-last col-span-3 sm:order-none sm:col-span-1"
                placeholder={e.category === 'سلف' ? 'السلفة لمين؟' : 'لإيه؟'}
                maxLength={200}
                value={e.description}
                onChange={(x) => change({ description: x.target.value })}
              />
              <button type="button" aria-label="شيل المصروف" onClick={() => setExpenses((list) => list.filter((_, j) => j !== i))}>
                <Trash2 size={18} />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          className="inline-flex items-center gap-1 text-sm font-black underline"
          onClick={() => setExpenses((list) => [...list, { category: 'سلف', description: '', amount: '' }])}
        >
          <Plus size={16} /> مصروف اتدفع من الدرج
        </button>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2" aria-live="polite" aria-atomic="true">
        <Figure label="إجمالي الشيفت" value={money(total)} />
        <Figure label="كاش يتسلّم" value={money(toHand)} />
      </div>
      <div className="mt-3 space-y-2">
        {CHECKLIST.map(([key, label]) => (
          <div key={key} role="group" aria-label={label} className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold">{label}</span>
            <span className="flex shrink-0 gap-2">
              {([['أيوه', true], ['لأ', false]] as const).map(([text, value]) => (
                <button
                  key={text}
                  type="button"
                  aria-pressed={checks[key] === value}
                  onClick={() => setChecks((v) => ({ ...v, [key]: value }))}
                  className={`dawaa-badge min-h-9 min-w-14 justify-center ${checks[key] === value ? (value ? 'dawaa-badge--success' : 'dawaa-badge--danger') : 'dawaa-badge--neutral'}`}
                >
                  {text}
                </button>
              ))}
            </span>
          </div>
        ))}
      </div>
      <label className="mt-3 block text-sm font-bold">
        ملاحظات للي بعدك
        <textarea className="dawaa-input mt-1 w-full" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="أوردر مستني، صنف ناقص، عميل هيرجع…" />
      </label>
      <ErrorLine text={error} />
      <button type="button" className="dawaa-button-primary w-full" onClick={next}>
        راجع وسلّم
      </button>
    </Card>
  );
}

const SLOT_LOOK: Record<Slot['status'], { text: string; tone: string; icon: typeof Clock }> = {
  received: { text: 'اتسلّم', tone: 'dawaa-badge--success', icon: CheckCircle2 },
  submitted: { text: 'مستني الاستلام', tone: 'dawaa-badge--warning', icon: Clock },
  late: { text: 'ماتسلمش', tone: 'dawaa-badge--danger', icon: AlertTriangle },
  open: { text: 'مستني التسليم', tone: 'dawaa-badge--info', icon: Clock },
  upcoming: { text: 'لسه', tone: 'dawaa-badge--neutral', icon: Clock },
};

export default function BranchShift() {
  const { user } = useAuth();
  const own = branchShiftAccountBranch(user?.id);
  const [params, setParams] = useSearchParams();
  const asked = params.get('branch');
  const branch = own ?? (SHIFT_HANDOVER_BRANCHES.find((b) => b === asked) || SHIFT_HANDOVER_BRANCHES[0]);
  const [data, setData] = useState<BranchShiftPageData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState('');
  const [version, setVersion] = useState(0);
  const request = useRef(0);
  const dirty = useRef(false);

  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const result = await loadBranchShiftPage(branch);
      if (id !== request.current) return;
      setData(result);
      setError('');
    } catch (e) {
      if (id === request.current) setError(branchShiftError(e).replace('ماتسجلش. ', 'الصفحة ماحملتش. '));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [branch]);

  useEffect(() => {
    setData(null);
    setDone('');
    void load();
  }, [load]);
  // The branch screen stays open for days: read it again every ten minutes while it shows (and on coming back to
  // it), so the day and the shift on offer are never yesterday's. Never over a half-typed form.
  useEffect(() => {
    let last = Date.now();
    const back = () => {
      if (document.visibilityState !== 'visible' || dirty.current || Date.now() - last < 10 * 6e4) return;
      last = Date.now();
      setVersion((v) => v + 1);
      void load();
    };
    document.addEventListener('visibilitychange', back);
    const timer = window.setInterval(back, 6e4);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.clearInterval(timer);
    };
  }, [load]);

  const slots = useMemo(() => (data ? shiftSlots(data) : []), [data]);
  const onDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  const finish = useCallback(
    (text: string) => {
      setDone(text);
      void load().then(() => setVersion((v) => v + 1));
    },
    [load]
  );
  const waiting = slots.filter((s) => s.status === 'submitted');

  return (
    <div className="mx-auto max-w-4xl space-y-4" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="dawaa-title text-2xl">{branch}</h1>
          {data ? <p className="dawaa-caption text-sm font-bold">{shortDay(data.today)}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          {own ? null : (
            <Pills
              label="الفرع"
              options={[...SHIFT_HANDOVER_BRANCHES]}
              value={branch}
              onChange={(value) => setParams({ branch: value }, { replace: true })}
            />
          )}
          <button type="button" className="dawaa-button-secondary" disabled={loading} onClick={() => void load()}>
            {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} تحديث
          </button>
        </div>
      </header>
      {done ? (
        <p role="status" className="dawaa-badge dawaa-badge--success w-full justify-center p-3 text-sm">
          {done}
        </p>
      ) : null}
      {error ? <ErrorLine text={error} /> : null}
      {data ? (
        <>
          <BranchNumbers data={data} />
          {waiting.map((slot) => (
            <ReceiveCard key={slot.handover!.id} slot={slot} people={data.people} onDone={finish} />
          ))}
          <HandoverForm key={`${data.branch}-${version}`} data={data} slots={slots} onDone={finish} onDirty={onDirty} />
          <Card title="آخر الشيفتات">
            <ul className="space-y-2">
              {slots
                .filter((s) => s.status !== 'upcoming' || s.day === data.today)
                .map((s) => {
                  const look = SLOT_LOOK[s.status];
                  const Icon = look.icon;
                  return (
                    <li key={`${s.day}|${s.shift}`} className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold">
                      <span>{shiftWithDay(s.day, s.shift)}</span>
                      <span className="flex flex-wrap items-center gap-2">
                        {s.handover ? (
                          <span className="dawaa-caption text-xs">
                            {s.handover.submitted_by} · {money(s.handover.total_sales)}
                            {s.handover.received_by ? ` · استلمه ${s.handover.received_by}` : ''}
                          </span>
                        ) : null}
                        <span className={`dawaa-badge ${look.tone} inline-flex items-center gap-1`}>
                          <Icon size={13} /> {look.text}
                        </span>
                      </span>
                    </li>
                  );
                })}
            </ul>
          </Card>
        </>
      ) : loading ? (
        <p className="py-16 text-center text-sm font-bold">بنحمّل أرقام الفرع…</p>
      ) : null}
    </div>
  );
}
