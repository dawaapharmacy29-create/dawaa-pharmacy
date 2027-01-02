import { useEffect, useRef, useState } from 'react';
import { cairoToday } from '@/lib/youssefConversation';
import { date, number as n, outcome, short } from '@/lib/youssefMorning';
import { addDays } from '@/lib/youssefFullReview';
import {
  comparison,
  measures,
  metricValue,
  stockSignal,
  type Metric,
  type ManagementPlan,
  type RecordEntry,
} from '@/lib/youssefManagement';
import { decisionMemory, recordLesson, type MorningData } from '@/lib/youssefWorkspaceStore';
import { button } from './ReplyTools';

const panel = 'dawaa-card space-y-3 rounded-2xl p-3 text-sm leading-6';
const caption = 'dawaa-caption text-xs leading-5';
const input = 'dawaa-input block w-full min-w-0 rounded-xl p-2 text-sm';
const primary = button + ' yw-btn--on';
const localDay = (s: string) =>
  new Date(s).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' });
const range = (end: string) => date(addDays(end, -6)) + ' – ' + date(end);

export type Track = (plan: ManagementPlan, metric: Metric, title: string, details: string) => void;
export function DecisionPlan({
  plan: p,
  data,
  busy,
  save,
  history,
  allowCodes,
}: {
  plan: ManagementPlan;
  data: MorningData | null;
  busy: boolean;
  save: Track;
  history: () => void;
  allowCodes: boolean;
}) {
  const [metric, setMetric] = useState<Metric>(p.metric);
  const [decision, setDecision] = useState(p.proposal);
  const stock = stockSignal(p, data);
  const prior = data?.prior?.find(
    (x) => x.benchmark?.branch === p.branch && x.benchmark.metric === metric,
  );
  const active = data?.hidden.some((x) => x.key === 'review:metric:' + p.branch + ':' + metric);
  const title = short(p.branch) + ' · متابعة ' + measures[metric];
  const today = cairoToday();
  const stale = p.day !== today;
  const details = [decision.trim(), p.evidence, ...p.signals, stock].filter(Boolean).join('\n');
  return (
    <article className={panel}>
      <strong className="dawaa-title">{p.headline}</strong>
      <p className="whitespace-pre-line">{p.evidence}</p>
      <details>
        <summary className="cursor-pointer font-bold">إيه اللي أراجعه؟</summary>
        <p className={caption}>
          حسبت أثر تغيّر العدد بمتوسط الأسبوع السابق، والباقي أثر تغيّر المتوسط. ده تفسير حسابي. سبب
          تغيّر سلوك العميل محتاج مراجعة.
        </p>
        {[...p.signals, stock].filter(Boolean).map((x) => (
          <p className="mt-2 break-words border-t pt-2" key={x}>
            {x}
          </p>
        ))}
      </details>
      <p>
        <b>اقتراحي</b> · {p.proposal}
      </p>
      {prior && (
        <div className="rounded-xl border p-2">
          <b>
            آخر قرار لنفس المؤشر في {short(p.branch)} · {localDay(prior.created_at)}
          </b>
          <p className="break-words">{prior.details.split('\n')[0]}</p>
          <p>{comparison(prior, today)}</p>
          {prior.result &&
            'invoices' in prior.result &&
            prior.result[metric] < prior.benchmark[metric] && (
              <p>المؤشر قلّ بعد القرار ده. راجع اللي اتنفّذ وغيّر خطوة واحدة قبل تكراره.</p>
            )}
          {prior.lesson && (
            <p className="whitespace-pre-line break-words">ملاحظتك · {prior.lesson}</p>
          )}
          <button type="button" onClick={history} className={button}>
            افتح سجل القرارات
          </button>
        </div>
      )}
      <details className="space-y-2">
        <summary className="cursor-pointer font-bold">اختار قرارك ومؤشر المتابعة</summary>
        <label className="block">
          قراري الخاص
          <textarea
            className={input}
            value={decision}
            rows={3}
            maxLength={650}
            disabled={busy}
            onChange={(e) => setDecision(e.target.value)}
          />
        </label>
        <label className="block">
          هنقيس إيه؟
          <select
            className={input}
            value={metric}
            disabled={busy}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {(Object.keys(measures) as Metric[])
              .filter((k) => allowCodes || k !== 'coding')
              .map((k) => (
                <option key={k} value={k}>
                  {measures[k]}
                </option>
              ))}
          </select>
        </label>
        <p className={caption}>
          هقارن {range(addDays(p.day, -1))} مع {range(addDays(p.day, 7))} بعد اكتمال الرفع. يوم
          القرار خارج الحساب.
        </p>
        {stale ? (
          <p role="alert">اليوم اتغيّر. حدّث المراجعة.</p>
        ) : active ? (
          <p>فيه قرار على نفس المؤشر قيد المتابعة.</p>
        ) : (
          <button
            type="button"
            disabled={!data || busy || decision.trim().length < 3 || details.length > 1800}
            className={primary}
            onClick={() => save(p, metric, title, details)}
          >
            احفظ وتابع النتيجة
          </button>
        )}
      </details>
    </article>
  );
}

