import { useEffect, useState } from 'react';
import { Panel, SectionTitle } from '@/components/dashboard/DashboardPrimitives';
import { BRANCH_OWNER, loadInventoryRiskTrends, type InventoryWorkspaceHeader } from '@/lib/inventory/stock';
import {
  comparison,
  completeReading,
  elapsedDays,
  reference,
  riskMetrics,
  riskReadings,
  total,
  type Reading,
  type RiskMetric,
} from '@/lib/inventory/riskTrends';

type Props = {
  branch: string;
  data: InventoryWorkspaceHeader;
  onOpen: (tab: 'dead' | 'over' | 'expiry') => void;
  onRefresh: () => void;
};
const labels = {
  dead: {
    name: 'الرواكد',
    tab: 'dead',
    basis: 'صافي البيع صفر أو أقل في ٩٠ يوم، من غير شراء جديد في آخر ٣٠ يوم',
  },
  excess: {
    name: 'الأوفر ستوك',
    tab: 'over',
    basis: 'الزيادة فوق ٦٠ يوم للأصناف اللي رصيدها يكفي أكتر من ١٢٠ يوم',
  },
  near: { name: 'النير إكسبير', tab: 'expiry', basis: 'تنتهي خلال ١٨٠ يوم من تاريخ الملف، دون المنتهي' },
} as const;
const number = (value: number, digits = 0) => value.toLocaleString('ar-EG', { maximumFractionDigits: digits });
const money = (value: number | null) => (value === null ? 'غير متاح' : number(value) + ' ج');
const date = (day: string) => day.split('-').reverse().join('/');
const fraction = (v: number) => (v > 0 && v < 0.1 ? 'أقل من ٠٫١٪' : number(v, 1) + '٪');

function Change({ delta, percent }: { delta: number | null; percent?: number | null }) {
  if (delta === null) return <span className="dawaa-caption">لا توجد قراءة للمقارنة</span>;
  if (delta === 0) return <span>ثابت</span>;
  return (
    <span
      className={
        delta < 0 ? 'text-[var(--dawaa-status-success-text)]' : 'text-[var(--dawaa-status-danger-text)]'
      }
    >
      {delta < 0 ? '↓ قلّ ' : '↑ زاد '}
      {money(Math.abs(delta))}
      {percent != null ? ' · ' + fraction(percent) : ''}
    </span>
  );
}

