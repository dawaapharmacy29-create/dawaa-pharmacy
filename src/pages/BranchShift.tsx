import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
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
  PAYMENTS,
  breakdown,
  dueReminder,
  paymentGap,
  type PaymentKey,
  nextOpening,
  loadBranchShiftPage,
  readAmount,
  shiftDay,
  slotsByDay,
  searchPeople,
  shiftSlots,
  submitBranchShift,
  followupsProgress,
  targetProgress,
  type Pace,
  type BranchShiftPageData,
  type ChecklistKey,
  type Slot,
} from '@/lib/branchShift';
import { chimeReady, playChime, unlockChime } from '@/lib/softChime';

const n = (value: number) => Math.round(value).toLocaleString('ar-EG');
const pct = (value: number) => `${(Math.round(value * 10) / 10).toLocaleString('ar-EG')}٪`;
/** An amount as typed, piasters included: a difference of half a pound must not read as zero. */
const exact = (value: number) => `${value.toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج`;
const EMPTY_AMOUNTS: Record<PaymentKey, string> = {
  cash: '',
  visa: '',
  insta: '',
  vodafone: '',
  other: '',
};
const EMPTY_CHECKS: Record<ChecklistKey, boolean | null> = {
  devices: null,
  scanner: null,
  shelves: null,
  cash_recorded: null,
};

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
    <p
      role="alert"
      aria-live="polite"
      className="min-h-5 text-sm font-black"
      style={{ color: 'var(--dawaa-status-danger-text)' }}
    >
      {text}
    </p>
  );
}