function MemoryEntry({
  entry: d,
  today,
  allowCodes,
}: {
  entry: RecordEntry;
  today: string;
  allowCodes: boolean;
}) {
  const [lesson, setLesson] = useState(d.lesson ?? '');
  const [state, status] = useState<'idle' | 'saving' | 'done' | 'failed'>('idle');
  const b = d.benchmark;
  const result = d.result;
  const measured = result && 'invoices' in result && result.end === b?.until ? result : null;
  const stock = result && 'stock' in result ? result.stock : null;
  const summary = b
    ? comparison(d, today)
    : d.stock_day
      ? stock
        ? 'آخر رصيد اتقاس يوم ' + date(result.end)
        : today > addDays(d.created_at.slice(0, 10), 15)
          ? 'مفيش قياس متاح'
          : 'مستني رصيد بعد يوم القرار'
      : 'متابعة بملاحظتك';
  async function save() {
    status('saving');
    try {
      await recordLesson(d.id, lesson);
      status('done');
    } catch {
      status('failed');
    }
  }
  return (
    <details className={panel}>
      <summary className="cursor-pointer break-words font-bold">
        {d.title} · {localDay(d.created_at)}
        <span className="block pt-1 font-normal">{summary}</span>
      </summary>
      <p className="whitespace-pre-line break-words">{d.details}</p>
      {b && (
        <>
          <p>
            قبل القرار · {range(b.end)}
            <br />
            بعده · {range(b.until)}
          </p>
          <div className="grid grid-cols-3 gap-2 rounded-xl border p-2 text-xs leading-5">
            <strong>المؤشر</strong>
            <strong>قبل</strong>
            <strong>بعد</strong>
            {(Object.keys(measures) as Metric[])
              .filter((k) => allowCodes || k !== 'coding')
              .map((k) => (
                <div key={k} className="contents">
                  <span>{measures[k]}</span>
                  <span>{metricValue(k, b[k])}</span>
                  <span>{measured ? metricValue(k, measured[k]) : '—'}</span>
                </div>
              ))}
          </div>
        </>
      )}
      {d.lines.map((l) => (
        <div key={l.code} className="rounded-lg border p-2">
          <bdi>{l.name}</bdi> · <bdi>{l.code}</bdi>
          <p>
            قبل القرار · {n(l.baseline)} {d.stock_day && 'يوم ' + date(d.stock_day)}
          </p>
          {stock && <strong>{outcome({ ...l, current_qty: stock[l.code] ?? null })}</strong>}
        </div>
      ))}
      <label className="block">
        اتعلمت إيه من القرار؟
        <textarea
          rows={2}
          className={input}
          maxLength={800}
          value={lesson}
          disabled={state === 'saving'}
          onChange={(e) => {
            setLesson(e.target.value);
            status('idle');
          }}
        />
      </label>
      <button
        type="button"
        disabled={state === 'saving'}
        className={button}
        onClick={() => void save()}
      >
        احفظ الملاحظة
      </button>
      {state === 'done' && <p role="status">اتحفظت في سجلّك.</p>}
      {state === 'failed' && <p role="alert">تعذّر الحفظ. جرّب تاني.</p>}
    </details>
  );
}

export function DecisionMemory({ branch, allowCodes }: { branch: string; allowCodes: boolean }) {
  const [draft, setDraft] = useState('');
  const [query, search] = useState('');
  const [ids, pages] = useState<(string | null)[]>([null]);
  const [rows, list] = useState<RecordEntry[] | null>(null);
  const [failed, error] = useState(false);
  const [version, reload] = useState(0);
  const seq = useRef(0);
  const today = cairoToday();
  useEffect(() => {
    const id = ++seq.current;
    list(null);
    error(false);
    void decisionMemory(branch, query, ids[ids.length - 1])
      .then((r) => {
        if (id === seq.current) list(r);
      })
      .catch(() => {
        if (id === seq.current) error(true);
      });
    return () => {
      seq.current++;
    };
  }, [branch, query, ids, version]);
  return (
    <section className="space-y-3" aria-label="ذاكرة القرارات">
      <div className={panel}>
        <strong>نتائج قراراتي · {branch || 'الفرعين'}</strong>
        <p className={caption}>
          القرارات المحفوظة حتى بعد انتهاء المتابعة. التغيير وحده ما يثبتش إن القرار هو السبب.
          القياس كل ٣ ساعات، وأحدث رصيد خلال ١٤ يوم بعد القرار. المؤجّل واللي رجعت فيه مش ظاهرين
          هنا.
        </p>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            search(draft.trim());
            pages([null]);
          }}
        >
          <input
            type="search"
            aria-label="ابحث في قراراتي"
            placeholder="قرار أو ملاحظة أو كود صنف"
            className={input}
            maxLength={100}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className={button}>بحث</button>
        </form>
      </div>
      {failed ? (
        <p role="alert">
          تعذّر تحميل السجل.{' '}
          <button type="button" className={button} onClick={() => reload((x) => x + 1)}>
            حاول تاني
          </button>
        </p>
      ) : !rows ? (
        <p role="status">براجع سجلّك…</p>
      ) : rows.length === 0 ? (
        <p>مفيش قرارات محفوظة للاختيار ده.</p>
      ) : (
        rows
          .slice(0, 20)
          .map((d) => <MemoryEntry key={d.id} entry={d} today={today} allowCodes={allowCodes} />)
      )}
      <div className="flex flex-wrap gap-2">
        {ids.length > 1 && (
          <button type="button" className={button} onClick={() => pages(ids.slice(0, -1))}>
            الأحدث
          </button>
        )}
        {rows?.length > 20 && (
          <button type="button" className={button} onClick={() => pages([...ids, rows[19].id])}>
            الأقدم
          </button>
        )}
      </div>
    </section>
  );
}
