import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, ClipboardCheck, Loader2 } from 'lucide-react';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import type { DailyTask } from '@/lib/customerServiceTasks/api';
import {
  loadPurchaseDay,
  loadTransferDay,
  pairTransfers,
  transferProgress,
} from '@/lib/customerServiceTasks/morning';
import { freshness, loadMorningUploads } from '@/lib/customerServiceTasks/morningFiles';
import { cairoToday } from '@/lib/evaluationLab/reviewSamples';

// التشيك ليست بتاعة فريق خدمة العملاء أول ما يوصلوا، بالترتيب (صاحب الصيدلية 2026-11-24). كل بند بيتعلّم تلقائي من الشغل نفسه،
// مفيش علامة بالإيد: الفواتير اتراجعت، التحويلات اتأكدت، العملاء الجدد اتكلموا، والشيت خلص.

type Count = { done: number; total: number } | null;

const NEW_SOURCES = new Set(['new_customer', 'uncoded_note']);

const isDone = (count?: Count) => !!count && count.done >= count.total;

function Item({
  n,
  title,
  hint,
  count,
  to,
  current,
}: {
  n: number;
  title: string;
  hint: string;
  count?: Count;
  to?: string;
  /** أول خطوة لسه ماخلصتش: هي بس اللي بيظهر شرحها. */
  current?: boolean;
}) {
  const done = isDone(count);
  const body = (
    <div
      className={`flex items-start gap-2 rounded-xl border px-3 py-2 transition hover:bg-[var(--dawaa-theme-soft)] ${
        current ? 'border-[var(--dawaa-theme-primary)]' : 'border-[var(--dawaa-theme-border)]'
      } ${done ? 'opacity-60' : ''}`}
    >
      <span className={done ? 'text-[var(--dawaa-status-success-text)]' : 'opacity-50'}>
        {done ? <CheckCircle2 size={18} /> : <Circle size={18} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-black">
          {n}. {title}
        </div>
        {current ? <div className="mt-0.5 text-xs opacity-70">{hint}</div> : null}
      </div>
      <span className="whitespace-nowrap text-xs font-black">
        {count === undefined ? (
          'افتح'
        ) : count === null ? (
          <Loader2 size={14} className="animate-spin" />
        ) : count.total ? (
          `${count.done} / ${count.total}`
        ) : (
          'مفيش'
        )}
      </span>
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export default function MorningChecklist({
  tasks,
  canReviewConversations,
  withPurchases = true,
}: {
  tasks: DailyTask[] | null;
  canReviewConversations?: boolean;
  /** مسئولة خدمة العملاء مالهاش دعوة بالملفات والمشتريات والتحويلات، فخطواتها بتبدأ من العملاء الجدد. */
  withPurchases?: boolean;
}) {
  const [purchases, setPurchases] = useState<Count>(null);
  const [transfers, setTransfers] = useState<Count>(null);
  const [files, setFiles] = useState<Count>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!withPurchases) return;
    // ملفات الصبح لوحدها، عشان لو فشلت ماتوقفش باقي البنود.
    loadMorningUploads()
      .then((u) => {
        const f = freshness(u, cairoToday());
        setFiles({ done: Object.values(f).filter(Boolean).length, total: 4 });
      })
      .catch(() => setFiles({ done: 0, total: 4 }));
    try {
      const [p, t] = await Promise.all([loadPurchaseDay(null), loadTransferDay(null)]);
      setPurchases({ done: p.invoices.filter((i) => i.check).length, total: p.invoices.length });
      setTransfers(transferProgress(pairTransfers(t.purchases, t.sales)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPurchases({ done: 0, total: 0 });
      setTransfers({ done: 0, total: 0 });
    }
  }, [withPurchases]);
  useEffect(() => {
    void load();
  }, [load]);

  const newOnes = tasks ? tasks.filter((t) => NEW_SOURCES.has(t.source)) : null;
  const others = tasks ? tasks.filter((t) => !NEW_SOURCES.has(t.source)) : null;
  const count = (list: DailyTask[] | null): Count =>
    list ? { done: list.filter((t) => t.result).length, total: list.length } : null;

  const steps: Array<[string, Count]> = [
    ...(withPurchases
      ? ([
          ['files', files],
          ['purchases', purchases],
          ['transfers', transfers],
        ] as Array<[string, Count]>)
      : []),
    ['new', count(newOnes)],
    ['others', count(others)],
  ];
  const doneSteps = steps.filter(([, c]) => isDone(c)).length;
  // البنود "مفيش" (صفر من صفر) بتتحسب خلصت؛ لو لسه بتحمل مانعلّمش حاجة إنها الحالية.
  const current = steps.some(([, c]) => c === null)
    ? ''
    : (steps.find(([, c]) => !isDone(c))?.[0] ?? '');
  const num = (key: string) => {
    const i = steps.findIndex(([k]) => k === key);
    return i < 0 ? steps.length + 1 : i + (withPurchases ? 0 : 1);
  };

  return (
    <Panel>
      <details open={doneSteps < steps.length} className="group">
        <summary className="flex cursor-pointer select-none list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <ClipboardCheck size={18} className="text-[var(--dawaa-theme-primary)]" />
          <span className="text-base font-black">خطوات الصبح</span>
          <span className="rounded-full bg-[var(--dawaa-status-success-bg)] px-2 py-0.5 text-xs font-black text-[var(--dawaa-status-success-text)]">
            {doneSteps.toLocaleString('ar-EG')} من {steps.length.toLocaleString('ar-EG')}
          </span>
          <span className="mr-auto text-xs font-black text-[var(--dawaa-theme-muted)]">
            <span className="group-open:hidden">افتح ▾</span>
            <span className="hidden group-open:inline">اقفل ▴</span>
          </span>
        </summary>
        <div className="mt-3 grid gap-1.5 lg:grid-cols-2">
          {withPurchases ? (
            <>
              <Item
                n={0}
                current={current === 'files'}
                title="ارفعي ملفات الصبح الأول"
                hint="المبيعات وأصنافها والعملاء والمشتريات. بعدها دوسي «جهّز مهام النهارده» عشان كل حاجة تظهر صح"
                count={files}
                to="/customer-service-tasks?tab=files"
              />
              <Item
                n={1}
                current={current === 'purchases'}
                title="راجعي فواتير مشتريات امبارح"
                hint="من ٩ الصبح امبارح لـ ٩ الصبح النهارده لفرعك: اعتماد أو تعديل أو فيها مشكلة"
                count={purchases}
                to="/customer-service-tasks?tab=purchases"
              />
              <Item
                n={2}
                current={current === 'transfers'}
                title="راجعي التحويلات بين الفرعين"
                hint="كل شراء من الفرع التاني قصاد فاتورة البيع بتاعته: الأصناف والكميات"
                count={transfers}
                to="/customer-service-tasks?tab=transfers"
              />
            </>
          ) : null}
          <Item
            n={num('new')}
            current={current === 'new'}
            title="كوّدي العملاء الجدد وابعتيلهم الترحيب"
            hint="في الشيت الأول «العملاء الجداد»: كود بي كونكت ← التليفون ← رسالة الترحيب. اللي ناقصه خطوة بيرجع بكرة"
            count={count(newOnes)}
          />
          <Item
            n={num('others')}
            current={current === 'others'}
            title="كمّلي باقي مهام الشيت"
            hint="المتابعات والطلبات والمنتظمين واللي قلّلوا. ارفعي شيت النتائج بعد الشغل"
            count={count(others)}
          />
          {canReviewConversations ? (
            <Item
              n={num('new') + 2}
              title="صدّري محادثات العملاء وراجعي التحليل"
              hint="صدّري المحادثات من واتساب، اربطي فولدر التصدير وافحصي الملفات. حالة كل ملف تظهر في شاشة الاستيراد."
              to="/customer-service-tasks?tab=conversations"
            />
          ) : null}
        </div>
        {error ? (
          <p className="mt-2 text-xs text-[var(--dawaa-status-danger-text)]">{error}</p>
        ) : null}
      </details>
    </Panel>
  );
}
