import { useState } from 'react';
import type { AccountantTransaction } from '@/lib/accountantReport';
import {
  collection,
  eligible,
  parseCents,
  possiblePeer,
  receipt,
  reviewNames,
  side,
  totals,
  type Action,
  type ReviewModel,
  type ReviewedDay,
  type ReviewItem,
} from '@/lib/purchaseReview/cashReviews';

const money = (n: number) => (n / 100).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج';
const dateTime = (value: string) =>
  new Date(value).toLocaleString('ar-EG', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Africa/Cairo',
  });
export type ReviewActions = {
  model: ReviewModel;
  canEdit: boolean;
  saving: boolean;
  save: (a: Action) => Promise<boolean>;
};
type Props = ReviewActions & { day: ReviewedDay; inspect: (t: AccountantTransaction) => void };

export function ReviewProgress({ days, history }: { days: ReviewedDay[]; history: () => void }) {
  const values = totals(days);
  const count = days.filter((d) => d.records.length).length;
  return (
    <div className="border-b pb-3 mb-3 space-y-2 dawaa-theme-border">
      {(
        [
          ['short', 'تسليم بندوّر على توريده'],
          ['extra', 'توريد بندوّر على مصدره'],
          ['other', 'فروق الفواتير والدرج'],
        ] as const
      ).map(([k, label]) => {
        const { done, left } = values[k];
        if (!done && !left) return null;
        return (
          <div key={k} className="flex flex-wrap justify-between gap-x-3">
            <span>{label}</span>
            <span>
              اتفسّر {money(done)} · <strong>باقي {money(left)}</strong>
            </span>
          </div>
        );
      })}
      <div className="flex justify-between flex-wrap items-center gap-2">
        <p className="dawaa-caption text-xs">
          حسب اليوم ووسيلة الدفع للأيام القابلة للمقارنة. ما تجمعش السطور، نفس الفلوس ممكن تظهر في
          يومين.
        </p>
        {!!count && (
          <button type="button" className="treasury-button" onClick={history}>
            سجل المراجعات ({count.toLocaleString('ar-EG')} يوم)
          </button>
        )}
      </div>
    </div>
  );
}

