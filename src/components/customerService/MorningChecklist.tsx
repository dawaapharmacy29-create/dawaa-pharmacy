import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, ClipboardCheck, Loader2 } from 'lucide-react';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import type { DailyTask } from '@/lib/customerServiceTasks/api';
import { isMorningDone as isDone, useMorningProgress, waitingWhen, type MorningCount as Count } from './useMorningProgress';

// التشيك ليست بتاعة فريق خدمة العملاء أول ما يوصلوا، بالترتيب (صاحب الصيدلية 2026-11-24). كل بند بيتعلّم تلقائي من الشغل نفسه،
// مفيش علامة بالإيد: الفواتير اتراجعت، التحويلات اتأكدت، العملاء الجدد اتكلموا، والشيت خلص.

const NEW_SOURCES = new Set(['new_customer', 'uncoded_note']);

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
      className={`flex items-start gap-2 rounded-xl border px-3 py-2 transition hover:brightness-110 ${
        done
          ? 'border-[var(--dawaa-status-success-border)] bg-[var(--dawaa-status-success-bg)] text-[var(--dawaa-status-success-text)]'
          : current
            ? 'border-[var(--dawaa-theme-primary)]'
            : 'border-[var(--dawaa-theme-border)]'
      }`}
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
        ) : count.waiting ? (
          <span className="text-[var(--dawaa-status-warning-text)]">{count.waiting}</span>
        ) : !count.total ? (
          'مفيش النهارده ✓'
        ) : done ? (
          `تم ✓ ${count.done} / ${count.total}`
        ) : (
          `${count.done} / ${count.total}`
        )}
      </span>
    </div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

export default function MorningChecklist({
  tasks,
  canReviewConversations,
}: {
  tasks: DailyTask[] | null;
  canReviewConversations?: boolean;
}) {
  const { files, purchases, transfers, error } = useMorningProgress();

  const newOnes = tasks ? tasks.filter((t) => NEW_SOURCES.has(t.source)) : null;
  const others = tasks ? tasks.filter((t) => !NEW_SOURCES.has(t.source)) : null;
  const count = (list: DailyTask[] | null): Count =>
    waitingWhen(
      list ? { done: list.filter((t) => t.result).length, total: list.length } : null,
      !tasks?.length,
      'جهّزي الشيت الأول'
    );

  const steps = [files, purchases, transfers, count(newOnes), count(others)];
  const doneSteps = steps.filter((c) => isDone(c)).length;
  // البنود "مفيش النهارده" (صفر من صفر) بتتحسب خلصت، إلا لو الشيت أو الملفات لسه ماتجهزتش؛ لو لسه بتحمل مانعلّمش حاجة إنها الحالية.
  const current = steps.some((c) => c === null) ? -1 : steps.findIndex((c) => !isDone(c));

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
          <Item
            n={0}
            current={current === 0}
            title="ارفعي ملفات الصبح الأول"
            hint="المبيعات وأصنافها والعملاء والمشتريات. بعدها دوسي «جهّز مهام النهارده» عشان كل حاجة تظهر صح"
            count={files}
            to="/customer-service-tasks?tab=files"
          />
          <Item
            n={1}
            current={current === 1}
            title="راجعي فواتير مشتريات امبارح"
            hint="من ٩ الصبح امبارح لـ ٩ الصبح النهارده لفرعك: اعتماد أو تعديل أو فيها مشكلة"
            count={purchases}
            to="/customer-service-tasks?tab=purchases"
          />
          <Item
            n={2}
            current={current === 2}
            title="راجعي التحويلات بين الفرعين"
            hint="كل شراء من الفرع التاني قصاد فاتورة البيع بتاعته: الأصناف والكميات"
            count={transfers}
            to="/customer-service-tasks?tab=transfers"
          />
          {/* من غير عدّاد عشان مانحمّلش المرتجعات كل ما الشيت يفتح؛ المتابعة نفسها في صفحتها. */}
          <Item
            n={3}
            title="تابعي المرتجعات"
            hint="مرتجعات الموردين والتحويلات لفرعك: علّمي «اتعمل صح» لما المرتجع يخلص"
            to="/customer-service-tasks?tab=returns"
          />
          <Item
            n={4}
            current={current === 3}
            title="كوّدي العملاء الجدد وابعتيلهم الترحيب"
            hint="في الشيت الأول «العملاء الجداد»: كود بي كونكت ← التليفون ← رسالة الترحيب. اللي ناقصه خطوة بيرجع بكرة"
            count={count(newOnes)}
          />
          <Item
            n={5}
            current={current === 4}
            title="كمّلي باقي مهام الشيت"
            hint="المتابعات والطلبات والمنتظمين واللي قلّلوا. ارفعي شيت النتائج بعد الشغل"
            count={count(others)}
          />
          {canReviewConversations ? (
            <Item
              n={6}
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
