import { useEffect, useState, type ReactNode } from 'react';
import { claudeControl } from '@/lib/youssefClaude';
import { readTelegramUsage } from '@/lib/youssefOwnerAdvisor';
import { button } from './ReplyTools';

export function SettingsCard({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <section className="yw-card">
      <h3>{title}</h3>
      {note && <p className="yw-muted">{note}</p>}
      {children}
    </section>
  );
}

/** بتتقري لما الإعدادات تتفتح أو المدير يطلب تحديث، من غير استدعاء نموذج. */
export function UsageCard({ disabled }: { disabled: boolean }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [job, setJob] = useState('مصاريف يوسف');
  const [telegram, setTelegram] = useState<{ rows?: string[]; error?: boolean }>({});
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    setError('');
    claudeControl(job, controller.signal)
      .then((r) => {
        if (controller.signal.aborted) return;
        if (!r.text.startsWith('مصاريف يوسف (Claude) • ')) throw Error('claude meter unavailable');
        setText(r.text);
        setJob('');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setText('');
        setError('مش قادر أقرا عداد Claude دلوقتي.');
        setJob('');
      });
    return () => controller.abort();
  }, [job]);
  useEffect(() => {
    const controller = new AbortController();
    setTelegram({});
    readTelegramUsage(controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setTelegram({ rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) setTelegram({ error: true });
      });
    return () => controller.abort();
  }, [refresh]);
  const rows = text.split('\n').slice(0, -1);
  const paused = /موقوف/.test(rows[0] || '');
  return (
    <SettingsCard title="ذكاء يوسف ومصاريفه">
      <h4 className="font-semibold text-sm">الإدارة · Claude</h4>
      <div role="status" className="yw-usage">
        {job ? 'بقرا العداد…' : error || (rows.length ? rows.map((r) => <p key={r}>{r}</p>) : 'العداد غير متاح')}
      </div>
      <p className="yw-muted">
        المبلغ المعروض لـ Claude يشمل التكلفة التقديرية والحجوزات المعلقة. الحد ٦٠ سؤال يوميًا أو ٢ دولار شهريًا.
      </p>
      <div className="yw-row">
        {rows.length > 0 && !error && !job && (
          <button
            type="button"
            className={button}
            disabled={disabled}
            onClick={() => setJob(paused ? 'شغل الذكاء' : 'وقف الذكاء')}
          >
            {paused ? 'شغّل Claude' : 'وقّف Claude'}
          </button>
        )}
      </div>
      <h4 className="font-semibold text-sm mt-4">تليجرام · OpenAI</h4>
      <div role="status" className="yw-usage">
        {telegram.error ? 'مش قادر أقرا عداد تليجرام دلوقتي.' : telegram.rows
          ? telegram.rows.map((r) => <p key={r}>{r}</p>)
          : 'بقرا العداد…'}
      </div>
      <p className="yw-muted">
        عداد مستقل (يشمل أي استخدام لـ OpenAI من الإدارة أيضًا). الحد ٢٠ طلب يوميًا و٣ سنت يوميًا أو دولار شهريًا.
        التحكم فيه من محادثتك الخاصة على تليجرام.
      </p>
      <p className="yw-muted">قراءة العداد والتقارير المباشرة لا تستهلك طلبات الذكاء. دي تقديرات وليست فاتورة نهائية.</p>
      <button
        type="button"
        className={button}
        disabled={disabled || !!job}
        onClick={() => { setJob('مصاريف يوسف'); setRefresh((n) => n + 1); }}
      >
        تحديث العدادين
      </button>
    </SettingsCard>
  );
}
