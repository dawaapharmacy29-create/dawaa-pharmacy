import './youssef.css';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { Copy, FileDown, Sheet, Volume2 } from 'lucide-react';
import { plainReply } from '@/lib/youssefRichText';
import type { Outcome } from '@/lib/youssefLookup';
const Studio = lazy(() => import('./DesignStudio'));
export const button = 'yw-btn';
const actions = {
  copy: ['نسخ', Copy],
  pdf: ['PDF', FileDown],
  xlsx: ['Excel', Sheet],
  speak: ['استمع', Volume2],
} as const;
export default function ReplyTools({
  line: raw,
  studio = false,
  children,
}: {
  line: Outcome;
  studio?: boolean;
  /** أزرار زيادة في نفس الصف. */
  children?: ReactNode;
}) {
  const line = { ...raw, text: plainReply(raw.text) };
  const [status, note] = useState(''),
    [show, open] = useState(false),
    [busy, lock] = useState(false);
  const t = line.table,
    idx = t?.metric;
  const bars = idx != null ? t.rows.filter((r) => typeof r[idx] === 'number').slice(0, 10) : [];
  const max = Math.max(...bars.map((r) => Math.abs(Number(r[idx]))));
  async function perform(action: string) {
    lock(true);
    note('');
    try {
      if (action === 'copy') {
        await navigator.clipboard.writeText(
          [
            line.text,
            t?.headers.join('\t'),
            ...(t?.rows || []).map((r) => r.join('\t')),
            line.source,
          ]
            .filter(Boolean)
            .join('\n')
        );
        note('اتنسخ الرد.');
      } else if (action === 'speak') {
        const voice = window.speechSynthesis
          ?.getVoices()
          .find((v) => v.localService && v.lang.startsWith('ar'));
        if (!voice) {
          note('مفيش صوت عربي محلي متاح على الجهاز.');
          return;
        }
        speechSynthesis.cancel();
        const text = new SpeechSynthesisUtterance(line.text);
        text.voice = voice;
        text.lang = voice.lang;
        text.onerror = () => note('تعذّرت القراءة.');
        speechSynthesis.speak(text);
      } else {
        const { exportReply } = await import('@/lib/youssefFiles');
        await exportReply(line, action === 'pdf' ? 'pdf' : 'xlsx');
        note('الملف جاهز للتحميل.');
      }
    } catch {
      note(action === 'copy' ? 'حدد النص وانسخه يدويًا.' : 'تعذّر تجهيز الملف.');
    } finally {
      lock(false);
    }
  }
  const tools = (
    <div className="yw-tools">
      {(
        [
          'copy',
          'pdf',
          ...(t ? ['xlsx'] : []),
          ...('speechSynthesis' in window ? ['speak'] : []),
        ] as (keyof typeof actions)[]
      ).map((action) => {
        const [label, Icon] = actions[action];
        return (
          <button
            type="button"
            disabled={busy}
            key={action}
            className="yw-tool"
            onClick={() => perform(action)}
          >
            <Icon size={15} aria-hidden />
            {label}
          </button>
        );
      })}
      {children}
    </div>
  );
  return (
    <>
      {line.source && <small className="dawaa-muted mt-1 block">{line.source}</small>}
      {t && (
        <details open={t.rows.length <= 6 && !line.products?.length} className="yw-table">
          <summary>التفاصيل ({t.rows.length})</summary>
          <div className="max-h-72 max-w-full overflow-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr>
                  {t.headers.map((h, i) => (
                    <th key={i} className="whitespace-nowrap p-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((v, j) => (
                      <td className="p-2" key={j}>
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {max > 0 && (
            <details className="yw-bars">
              <summary className="cursor-pointer">
                رسم {t.headers[idx]} · أول {bars.length}
              </summary>
              {bars.map((r, i) => (
                <div key={i} className="my-2 text-xs">
                  <span>
                    {r.slice(0, idx).join(' · ')} ‏{r[idx]}
                  </span>
                  <div
                    className={'yw-bar' + (Number(r[idx]) < 0 ? ' yw-bar--minus' : '')}
                    style={{ width: (100 * Math.abs(Number(r[idx]))) / max + '%' }}
                  />
                </div>
              ))}
            </details>
          )}
        </details>
      )}
      <div className="mt-2 flex flex-wrap gap-1">
        {studio && !!line.products?.length && line.choice && (
          <button
            type="button"
            className={button + ' yw-btn--on'}
            aria-haspopup="dialog"
            onClick={() => open(true)}
          >
            {line.products.length === 1 ? 'افتح التصميم' : 'راجع التصميمات'}
          </button>
        )}
        {studio && line.products?.length && line.choice ? (
          <details className="text-xs">
            <summary className="cursor-pointer p-2">خيارات الرد</summary>
            {tools}
          </details>
        ) : (
          tools
        )}
      </div>
      <small role="status">{busy ? 'لحظة…' : status}</small>
      {studio && show && (
        <Suspense fallback={<p>فتح الاستوديو…</p>}>
          <Studio products={line.products} choice={line.choice} onDismiss={() => open(false)} />
        </Suspense>
      )}
    </>
  );
}