function HistoryLine({
  days,
  field,
  selected,
}: {
  days: Reading[];
  field: ReturnType<typeof comparison>['field'];
  selected: string;
}) {
  // Position observations by actual days, with the newest at the right.
  const series = days.flatMap((d) => {
    const value = total(d, field);
    return value === null ? [] : [{ value, day: d.day }];
  });
  if (series.length < 3) return null;
  const start = series[series.length - 1].day;
  const end = series[0].day;
  const values = series.map((p) => p.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const points = series.map((p) => ({
    ...p,
    x: 5 + (290 * elapsedDays(p.day, start)) / elapsedDays(end, start),
    y: high === low ? 23 : 41 - (36 * (p.value - low)) / (high - low),
  }));
  return (
    <figure className="pt-1 text-[var(--dawaa-theme-primary)]">
      <svg
        viewBox="0 0 300 46"
        className="h-12 w-full"
        preserveAspectRatio="none"
        role="img"
        aria-label={'اتجاه التكلفة من ' + date(start) + ' إلى ' + date(end) + '، القيم في سجل الملفات'}
      >
        <polyline
          points={points.map((p) => p.x + ',' + p.y).join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        />
        {points.map((p) => (
          <circle
            key={p.day}
            cx={p.x}
            cy={p.y}
            r={p.day === selected || p.day === end ? 3.8 : 2.2}
            fill="currentColor"
          >
            <title>{date(p.day) + ' · ' + money(p.value)}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="dawaa-caption flex justify-between gap-1 text-xs">
        <bdi>{date(end)}</bdi>
        <span>{number(points.length)} قراءة</span>
        <bdi>{date(start)}</bdi>
      </figcaption>
    </figure>
  );
}

function RiskCard({
  metric,
  days,
  previous,
  onOpen,
}: {
  metric: RiskMetric;
  days: Reading[];
  previous?: Reading;
  onOpen: Props['onOpen'];
}) {
  const current = days[0];
  const meta = labels[metric];
  const c = comparison(current, previous, metric);
  const amount = total(current, metric);
  const capital = total(current, 'capital');
  return (
    <article className="flex min-w-0 flex-col rounded-2xl border border-[var(--dawaa-theme-border)] p-4">
      <h3 className="text-base font-black">{meta.name}</h3>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
        <strong className="text-2xl tabular-nums">{money(amount)}</strong>
        {amount != null && capital != null && (
          <span className="dawaa-caption text-xs">{fraction((100 * amount) / capital)} من الرصيد</span>
        )}
      </div>
      <div className="mt-3 flex-1 space-y-2 rounded-xl bg-[var(--dawaa-theme-soft)] p-3">
        <p className="text-xs font-bold">
          {c.legacy
            ? metric === 'excess'
              ? 'فائض الأصناف النشطة فقط'
              : 'رواكد سجل التحرير'
            : 'مقارنة إجمالي الفئة'}
        </p>
        {amount === null ? (
          <p className="text-sm">
            {metric === 'near' ? 'مطلوب ملف رصيد بالتشغيلات والتواريخ' : 'قراءة الرصيد والمبيعات غير مكتملة'}
          </p>
        ) : (
          <>
            <div className="text-base font-black">
              <Change delta={c.delta} percent={c.percent} />
            </div>
            {c.delta !== null && (
              <p className="text-xs">
                من {money(c.before)} إلى {money(c.now)}
              </p>
            )}
            {c.delta !== null && (
              <p className="text-xs">
                الحصة من الرصيد من {fraction((100 * c.before) / total(previous, 'capital'))} إلى{' '}
                {fraction((100 * c.now) / capital)}
              </p>
            )}
            {c.delta !== null && <HistoryLine days={days} field={c.field} selected={previous!.day} />}
            {current.rows.length > 1 && c.delta !== null && (
              <div className="space-y-1 border-t border-[var(--dawaa-theme-border)] pt-2 text-xs">
                {current.rows.map((r, i) => (
                  <div key={r.branch} className="flex flex-wrap justify-between gap-1">
                    <span>{r.branch.replace('فرع ', '')}</span>
                    <b>
                      <Change delta={r[c.field] - previous!.rows[i][c.field]} />
                    </b>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <p className="dawaa-caption my-3 text-xs leading-5">{meta.basis}</p>
      <button type="button" className="btn-secondary w-full text-sm" onClick={() => onOpen(meta.tab)}>
        عرض أصناف {meta.name} ←
      </button>
    </article>
  );
}

function Report({ days, onOpen, branch }: { days: Reading[]; onOpen: Props['onOpen']; branch: string }) {
  const current = days[0];
  const last = reference(days);
  const [selected, select] = useState(last?.day ?? days[1]?.day ?? '');
  const previous = days.find((d) => d.day === selected);
  const historical = comparison(current, previous, 'excess').legacy;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-bold">
          {branch || 'الفرعين'} · <bdi>{date(current.day)}</bdi>
        </span>
        {previous ? (
          <>
            <label className="flex max-w-full flex-wrap items-center gap-2">
              مقارنة بملف
              <select
                aria-label="تاريخ المقارنة"
                value={selected}
                onChange={(e) => select(e.target.value)}
                className="input-field !w-auto max-w-full"
              >
                {days.slice(1).map((d) => (
                  <option key={d.day} value={d.day}>
                    {date(d.day)}
                    {completeReading(d) ? '' : ' · بيانات جزئية'}
                  </option>
                ))}
              </select>
            </label>
            <span className="dawaa-caption text-xs">
              الفاصل {number(elapsedDays(current.day, selected))} يوم
            </span>
            {(
              [
                ['آخر رصد مشترك', last],
                ['من أسبوع', reference(days, 7)],
                ['من شهر', reference(days, 30)],
              ] as const
            ).map(
              ([name, day]) =>
                day && (
                  <button
                    type="button"
                    key={name}
                    aria-pressed={selected === day.day}
                    className={
                      'rounded-lg border px-3 py-2 text-xs font-bold ' +
                      (selected === day.day
                        ? 'border-[var(--dawaa-theme-primary)] bg-[var(--dawaa-theme-soft)]'
                        : 'border-[var(--dawaa-theme-border)]')
                    }
                    onClick={() => select(day.day)}
                  >
                    {name}
                  </button>
                ),
            )}
          </>
        ) : (
          <span>أول ملف متاح. هتظهر المقارنة مع الملف التالي.</span>
        )}
      </div>
      {historical && (
        <p className="mb-3 rounded-xl border border-[var(--dawaa-theme-border)] p-3 text-sm leading-6">
          إجمالي كل فئة فوق. للمقارنة مع الملف القديم، استخدمنا قواعد «تحرير المخزون» في اليومين للرواكد وفائض
          الأصناف النشطة فقط.
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-3" aria-live="polite">
        {riskMetrics.map((metric) => (
          <RiskCard key={metric} metric={metric} days={days} previous={previous} onOpen={onOpen} />
        ))}
      </div>
      <p className="dawaa-caption mt-3 text-xs leading-5">
        الفئات ممكن تتداخل، فلا تجمع قيمها. انخفاض القيمة وحده ما يثبتش إن الأصناف اتباعت. التحويل أو انتهاء
        الصلاحية أو تغيّر معدل البيع ممكن يغيّر التصنيف.
      </p>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-bold">سجل الملفات وطريقة الحساب</summary>
        <p className="my-2 text-xs leading-5">
          الرصد وقت اعتماد ملف الرصيد حسب المبيعات المتاحة. استبعدنا الأيام المنقولة والملفات الناقصة في الفرع
          المختار. اختصارات الأسبوع والشهر بترجع لأقرب ملف مشترك في التاريخ المطلوب أو قبله بحد أقصى ٣ أيام.
          الشرطة تعني عدم توفر قراءة.
        </p>
        <p className="mb-2 text-xs leading-5">
          سجل التحرير بيستبعد من الرواكد أي صنف صافي بيعه موجب في آخر ٣٠ يوم، وبيحسب الفائض للأصناف النشطة في
          المدة دي بس. اختر تاريخ من الجدول للمقارنة.
        </p>
        <div className="max-h-80 overflow-auto rounded-xl border border-[var(--dawaa-theme-border)]">
          <table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
            <thead>
              <tr>
                {['تاريخ الملف', 'الرواكد', 'الأوفر ستوك', 'النير إكسبير', 'رواكد التحرير', 'فائض النشط'].map(
                  (t) => (
                    <th key={t} className="p-3">
                      {t}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr
                  key={d.day}
                  className={
                    'border-t border-[var(--dawaa-theme-border)] ' +
                    (d.day === selected ? 'bg-[var(--dawaa-theme-soft)]' : '')
                  }
                >
                  <th className="p-2">
                    {d === current ? (
                      <bdi>{date(d.day)}</bdi>
                    ) : (
                      <button type="button" className="p-1 font-bold underline" onClick={() => select(d.day)}>
                        <bdi>{date(d.day)}</bdi>
                      </button>
                    )}
                  </th>
                  {([...riskMetrics, 'release_dead', 'release_excess'] as const).map((key) => (
                    <td key={key} className="p-3">
                      {total(d, key) === null ? '—' : money(total(d, key))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export default function InventoryRiskTrends({ data, branch, onOpen, onRefresh }: Props) {
  const [days, setDays] = useState<Reading[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void loadInventoryRiskTrends(branch || null, data.upload)
      .then((rows) => {
        if (active) setDays(riskReadings(rows, branch ? [branch] : Object.keys(BRANCH_OWNER), data.upload.day));
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : 'تعذر تحميل المقارنة');
      });
    return () => {
      active = false;
    };
  }, [data, branch]);
  return (
    <Panel>
      <SectionTitle
        title="حركة الرواكد والأوفر ستوك والنير إكسبير"
        subtitle="القيمة بالتكلفة في الصيدلية ومخزن الدكتور، من غير المكتب ومخزن الإكسبير"
      />
      {error ? (
        <div role="alert">
          {error}{' '}
          <button type="button" className="btn-secondary" onClick={onRefresh}>
            تحديث البيانات
          </button>
        </div>
      ) : days ? (
        <Report days={days} branch={branch} onOpen={onOpen} />
      ) : (
        <div role="status">جاري تحميل المقارنة…</div>
      )}
    </Panel>
  );
}
