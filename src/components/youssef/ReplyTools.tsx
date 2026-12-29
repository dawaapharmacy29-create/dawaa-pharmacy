import { lazy, Suspense, useState } from 'react';
import type { Outcome } from '@/lib/youssefLookup';
const Studio = lazy(() => import('./DesignStudio'));
export const button = 'rounded-xl border px-3 py-1.5 text-xs font-bold disabled:opacity-40';
export default function ReplyTools({ line, studio = false }: { line: Outcome; studio?: boolean }) {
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
    <div className="flex flex-wrap gap-1">
      {[
        'copy',
        'pdf',
        ...(t ? ['xlsx'] : []),
        ...('speechSynthesis' in window ? ['speak'] : []),
      ].map((action) => (
        <button
          type="button"
          disabled={busy}
          key={action}
          className={button}
          onClick={() => perform(action)}
        >
          {{ copy: 'نسخ', pdf: 'PDF', xlsx: 'Excel', speak: 'استمع' }[action]}
        </button>
      ))}
    </div>
  );
  return (
    <>
      {line.source && <small className="dawaa-muted mt-1 block">{line.source}</small>}
      {t && (
        <details open={t.rows.length <= 6 && !line.products?.length} className="mt-2">
          <summary className="cursor-pointer font-bold">التفاصيل ({t.rows.length})</summary>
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
                  <tr key={i} className="border-t">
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
            <details>
              <summary className="cursor-pointer text-xs">
                رسم {t.headers[idx]} · أول {bars.length}
              </summary>
              {bars.map((r, i) => (
                <div key={i} className="my-2 text-xs">
                  <span>
                    {r.slice(0, idx).join(' · ')} ‏{r[idx]}
                  </span>
                  <div
                    className="mt-1 h-2 rounded-full"
                    style={{
                      width: (100 * Math.abs(Number(r[idx]))) / max + '%',
                      background: Number(r[idx]) < 0 ? '#d97706' : '#0d9488',
                    }}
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
            className={button + ' bg-teal-700 py-2 text-sm text-white'}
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
