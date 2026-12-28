import { useState, useEffect, useRef } from 'react';
import { branches, type Branch } from '@/lib/youssefConversation';
import {
  inspect,
  compareStock,
  parseStock,
  type Inspection,
  type Report,
} from '@/lib/youssefFiles';
import ReplyTools, { button } from './ReplyTools';
export default function Attachment({ allowed, close }: { allowed: boolean; close: () => void }) {
  const [branch, select] = useState<Branch>(null);
  const [file, set] = useState<Inspection>(),
    [photo, image] = useState('');
  const [result, report] = useState<Report>();
  const [busy, lock] = useState(false),
    [error, message] = useState('');
  const seq = useRef(0);
  useEffect(
    () => () => {
      seq.current++;
      if (photo) URL.revokeObjectURL(photo);
    },
    [photo]
  );
  const list = file?.table && parseStock(file.table);
  async function read(value: File) {
    if (!value) return;
    lock(true);
    message('');
    report(undefined);
    set(undefined);
    select(null);
    const job = ++seq.current;
    try {
      const data = await inspect(value);
      if (job !== seq.current) return;
      set(data);
      image(data.photo ? URL.createObjectURL(value) : '');
    } catch {
      image('');
      message('الملف مش مقروء أو أكبر من الحدود. جرّب ملف أصغر من غير صيغ أو حماية.');
    } finally {
      lock(false);
    }
  }
  async function compare() {
    if (!allowed || !list?.size || !branch || busy) return;
    const job = ++seq.current;
    lock(true);
    message('');
    report(undefined);
    try {
      const { searchInventoryItems } = await import('@/lib/inventory/stock');
      if (job !== seq.current) return;
      const data = await searchInventoryItems(Array.from(list.keys()));
      if (job === seq.current) report(compareStock(list, data, branch));
    } catch {
      message('تعذّر تأكيد بيانات الرصيد. جرّب تاني.');
    } finally {
      lock(false);
    }
  }
  return (
    <div className="max-h-[54vh] min-w-0 space-y-2 overflow-auto border-t p-3 text-sm">
      <button className={button} type="button" onClick={close}>
        إغلاق ومسح المرفق
      </button>
      <p>
        معاينة محلية لحد ٥ ميجا · PDF أو صورة أو XLSX أو CSV صغير. أول شيت لحد ١٠٠ صف و٣٢ عمود، من
        غير صيغ. مفيش استيراد.
      </p>
      <input
        type="file"
        className="w-full"
        disabled={busy}
        aria-label="اختيار ملف"
        accept=".csv,.xlsx,.pdf,image/png,image/jpeg,image/webp"
        onChange={(e) => {
          void read(e.target.files[0]);
          e.target.value = '';
        }}
      />
      {photo && <img src={photo} className="max-h-44" alt="الصورة المرفقة" />}
      {file && (
        <>
          <p className="whitespace-pre-wrap break-words">{file.text}</p>
          <ReplyTools line={file} />
        </>
      )}
      {file?.table &&
        allowed &&
        (list ? (
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="فرع المقارنة"
              className={button}
              value={branch || ''}
              disabled={busy}
              onChange={(e) => {
                select(e.target.value as Branch);
                report(undefined);
              }}
            >
              <option value="">اختار الفرع</option>
              {branches.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
            <button type="button" className={button} disabled={!branch || busy} onClick={compare}>
              قارن الأكواد بالرصيد
            </button>
          </div>
        ) : (
          <p>للمقارنة استخدم عمود «الكود» من غير تكرار وعمود «الكمية» بأرقام إنجليزية.</p>
        ))}
      {result && (
        <>
          <b>{result.text}</b>
          <ReplyTools line={result} />
        </>
      )}
      <p role="status">{busy ? 'براجع البيانات…' : error}</p>
    </div>
  );
}
