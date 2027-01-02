import { useEffect, useState, type ReactNode } from 'react';
import { claudeControl } from '@/lib/youssefClaude';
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

/** بيتقري لما الإعدادات تتفتح بس، ومابيستهلكش أي سؤال من الحد. */
export function UsageCard({ disabled }: { disabled: boolean }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [job, setJob] = useState('مصاريف يوسف');
  useEffect(() => {
    if (!job) return;
    const controller = new AbortController();
    setError('');
    claudeControl(job, controller.signal)
      .then((r) => {
        setText(r.text);
        setJob('');
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setError('مش قادر أقرا عداد المصاريف دلوقتي.');
        setJob('');
      });
    return () => controller.abort();
  }, [job]);
  // السطر الأول فيه الحالة، والأخير أمر الكتابة اللي الزرار هنا بيقوم مكانه.
  const rows = text.split('\n').slice(0, -1);
  const paused = /موقوف/.test(rows[0] || '');
  return (
    <SettingsCard title="ذكاء يوسف ومصاريفه">
      <div role="status" className="yw-usage">
        {error || (rows.length ? rows.map((r) => <p key={r}>{r}</p>) : 'بقرا العداد…')}
      </div>
      <p className="yw-muted">
        التقارير المباشرة مجانية. الأسئلة المفتوحة بس اللي بتستهلك، وبتقف لوحدها عند ٦٠ سؤال في
        اليوم أو ٢ دولار في الشهر. تليجرام ليه عداد لوحده.
      </p>
      <div className="yw-row">
        <button
          type="button"
          className={button}
          disabled={disabled || !!job}
          onClick={() => setJob('مصاريف يوسف')}
        >
          تحديث
        </button>
        {rows.length > 0 && (
          <button
            type="button"
            className={button}
            disabled={disabled || !!job}
            onClick={() => setJob(paused ? 'شغل الذكاء' : 'وقف الذكاء')}
          >
            {paused ? 'شغّل الذكاء' : 'وقّف الذكاء'}
          </button>
        )}
      </div>
    </SettingsCard>
  );
}