function LinkForm({
  day,
  model,
  saving,
  save,
  inspect,
  item,
  close,
}: Props & { item: ReviewItem; close: () => void }) {
  const s = item.subject;
  const [note, setNote] = useState(''),
    [value, setValue] = useState(''),
    [query, setQuery] = useState(''),
    [id, setId] = useState('');
  const [paired, setPaired] = useState(false);
  const [date, setDate] = useState(s.date);
  const [noteOnly, setNoteOnly] = useState(!item.left || item.blocked);
  const current = model.ledger.get(id);
  const chosen = current && eligible(item, day.vault, current) && !noteOnly ? current : null;
  const peer = chosen && possiblePeer(model, item, chosen);
  const amount = parseCents(value),
    limit = chosen
      ? Math.min(item.left, model.available(chosen), peer && paired ? peer.left : item.left)
      : 0;
  const valid = note.trim() && (noteOnly || (chosen && amount && amount <= limit));
  const candidates = noteOnly
    ? []
    : [...model.ledger.values()].filter(
        (t) =>
          (!date || t.date === date) &&
          eligible(item, day.vault, t) &&
          model.available(t) > 0 &&
          [t.id, t.category_name, t.description, t.classification, t.amount, t.date]
            .join(' ')
            .includes(query.trim().replace(/[٠-٩]/g, (n) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(n))))
      );
  const choose = (newId: string) => {
    setId(newId);
    setValue('');
    setPaired(false);
  };
  const commit = async () => {
    if (!valid || saving) return;
    const ok = await save({
      op: 'add',
      id: crypto.randomUUID(),
      vault: day.vault,
      subject: s,
      seen: item.seen,
      cents: noteOnly ? 0 : amount!,
      entry: chosen ? receipt(chosen) : null,
      peer: paired && peer ? peer.subject : null,
      peerSeen: paired && peer ? peer.seen : [],
      note: note.trim(),
    });
    if (ok) close();
  };
  return (
    <fieldset disabled={saving} className="min-w-0 space-y-3">
      {!!item.left && !item.blocked && (
        <label className="flex gap-2 items-center">
          <input
            type="checkbox"
            checked={noteOnly}
            onChange={(e) => {
              setNoteOnly(e.target.checked);
              choose('');
            }}
          />
          ملاحظة فقط، الفرق يفضل مفتوح
        </label>
      )}
      {!noteOnly && (
        <>
          {(!collection(s.kind) || s.gap > 0) && (
            <label className="block">
              تاريخ القيد في الخزنة
              <input
                aria-label="تاريخ القيد"
                className="dawaa-input"
                type="date"
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  choose('');
                }}
              />
              <small className="dawaa-caption">
                لو فيزا، اختار يوم وصولها للبنك. امسح التاريخ للبحث في كل الفترة المحمّلة.
              </small>
            </label>
          )}
          <input
            className="dawaa-input"
            aria-label="بحث عن القيد"
            placeholder="بحث بالمبلغ أو البيان أو رقم القيد"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              choose('');
            }}
          />
          <select
            aria-label="قيد الخزنة"
            className="dawaa-input w-full max-w-full"
            value={id}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">اختار القيد اللي فسّر الفرق</option>
            {candidates.slice(0, 80).map((t) => (
              <option key={t.id} value={t.id}>
                {t.date} · {t.direction === 'in' ? 'وارد' : 'صادر'} {money(receipt(t).cents)} ·{' '}
                {t.category_name || t.classification} {t.description?.slice(0, 40)} ·{' '}
                {t.id.slice(-8)}
              </option>
            ))}
          </select>
          {!candidates.length && (
            <p className="dawaa-caption">
              مفيش قيد متاح بالاختيار ده. راجع البحث والفترة أو سجّل ملاحظة.
            </p>
          )}
          {candidates.length > 80 && <p>ظاهر أول ٨٠ قيد. حدّد البحث أكتر.</p>}
          {chosen && (
            <>
              <button type="button" className="underline" onClick={() => inspect(chosen)}>
                افتح القيد الأصلي · المتاح {money(model.available(chosen))}
              </button>
              {peer && (
                <label className="block">
                  <input
                    type="checkbox"
                    checked={paired}
                    onChange={(e) => setPaired(e.target.checked)}
                  />{' '}
                  نفس التحويل يفسّر كمان توريد زيادة يوم {peer.subject.date} (باقي{' '}
                  {money(peer.left)}). اربط الطرفين مرة واحدة.
                </label>
              )}
              <label className="block">
                المبلغ اللي اتفسّر بالجنيه
                <input
                  className="dawaa-input"
                  aria-label="المبلغ اللي اتفسّر"
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="underline"
                onClick={() => setValue((limit / 100).toFixed(2))}
              >
                استخدم المتاح {money(limit)}
              </button>
              {value && (!amount || amount > limit) ? (
                <p role="alert">
                  اكتب مبلغ أكبر من صفر، في حدود {money(limit)} وبحد أقصى رقمين بعد العلامة العشرية.
                </p>
              ) : amount ? (
                <p>هيفضل للمراجعة {money(item.left - amount)}</p>
              ) : null}
            </>
          )}
        </>
      )}
      <label className="block">
        نتيجة المراجعة
        <textarea
          aria-label="نتيجة المراجعة"
          maxLength={500}
          rows={2}
          className="dawaa-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="اكتب السبب ومرجع الإيصال أو التحويل من غير بيانات حسابات"
        />
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!valid || saving}
          className="treasury-button disabled:opacity-50"
          onClick={commit}
        >
          {saving ? 'جارٍ الحفظ…' : noteOnly ? 'حفظ الملاحظة' : 'تأكيد الربط'}
        </button>
        <button type="button" onClick={close}>
          إلغاء
        </button>
      </div>
    </fieldset>
  );
}