function PersonSearch({
  id,
  label,
  value,
  people,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  people: BranchShiftPageData['people'];
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState(people.find((p) => p.id === value)?.name ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const found = searchPeople(people, value ? '' : text);
  const choose = (person: (typeof people)[number]) => {
    onChange(person.id);
    setText(person.name);
    setOpen(false);
  };
  return (
    <div className="relative text-sm font-bold">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="dawaa-input mt-1 w-full"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && found[active] ? `${id}-${found[active].id}` : undefined}
        autoComplete="off"
        placeholder="اكتب اسمك أو اختاره"
        value={text}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
          setOpen(true);
          if (value) onChange('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            setActive((v) =>
              Math.max(0, Math.min(found.length - 1, v + (e.key === 'ArrowDown' ? 1 : -1)))
            );
          }
          if (e.key === 'Enter' && open && found[active]) {
            e.preventDefault();
            choose(found[active]);
          }
        }}
      />
      {open ? (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className="absolute inset-x-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-xl border p-1 shadow-lg"
          style={{
            borderColor: 'var(--dawaa-theme-border)',
            background: 'var(--dawaa-theme-surface)',
          }}
        >
          {found.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-${p.id}`}
              role="option"
              aria-selected={p.id === value}
              className="cursor-pointer rounded-lg px-3 py-2"
              style={i === active ? { background: 'var(--dawaa-theme-surface-raised)' } : undefined}
              onMouseEnter={() => setActive(i)}
              // Before the input loses focus and closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(p);
              }}
            >
              {p.name}
            </li>
          ))}
          {found.length ? null : <li className="dawaa-caption px-3 py-2">مفيش اسم كده</li>}
        </ul>
      ) : null}
    </div>
  );
}

/** Dots without a password field: the branch device is shared, so the browser must never offer to save a PIN. */
function PinField({
  id,
  label,
  value,
  onChange,
  onEnter,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
}) {
  return (
    <label htmlFor={id} className="block text-sm font-bold">
      {label}
      <input
        id={id}
        className="dawaa-input mt-1 w-full"
        style={{ WebkitTextSecurity: 'disc' } as CSSProperties}
        inputMode="numeric"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={64}
        placeholder="رقم دخولك للتطبيق"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onEnter?.();
        }}
      />
    </label>
  );
}

const duty = (slot: Slot) =>
  slot.onDuty.length
    ? `كان موجود وباصم وقتها: ${slot.onDuty.join('، ')}`
    : 'مفيش بصمة متسجلة وقتها';

const slotKeyOf = (s: Slot) => `${s.day}|${s.shift}`;

function MissingShifts({ slots, onPick }: { slots: Slot[]; onPick: (key: string) => void }) {
  const missing = slots.filter((s) => s.status === 'late');
  if (!missing.length) return null;
  return (
    <section
      aria-label="شيفتات ماتسلمتش"
      className="rounded-2xl border-2 p-4"
      style={{
        borderColor: 'var(--dawaa-status-danger-text)',
        background: 'var(--dawaa-theme-surface)',
      }}
    >
      <h2
        className="flex items-center gap-2 text-lg font-black"
        style={{ color: 'var(--dawaa-status-danger-text)' }}
      >
        <AlertTriangle size={20} />{' '}
        {missing.length === 1 ? 'فيه شيفت ماتسلمش' : 'فيه شيفتات ماتسلمتش'}
      </h2>
      <ul className="mt-2 space-y-2">
        {missing.slice(0, 3).map((s) => (
          <li
            key={slotKeyOf(s)}
            className="flex flex-wrap items-center justify-between gap-2 text-sm font-bold"
          >
            <span>
              <b className="block">{shiftWithDay(s.day, s.shift)}</b>
              {duty(s)}
            </span>
            <button
              type="button"
              className="dawaa-button-secondary"
              onClick={() => onPick(slotKeyOf(s))}
            >
              سجّله دلوقتي
            </button>
          </li>
        ))}
      </ul>
      {missing.length > 3 ? (
        <p className="dawaa-caption mt-2 text-xs font-bold">
          وقبلهم {n(missing.length - 3)} كمان، تحت في «آخر الشيفتات»
        </p>
      ) : null}
    </section>
  );
}

function Bar({ percent, label }: { percent: number; label: string }) {
  const value = Math.max(0, Math.min(100, percent));
  return (
    <div
      className="my-2 h-3 overflow-hidden rounded-full"
      style={{ background: 'var(--dawaa-theme-surface-raised)' }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
    >
      <div
        className="h-full"
        style={{ width: `${value}%`, background: 'var(--dawaa-theme-primary)' }}
      />
    </div>
  );
}

function BigNumber({ value, of }: { value: string; of?: string }) {
  return (
    <p className="flex flex-wrap items-baseline gap-2">
      <b className="text-2xl" style={{ color: 'var(--dawaa-theme-heading)' }}>
        {value}
      </b>
      {of ? <span className="dawaa-caption text-sm font-bold">{of}</span> : null}
    </p>
  );
}

/** Where the cycle ends at the pace of its closed days. */
function Expected({ pace: p, show }: { pace: Pace; show: (value: number) => string }) {
  if (p.expected === null || !p.through)
    return (
      <p className="dawaa-caption mb-3 mt-2 text-xs font-bold">
        المتوقع هيظهر بعد ما أول يوم يتقفل
      </p>
    );
  const over = p.expected - p.target;
  const tone = over >= 0 ? 'success' : 'warning';
  return (
    <div
      className="mb-3 mt-3 rounded-xl border p-3"
      style={{
        background: `var(--dawaa-status-${tone}-bg)`,
        borderColor: `var(--dawaa-status-${tone}-border)`,
      }}
    >
      <p className="text-xs font-bold">المتوقع آخر الدورة بنفس المعدل</p>
      <p
        className="mt-1 flex flex-wrap items-baseline gap-2"
        style={{ color: `var(--dawaa-status-${tone}-text)` }}
      >
        <b className="text-xl">{show(p.expected)}</b>
        {p.expectedPercent !== null ? (
          <span className="text-sm font-bold">
            {pct(p.expectedPercent)} من التارجت · {over >= 0 ? 'زيادة' : 'ناقص'}{' '}
            {show(Math.abs(over))}
          </span>
        ) : null}
      </p>
      <p className="mt-1 text-xs font-bold">
        محسوب على {dayCount(p.closedDays)} لحد {shortDay(p.through)}
      </p>
    </div>
  );
}

const dayCount = (days: number) =>
  days === 1
    ? 'يوم واحد مقفول'
    : days === 2
      ? 'يومين مقفولين'
      : `${n(days)} ${days <= 10 ? 'أيام مقفولة' : 'يوم مقفول'}`;

function BranchNumbers({ data }: { data: BranchShiftPageData }) {
  const t = targetProgress(data);
  const f = followupsProgress(data);
  const day = data.sales.days[data.sales.days.length - 1];
  const dayOpen = Boolean(day && t.open.some((d) => d.day === day.day));
  const { followups, shortage } = data;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="md:col-span-2">
        <Card title="التارجت">
          {t.target ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <BigNumber value={money(t.done)} of={`من ${money(t.target)}`} />
                <b className="text-2xl" style={{ color: 'var(--dawaa-theme-heading)' }}>
                  {pct(t.percent ?? 0)}
                </b>
              </div>
              <Bar percent={t.percent ?? 0} label="المتحقق من التارجت" />
              <p className="dawaa-caption mb-3 text-xs font-bold">
                المفروض نكون وصلنا {pct(t.due)}
                {t.through ? ` لحد ${shortDay(t.through)}` : ''}
              </p>
              <Expected pace={t} show={money} />
            </>
          ) : (
            <p className="mb-3 text-sm font-bold">
              تارجت الدورة لسه ماتسجلش. اتحقق {money(t.done)}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Figure
              label="الباقي"
              value={t.target ? money(t.remaining) : '-'}
              hint={`${n(t.daysLeft)} يوم`}
            />
            <Figure label="المطلوب كل يوم" value={t.target ? money(t.perDay) : '-'} />
            <Figure
              label={
                day && day.day !== data.today ? `مبيعات ${shortDay(day.day)}` : 'مبيعات النهارده'
              }
              value={day ? money(day.total) : 'لسه'}
              hint={
                day
                  ? `${n(day.invoices)} فاتورة${dayOpen ? ' · لسه ماتقفلش ومش محسوب' : ''}`
                  : 'الفواتير ماترفعتش'
              }
            />
            <Figure
              label="متوسط الفاتورة"
              value={t.average ? money(t.average) : '-'}
              hint={
                data.previous_average
                  ? `الدورة اللي فاتت ${money(data.previous_average)}`
                  : undefined
              }
            />
          </div>
          <p className="dawaa-caption mt-2 text-xs font-bold">
            من الفواتير المرفوعة. آخر رفع: {timeLabel(data.sales.updated_at)}
          </p>
        </Card>
      </div>
      <Card title="المتابعات">
        <BigNumber value={n(f.done)} of={`من ${n(FOLLOWUPS_TARGET)}`} />
        <Bar percent={f.percent ?? 0} label="المتحقق من المتابعات" />
        <p className="dawaa-caption text-xs font-bold">المفروض نكون وصلنا {pct(f.due)}</p>
        <Expected pace={f} show={(v) => `${n(v)} متابعة`} />
        {f.open.map((d) => (
          <p key={d.day} className="dawaa-caption text-xs font-bold">
            {shortDay(d.day)}: {n(d.value)} متابعة، اليوم ماترفعش كامل ومش محسوب
          </p>
        ))}
        <p className="dawaa-caption text-xs font-bold">
          {followups.updated_at
            ? `آخر رفع: ${timeLabel(followups.updated_at)}`
            : 'لسه ماتسجلش حاجة'}
        </p>
      </Card>
      <Card title="عجز الرصيد">
        <BigNumber
          value={money(shortage.total)}
          of={shortage.invoices ? `${n(shortage.invoices)} فاتورة` : undefined}
        />
        <p className="dawaa-caption mt-2 text-xs font-bold">
          اللي اتسجل على كود ٥ من أول الدورة · الدورة اللي فاتت كلها {money(shortage.previous)}
        </p>
        {shortage.rows.length ? (
          <details className="mt-2 text-sm font-bold">
            <summary className="cursor-pointer underline">آخر اللي اتسجل</summary>
            <ul className="mt-2 space-y-1">
              {shortage.rows.map((r) => (
                <li
                  key={`${r.day}|${r.invoice_number}`}
                  className="grid grid-cols-[1fr_1fr_auto] gap-2"
                >
                  <span>{shortDay(r.day)}</span>
                  <span>{r.seller_name}</span>
                  <span>{money(r.amount)}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </Card>
    </div>
  );
}

const CANCEL_WITHIN_MS = 3 * 36e5;

/** Withdraws a handover entered by mistake, with the PIN of whoever entered it. */
function CancelShift({
  handover: h,
  needsPin,
  onDone,
}: {
  handover: NonNullable<Slot['handover']>;
  needsPin: boolean;
  onDone: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (
    h.source !== 'app' ||
    !h.recorded_at ||
    Date.now() - Date.parse(h.recorded_at) >= CANCEL_WITHIN_MS
  )
    return null;
  if (!open)
    return (
      <button
        type="button"
        className="mt-2 text-xs font-black underline"
        onClick={() => setOpen(true)}
      >
        فيه غلطة في التسليم؟
      </button>
    );
  const cancel = async () => {
    if (!reason.trim()) return setError('اكتب السبب');
    if (needsPin && !pin.trim()) return setError('اكتب الرقم السري');
    setBusy(true);
    setError('');
    try {
      await cancelBranchShift(h.id, reason, pin);
      onDone('التسليم اتلغى، سجّله من جديد');
    } catch (e) {
      setError(branchShiftError(e));
      setPin('');
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 space-y-2">
      <label className="block text-sm font-bold">
        إيه الغلطة؟ التسليم هيتلغي ويتسجل من جديد
        <input
          className="dawaa-input mt-1 w-full"
          value={reason}
          maxLength={300}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      {needsPin ? (
        <PinField
          id={`cancel-pin-${h.id}`}
          label={`الرقم السري بتاع ${h.submitted_by}`}
          value={pin}
          onChange={setPin}
        />
      ) : null}
      <ErrorLine text={error} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          className="dawaa-button-primary"
          onClick={() => void cancel()}
        >
          إلغاء التسليم
        </button>
        <button
          type="button"
          disabled={busy}
          className="dawaa-button-secondary"
          onClick={() => setOpen(false)}
        >
          رجوع
        </button>
      </div>
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t pt-3" style={{ borderColor: 'var(--dawaa-theme-border)' }}>
      <h3 className="mb-2 text-base font-black" style={{ color: 'var(--dawaa-theme-heading)' }}>
        {title}
      </h3>
      {children}
    </section>
  );
}

function HandoverForm({
  data,
  slots,
  auto,
  picked,
  onPick,
  needsPin,
  onDone,
  onDirty,
}: {
  data: BranchShiftPageData;
  auto: Slot | null;
  /** A forgotten shift chosen by hand; null follows the clock. */
  picked: string | null;
  onPick: (key: string | null) => void;
  needsPin: boolean;
  slots: Slot[];
  onDone: (text: string) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const choices = slots.filter((s) => s.status === 'open' || s.status === 'late');
  const autoKey = auto ? slotKeyOf(auto) : '';
  // Once someone starts typing, the clock must not move their numbers to the next shift.
  const [held, setHeld] = useState<string | null>(null);
  const slotKey = picked ?? held ?? autoKey;
  const [who, setWho] = useState('');
  const [pin, setPin] = useState('');
  const [totalText, setTotalText] = useState('');
  const [amounts, setAmounts] = useState(EMPTY_AMOUNTS);
  const [expenses, setExpenses] = useState<
    { category: string; description: string; amount: string }[]
  >([]);
  const [checks, setChecks] = useState(EMPTY_CHECKS);
  const [notes, setNotes] = useState('');
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const dirty = Boolean(
    who || notes || totalText || expenses.length || Object.values(amounts).some(Boolean)
  );
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const startKey = useRef(autoKey);
  startKey.current = autoKey;
  useEffect(() => setHeld(dirty ? startKey.current : null), [dirty]);

  const slot = choices.find((s) => slotKeyOf(s) === slotKey) ?? null;
  const forgotten = choices.filter((s) => slotKeyOf(s) !== slotKey && slotKeyOf(s) !== autoKey);
  const parsed = Object.fromEntries(
    PAYMENTS.map(([key]) => [key, readAmount(amounts[key])])
  ) as Record<PaymentKey, number | null>;
  const spent = expenses.reduce((sum, e) => sum + (readAmount(e.amount) ?? 0), 0);
  const total = readAmount(totalText);
  const gap = paymentGap(total ?? 0, Object.values(parsed));
  const gapText = !totalText.trim()
    ? 'اكتب الإجمالي الأول'
    : gap > 0
      ? `فاضل ${exact(gap)} من الإجمالي`
      : gap < 0
        ? `التفاصيل زيادة عن الإجمالي بـ ${exact(-gap)}`
        : 'التفاصيل مظبوطة على الإجمالي';
  const toHand = (parsed.cash ?? 0) - spent;

  const forgottenPicker = forgotten.length ? (
    <label className="block text-sm font-bold">
      شيفت اتنسي؟
      <select className="dawaa-input mt-1 w-full" value="" onChange={(e) => onPick(e.target.value)}>
        <option value="">اختار الشيفت اللي اتنسي</option>
        {forgotten.map((s) => (
          <option key={slotKeyOf(s)} value={slotKeyOf(s)}>
            {shiftWithDay(s.day, s.shift)}
          </option>
        ))}
      </select>
    </label>
  ) : null;
  if (!slot && !dirty) {
    const next = nextOpening(data.today);
    return (
      <Card title="تسليم الشيفت">
        <p className="mb-3 text-sm font-bold">
          مفيش شيفت مستني تسليم دلوقتي.
          {next
            ? ` تسليم ${next.shift} هيفتح هنا لوحده الساعة ${clockLabel(next.at.toISOString())}.`
            : ''}
        </p>
        {forgottenPicker}
      </Card>
    );
  }

  const problem = () => {
    if (!slot) return 'الشيفت ده اتسلّم خلاص. حدّث الصفحة';
    if (!who) return 'اختار اسمك الأول';
    if (needsPin && !data.people.find((p) => p.id === who)?.has_pin)
      return branchShiftError('no_pin');
    if (!totalText.trim()) return 'اكتب إجمالي الشيفت';
    if (total === null) return 'راجع إجمالي الشيفت';
    const bad = PAYMENTS.find(([key]) => parsed[key] === null);
    if (bad) return `راجع مبلغ ${bad[1]}`;
    if (gap) return gapText;
    if (expenses.some((e) => !e.description.trim() || !(readAmount(e.amount) ?? 0)))
      return 'كل مصروف لازم يكون له مبلغ وسبب';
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
    if (!slot || busy) return;
    if (needsPin && !pin.trim()) return setError('اكتب رقمك السري');
    setBusy(true);
    setError('');
    try {
      await submitBranchShift(
        data.branch,
        {
          shift_type: slot.shift,
          shift_date: slot.day,
          staff_id: who,
          ...(parsed as Record<PaymentKey, number>),
          expenses: expenses.map((e) => ({ ...e, amount: readAmount(e.amount) ?? 0 })),
          checklist: checks as Record<ChecklistKey, boolean>,
          notes,
        },
        pin
      );
      onDirty(false);
      onDone(`شيفت ${shiftWithDay(slot.day, slot.shift)} اتسلّم`);
    } catch (e) {
      setError(branchShiftError(e));
      setPin('');
      setBusy(false);
    }
  };

  if (review && slot)
    return (
      <Card title="راجع قبل التسليم">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure label="الشيفت" value={shiftWithDay(slot.day, slot.shift)} />
          <Figure label="بيسلّم" value={data.people.find((p) => p.id === who)?.name ?? '-'} />
          <Figure
            label="إجمالي الشيفت"
            value={exact(total ?? 0)}
            hint={PAYMENTS.filter(([key]) => parsed[key])
              .map(([key, label]) => `${label} ${exact(parsed[key] ?? 0)}`)
              .join(' · ')}
          />
          <Figure
            label="كاش يتسلّم"
            value={exact(toHand)}
            hint={spent ? `بعد مصروفات ${exact(spent)}` : undefined}
          />
        </div>
        {needsPin ? (
          <div className="mt-3 max-w-xs">
            <PinField
              id="handover-pin"
              label={`الرقم السري بتاع ${data.people.find((p) => p.id === who)?.name}`}
              value={pin}
              onChange={setPin}
              onEnter={() => void send()}
            />
          </div>
        ) : null}
        <ErrorLine text={error} />
        <div className="flex gap-3">
          <button
            type="button"
            disabled={busy}
            className="dawaa-button-primary"
            onClick={() => void send()}
          >
            {busy ? 'بيتسجل…' : 'تمام، سلّم الشيفت'}
          </button>
          <button
            type="button"
            disabled={busy}
            className="dawaa-button-secondary"
            onClick={() => {
              setPin('');
              setError('');
              setReview(false);
            }}
          >
            رجوع
          </button>
        </div>
      </Card>
    );

  return (
    <Card title="تسليم الشيفت">
      <div className="mb-3 grid items-end gap-3 sm:grid-cols-2">
        <div className="rounded-xl p-3" style={{ background: 'var(--dawaa-theme-surface-raised)' }}>
          <p className="dawaa-caption text-xs font-bold">
            {picked ? 'شيفت اتنسي' : 'الشيفت اللي بيتسلّم دلوقتي'}
          </p>
          <p
            className="mt-1 flex flex-wrap items-center gap-2 text-xl font-black"
            style={{ color: 'var(--dawaa-theme-heading)' }}
          >
            {slot ? shiftWithDay(slot.day, slot.shift) : 'اتسلّم خلاص'}
            {slot?.status === 'late' ? (
              <span className="dawaa-badge dawaa-badge--danger">متأخر</span>
            ) : null}
          </p>
          {picked ? (
            <button
              type="button"
              className="mt-1 text-sm font-black underline"
              onClick={() => onPick(null)}
            >
              رجوع للشيفت الحالي
            </button>
          ) : null}
        </div>
        {forgottenPicker}
      </div>
      <div className="space-y-4">
        <Step title="١. مين بيسلّم؟">
          <PersonSearch
            id="handover-person"
            label="الاسم"
            value={who}
            people={data.people}
            onChange={setWho}
          />
        </Step>
        <Step title="٢. الفلوس">
          <label className="block text-sm font-bold sm:max-w-xs">
            إجمالي الشيفت
            <input
              className="dawaa-input mt-1 w-full text-lg font-black"
              inputMode="decimal"
              value={totalText}
              placeholder="0"
              aria-invalid={total === null}
              onChange={(e) => setTotalText(e.target.value)}
            />
          </label>
          <p className="mb-2 mt-3 text-sm font-bold">عبارة عن</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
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
          <p
            role="status"
            className="mt-2 text-sm font-black"
            style={{
              color: !totalText.trim()
                ? 'var(--dawaa-theme-muted)'
                : gap
                  ? 'var(--dawaa-status-warning-text)'
                  : 'var(--dawaa-status-success-text)',
            }}
          >
            {gapText}
          </p>
          <div className="mt-3 space-y-2">
            {expenses.map((e, i) => {
              const change = (patch: Partial<typeof e>) =>
                setExpenses((list) =>
                  list.map((item, j) => (j === i ? { ...item, ...patch } : item))
                );
              return (
                <div
                  key={i}
                  className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:grid-cols-[9rem_8rem_1fr_auto]"
                >
                  <select
                    aria-label="نوع المصروف"
                    className="dawaa-input"
                    value={e.category}
                    onChange={(x) => change({ category: x.target.value })}
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                  <input
                    aria-label="مبلغ المصروف"
                    className="dawaa-input"
                    inputMode="decimal"
                    placeholder="المبلغ"
                    value={e.amount}
                    onChange={(x) => change({ amount: x.target.value })}
                  />
                  <input
                    aria-label="سبب المصروف"
                    className="dawaa-input order-last col-span-3 sm:order-none sm:col-span-1"
                    placeholder={e.category === 'سلف' ? 'السلفة لمين؟' : 'لإيه؟'}
                    maxLength={200}
                    value={e.description}
                    onChange={(x) => change({ description: x.target.value })}
                  />
                  <button
                    type="button"
                    aria-label="شيل المصروف"
                    onClick={() => setExpenses((list) => list.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              className="inline-flex items-center gap-1 text-sm font-black underline"
              onClick={() =>
                setExpenses((list) => [...list, { category: 'سلف', description: '', amount: '' }])
              }
            >
              <Plus size={16} /> مصروف اتدفع من الدرج
            </button>
          </div>
          {spent ? (
            <div className="mt-3" aria-live="polite" aria-atomic="true">
              <Figure
                label="كاش يتسلّم"
                value={exact(toHand)}
                hint={`الكاش اللي فوق ناقص مصروفات ${exact(spent)}`}
              />
            </div>
          ) : null}
        </Step>
        <Step title="٣. بنود التسليم">
          <div className="space-y-2">
            {CHECKLIST.map(([key, label]) => (
              <div
                key={key}
                role="group"
                aria-label={label}
                className="flex items-center justify-between gap-3"
              >
                <span className="text-sm font-bold">{label}</span>
                <span className="flex shrink-0 gap-2">
                  {(
                    [
                      ['أيوه', true],
                      ['لأ', false],
                    ] as const
                  ).map(([text, value]) => (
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
        </Step>
        <Step title="٤. ملاحظات للي بعدك">
          <textarea
            aria-label="ملاحظات للي بعدك"
            className="dawaa-input w-full"
            rows={2}
            maxLength={1000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="أوردر مستني، صنف ناقص، عميل هيرجع…"
          />
        </Step>
      </div>
      <ErrorLine text={error} />
      <button type="button" className="dawaa-button-primary w-full" onClick={next}>
        راجع وسلّم
      </button>
    </Card>
  );
}

const refused = (h: NonNullable<Slot['handover']>) =>
  CHECKLIST.filter(([key]) => h.checklist?.[key] === false).map(([, label]) => label);

function RecentShifts({
  slots,
  today,
  needsPin,
  onDone,
}: {
  slots: Slot[];
  today: string;
  needsPin: boolean;
  onDone: (text: string) => void;
}) {
  return (
    <Card title="آخر الشيفتات">
      <div className="space-y-4">
        {slotsByDay(slots).map(({ day, slots: list, total }) => (
          <section key={day} aria-label={shortDay(day)}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-black" style={{ color: 'var(--dawaa-theme-heading)' }}>
                {day === today ? 'النهارده · ' : day === shiftDay(today, -1) ? 'إمبارح · ' : ''}
                {shortDay(day)}
              </h3>
              {total ? (
                <span className="dawaa-caption text-xs font-bold">
                  إجمالي المتسلّم {money(total)}
                </span>
              ) : null}
            </div>
            <ul className="grid gap-2 sm:grid-cols-3">
              {list.map((s) => {
                const look = SLOT_LOOK[s.status];
                const Icon = look.icon;
                const h = s.handover;
                return (
                  <li
                    key={s.shift}
                    className="rounded-xl border p-3 text-sm font-bold"
                    style={{ borderColor: 'var(--dawaa-theme-border)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <b>{s.shift}</b>
                      <span className={`dawaa-badge ${look.tone} inline-flex items-center gap-1`}>
                        <Icon size={13} /> {look.text}
                      </span>
                    </div>
                    {h ? (
                      <>
                        <p
                          className="mt-2 text-lg font-black"
                          style={{ color: 'var(--dawaa-theme-heading)' }}
                        >
                          {money(h.total_sales)}
                        </p>
                        <p className="dawaa-caption text-xs">
                          سلّمه {h.submitted_by} {clockLabel(h.recorded_at)}
                        </p>
                        {breakdown(h).length ? (
                          <p className="mt-1 text-xs">
                            {breakdown(h)
                              .map((p) => `${p.label} ${money(p.amount)}`)
                              .join(' · ')}
                          </p>
                        ) : null}
                        {h.cash_handover != null && h.total_expenses ? (
                          <p className="dawaa-caption text-xs">
                            كاش اتسلّم {money(h.cash_handover)}
                          </p>
                        ) : null}
                        {refused(h).length ? (
                          <p
                            className="mt-1 text-xs"
                            style={{ color: 'var(--dawaa-status-warning-text)' }}
                          >
                            «لأ» على: {refused(h).join('، ')}
                          </p>
                        ) : null}
                        {h.notes ? <p className="mt-1 text-xs">ملاحظة: {h.notes}</p> : null}
                        <CancelShift handover={h} needsPin={needsPin} onDone={onDone} />
                      </>
                    ) : s.status === 'late' ? (
                      <p className="dawaa-caption mt-2 text-xs">{duty(s)}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Card>
  );
}

const SLOT_LOOK: Record<Slot['status'], { text: string; tone: string; icon: typeof Clock }> = {
  done: { text: 'اتسلّم', tone: 'dawaa-badge--success', icon: CheckCircle2 },
  late: { text: 'ماتسلمش', tone: 'dawaa-badge--danger', icon: AlertTriangle },
  open: { text: 'مستني التسليم', tone: 'dawaa-badge--info', icon: Clock },
  upcoming: { text: 'لسه', tone: 'dawaa-badge--neutral', icon: Clock },
};

export default function BranchShift() {
  const { user } = useAuth();
  const own = branchShiftAccountBranch(user?.id);
  const [params, setParams] = useSearchParams();
  const asked = params.get('branch');
  const branch =
    own ?? (SHIFT_HANDOVER_BRANCHES.find((b) => b === asked) || SHIFT_HANDOVER_BRANCHES[0]);
  const [data, setData] = useState<BranchShiftPageData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState('');
  const [version, setVersion] = useState(0);
  const request = useRef(0);
  const dirty = useRef(false);
  const [picked, setPicked] = useState<string | null>(null);
  const form = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    try {
      const result = await loadBranchShiftPage(branch);
      if (id !== request.current) return;
      setData(result);
      setError('');
    } catch (e) {
      if (id === request.current)
        setError(branchShiftError(e).replace('ماتسجلش. ', 'الصفحة ماحملتش. '));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [branch]);

  useEffect(() => {
    setData(null);
    setDone('');
    setPicked(null);
    void load();
  }, [load]);
  // The branch screen stays open for days: read it again every ten minutes while it shows (and on coming back to
  // it), so the day and the shift on offer are never yesterday's. Never over a half-typed form.
  useEffect(() => {
    let last = Date.now();
    const back = () => {
      if (document.visibilityState !== 'visible' || dirty.current || Date.now() - last < 10 * 6e4)
        return;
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

  // A shift goes missing by the clock, not by a reload.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 6e4);
    return () => window.clearInterval(timer);
  }, []);
  const slots = useMemo(() => (data ? shiftSlots(data, now) : []), [data, now]);

  // The chime is for the branch's own screen. It reads the page again first: the shift may have been handed over
  // from another device, and the names of who was on duty come with it.
  const [sound, setSound] = useState(chimeReady);
  const reminded = useRef('');
  useEffect(() => {
    const unlock = () => void unlockChime().then(setSound);
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);
  useEffect(() => {
    // Until someone clicks, a reminder would be spent in silence.
    if (!own || !data || !sound) return;
    const due = dueReminder(slots, data, now);
    if (!due || reminded.current === due.key || dirty.current) return;
    reminded.current = due.key;
    void loadBranchShiftPage(branch)
      .catch(() => data)
      .then((fresh) => {
        if (fresh.branch !== branch || dirty.current) return;
        setData(fresh);
        if (dueReminder(shiftSlots(fresh), fresh)) playChime();
      });
  }, [own, data, slots, now, branch, sound]);
  const onDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  const finish = useCallback(
    (text: string) => {
      setDone(text);
      setPicked(null);
      void load().then(() => setVersion((v) => v + 1));
    },
    [load]
  );
  const pick = useCallback((key: string | null) => {
    setPicked(key);
    if (key) form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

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
          <button
            type="button"
            className="dawaa-button-secondary"
            onClick={() =>
              void unlockChime().then((ready) => {
                setSound(ready);
                playChime();
              })
            }
          >
            <Bell size={16} /> {sound ? 'جرّب صوت التنبيه' : 'شغّل صوت التنبيه'}
          </button>
          <button
            type="button"
            className="dawaa-button-secondary"
            disabled={loading}
            onClick={() => void load()}
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}{' '}
            تحديث
          </button>
        </div>
      </header>
      {done ? (
        <p
          role="status"
          className="dawaa-badge dawaa-badge--success w-full justify-center p-3 text-sm"
        >
          {done}
        </p>
      ) : null}
      {error ? <ErrorLine text={error} /> : null}
      {data ? (
        <>
          <MissingShifts slots={slots} onPick={pick} />
          <BranchNumbers data={data} />
          <div ref={form} className="scroll-mt-20">
            <HandoverForm
              key={`${data.branch}-${version}`}
              data={data}
              slots={slots}
              auto={defaultSlot(slots, data.closes, now)}
              picked={picked}
              onPick={pick}
              needsPin={Boolean(own)}
              onDone={finish}
              onDirty={onDirty}
            />
          </div>
          <RecentShifts slots={slots} today={data.today} needsPin={Boolean(own)} onDone={finish} />
        </>
      ) : loading ? (
        <p className="py-16 text-center text-sm font-bold">بنحمّل أرقام الفرع…</p>
      ) : null}
    </div>
  );
}