export function CashReviewPanel(props: Props) {
  const { day, canEdit, model, inspect, saving, save } = props;
  const [edit, setEdit] = useState(false),
    [kind, setKind] = useState(''),
    [undo, setUndo] = useState('');
  const item = day.remaining.find((x) => x.subject.kind === kind) ?? day.remaining[0] ?? day.check;
  return (
    <div className="space-y-2">
      {day.items.some((i) => i.done > 0) &&
        day.items
          .filter((i) => i.done > 0)
          .map((i) => (
            <p key={i.subject.kind} className="font-bold">
              {reviewNames[i.subject.kind]} · اتفسّر {money(i.done)} · باقي {money(i.left)}
            </p>
          ))}
      {!!day.records.length && (
        <details open={day.stale || day.resolved || undefined}>
          <summary className="cursor-pointer font-bold">
            نتائج المراجعة ({day.records.length})
          </summary>
          {day.records.map((r) => {
            const entry = r.entry,
              tx = entry && model.ledger.get(entry.id);
            return (
              <div key={r.id} className="my-2 p-3 rounded-xl dawaa-card space-y-1 break-words">
                <strong>
                  {reviewNames[r.subject.kind]} · {r.cents ? money(r.cents) : 'ملاحظة'}{' '}
                  {r.voided
                    ? '· مُلغى'
                    : model.invalid.has(r.id)
                      ? '· غير محسوب، راجع القيد والفترة'
                      : ''}
                </strong>
                <p>{r.note}</p>
                {entry && (
                  <p>
                    {entry.date} · {entry.direction === 'in' ? 'وارد' : 'صادر'} {money(entry.cents)}{' '}
                    · {entry.category || entry.classification} ·{' '}
                    {tx ? (
                      <button type="button" className="underline" onClick={() => inspect(tx)}>
                        فتح القيد {entry.id}
                      </button>
                    ) : (
                      <span>رقم القيد {entry.id}</span>
                    )}
                  </p>
                )}
                {r.peer && (
                  <p>
                    ربط بين {r.subject.date} و{r.peer.date}
                  </p>
                )}
                <p className="dawaa-caption">
                  {r.actor} · {dateTime(r.created)}
                </p>
                {r.voided ? (
                  <p>
                    ألغاه {r.voidedBy || 'مراجع'} · {dateTime(r.voided)}
                  </p>
                ) : (
                  canEdit &&
                  r.cents > 0 &&
                  (undo === r.id ? (
                    <div className="flex gap-2 flex-wrap">
                      <button
                        type="button"
                        className="treasury-button"
                        disabled={saving}
                        onClick={async () => {
                          if (await save({ op: 'void', id: r.id, vault: r.vault })) {
                            setUndo('');
                            setEdit(false);
                          }
                        }}
                      >
                        تأكيد إلغاء الربط{r.peer ? ' في اليومين' : ''}
                      </button>
                      <button type="button" disabled={saving} onClick={() => setUndo('')}>
                        رجوع
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="underline" onClick={() => setUndo(r.id)}>
                      إلغاء الربط وإعادة المراجعة
                    </button>
                  ))
                )}
              </div>
            );
          })}
        </details>
      )}
      {canEdit &&
        !day.resolved &&
        (edit ? (
          <div className="space-y-2 rounded-xl p-3 dawaa-card">
            {day.remaining.length > 0 && (
              <label className="block">
                اختار الفرق
                <select
                  aria-label="اختار الفرق"
                  className="dawaa-input"
                  value={item.subject.kind}
                  onChange={(e) => setKind(e.target.value)}
                >
                  {day.remaining.map((i) => (
                    <option key={i.subject.kind} value={i.subject.kind}>
                      {reviewNames[i.subject.kind]} · {side(i.subject)} · {money(i.left)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {item.blocked && <p>راجع الربط القديم الأول قبل ما تضيف مبلغ جديد.</p>}
            <LinkForm
              {...props}
              key={item.subject.kind + item.subject.basis + item.seen.join()}
              item={item}
              close={() => {
                setEdit(false);
                setKind('');
              }}
            />
          </div>
        ) : (
          <button type="button" className="treasury-button font-bold" onClick={() => setEdit(true)}>
            {day.remaining.length ? 'سجّل نتيجة المراجعة' : 'سجّل ملاحظة'}
          </button>
        ))}
    </div>
  );
}
