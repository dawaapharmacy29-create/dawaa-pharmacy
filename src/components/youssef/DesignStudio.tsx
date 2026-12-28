import { useState, useEffect, useRef } from 'react';
import { drawDesign, offer, offerProblem, validateBatch, type Settings, type Format } from '@/lib/youssefDesign';
import { branches } from '@/lib/youssefConversation';
import type { Candidate } from '@/lib/youssefLookup';
import type { Choice } from '@/lib/youssefIntent';
import { fetchVerifiedProductImage, getVerifiedProductImage } from '@/lib/youssefProductImages';

const btn = 'rounded-xl border p-2 text-xs font-bold disabled:opacity-40';
type Selected = { file: File; reviewed: boolean };
function Proof({ item, file, settings }: { item: Candidate; file: File; settings: Settings }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true,
      url = '';
    setSrc('');
    drawDesign(item, file, settings)
      .then((blob) => {
        if (active) {
          url = URL.createObjectURL(blob);
          setSrc(url);
        }
      })
      .catch(() => {
        if (active) setSrc('error');
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [item, file, settings]);
  return src === 'error' ? (
    <p role="alert">تعذّر تجهيز الصورة. راجع الملف والسعر والخصم.</p>
  ) : src ? (
    <img className="mx-auto mt-2 w-56 rounded-xl" src={src} alt={'معاينة ' + item.code} />
  ) : (
    <p>بجهز المعاينة…</p>
  );
}
export default function DesignStudio({
  products,
  choice,
}: {
  products: Candidate[];
  choice: Choice;
}) {
  const [picked, setPicked] = useState<Record<number, Selected>>({});
  const [s, set] = useState<Settings>({
    format: choice.post ? 'post' : 'story',
    discount: choice.discount ?? 0,
    cash: choice.cash,
    durationDays: choice.durationDays,
    show: !choice.hidePrice && (!!choice.cash || products.every((p) => p.price > 0)),
    theme: 'auto',
    headline: 'اختيارات دواء',
  });
  const [busy, lock] = useState(false),
    [status, note] = useState('');
  const [imageStatus, setImageStatus] = useState<Record<number, 'loading' | 'ready' | 'failed' | 'missing' | 'manual'>>({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    const rows = products.map((item, index) => ({ item, index, image: getVerifiedProductImage(item.code) }));
    const targets = rows.filter((row) => row.image).slice(0, 10);
    setImageStatus(Object.fromEntries(rows.map(({ index, image }) => [index, image ? 'loading' : 'missing'])) as Record<number, 'loading' | 'missing'>);
    let cursor = 0;
    async function worker() {
      while (active && cursor < targets.length) {
        const { item, index } = targets[cursor++];
        try {
          const file = await fetchVerifiedProductImage(item.code);
          if (!active) return;
          setPicked((current) => current[index] ? current : { ...current, [index]: { file, reviewed: false } });
          setImageStatus((current) => ({ ...current, [index]: 'ready' }));
        } catch {
          if (!active) return;
          setImageStatus((current) => ({ ...current, [index]: 'failed' }));
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(3, targets.length) }, () => worker()));
    return () => { active = false; };
  }, [products]);
  const selected = Object.keys(picked).map(Number);
  const valid =
    s.discount >= 0 && s.discount < 100 && Number.isFinite(s.discount) && selected.length <= 10;
  function edit(changes: Partial<Settings>) {
    set({ ...s, ...changes });
    note('');
    setPicked(Object.fromEntries(selected.map((i) => [i, { ...picked[i], reviewed: false }])));
  }
  async function save(ids: number[], zip: boolean) {
    if (!valid || busy || !ids.length || ids.some((i) => !picked[i]?.reviewed)) return;
    const batch = ids.map((i) => products[i]);
    if (batch.some(p => offerProblem(p, s))) return;
    lock(true);
    note('براجع أحدث رصيد والأسعار…');
    try {
      const { searchInventoryItems, download } = await import('@/lib/inventory/stock');
      const codes = batch.map((p) => p.code);
      if (!codes.every((code) => /^\d{2,12}$/.test(code))) throw Error('invalid code');
      const latest = await searchInventoryItems([...new Set(codes)]);
      if (!mounted.current) return;
      if (!validateBatch(batch, latest, choice.minimum, s.show || !!s.cash)) {
        note('الرصيد أو بيانات الصنف اتغيّرت أو تعذّر تأكيدها. اطلب ترشيح جديد قبل التحميل.');
        return;
      }
      const files: Record<string, Uint8Array> = {};
      for (const i of ids) {
        if (!mounted.current) return;
        const item = products[i],
          name =
            item.code + '-' + (item.branch === branches[0] ? 'shokry' : 'shami') + '-' + s.format;
        const png = await drawDesign(item, picked[i].file, s);
        if (!mounted.current) return;
        if (!zip) {
          download(png, name + '.png');
          note('اتجهّز ملف الصورة.');
          return;
        }
        if (files[name + '.png']) throw Error('Duplicate');
        files[name + '.png'] = new Uint8Array(await png.arrayBuffer());
        files[name + '.txt'] = new TextEncoder().encode(offer(item, s).caption);
      }
      const { zipSync } = await import('fflate');
      if (!mounted.current) return;
      download(
        new Blob([Uint8Array.from(zipSync(files, { level: 0 }))], { type: 'application/zip' }),
        'Dawaa-' + s.format + '.zip'
      );
      note('اتجهّز الأرشيف بالصور والكابشن.');
    } catch {
      note('تعذّر التحقق أو تجهيز التصميم. راجع الصورة والكود وجرّب تاني.');
    } finally {
      lock(false);
    }
  }
  return (
    <fieldset disabled={busy} className="mt-3 min-w-0 space-y-3 text-sm">
      <legend className="font-bold">استوديو دواء · مسودة فقط</legend>
      <div className="flex flex-wrap gap-2">
        <select
          className={btn}
          aria-label="مقاس التصميم"
          value={s.format}
          onChange={(e) => edit({ format: e.target.value as Format })}
        >
          <option value="story">ستوري 1080×1920</option>
          <option value="post">بوست 1080×1350</option>
          <option value="square">مربع 1080×1080</option>
        </select>
        <select
          className={btn}
          aria-label="الخلفية"
          value={s.theme}
          onChange={(e) => edit({ theme: e.target.value as Settings['theme'] })}
        >
          <option value="auto">حسب البراند والنوع</option>
          <option value="navy">كحلي</option>
          <option value="mint">نعناعي</option>
        </select>
        <select
          className={btn}
          aria-label="عنوان التصميم"
          value={s.headline}
          onChange={(e) => edit({ headline: e.target.value })}
        >
          {['اختيارات دواء', 'اختار اللي يناسبك', 'جهّز طلبك مع دواء', 'معاك كل يوم'].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        {s.cash ? (
          <strong>
            {s.cash.kind === 'amount' ? 'خصم ثابت' : 'سعر العرض'} {s.cash.value} ج.م
            {s.cash.expected !== undefined && ' بدل ' + s.cash.expected + ' ج.م'}
          </strong>
        ) : <label>
          الخصم ٪{' '}
          <input
            className="w-20 rounded-lg border p-1"
            type="number"
            min="0"
            max="99.99"
            step=".01"
            value={Number.isFinite(s.discount) ? s.discount : ''}
            onChange={(e) => edit({ discount: e.target.valueAsNumber })}
          />
        </label>}
        <label>
          <input
            type="checkbox"
            checked={s.show}
            onChange={(e) => edit({ show: e.target.checked })}
          />{' '}
          عرض السعر من ملف الرصيد
        </label>
      </div>
      <p className="text-xs">
        يوسف بيجلب تلقائيًا صورًا مطابقة للكود من مكتبة دواء المراجَعة، ويطبّق اللوجو والألوان. راجع لحد ١٠ صور قبل التحميل. التصميم مسودة فقط ومفيش نشر أو تعديل للأسعار.
      </p>
      {!valid && <p role="alert">راجع نسبة الخصم وعدد المنتجات.</p>}
      {products.map((p, i) => {
        const selection = picked[i];
        const problem = offerProblem(p, s);
        const ready = valid && !problem;
        const preview = ready ? offer(p, s) : null;
        return (
          <div className="space-y-2 rounded-xl border p-3" key={i}>
            <b dir="auto">
              {p.code} · {p.name}
            </b>
            <p>
              {p.branch} · {p.qty} علبة · {p.day} · الصلاحية {p.expiry || 'تحتاج تأكيد يدوي'}
            </p>
            {!p.price && <p>مفيش سعر موحّد مؤكّد للفرع. متاح تصميم من غير سعر بعد مراجعة الصنف.</p>}
            {preview && s.show && <p>{[preview.price, preview.before, preview.duration].filter(Boolean).join(' · ')}</p>}
            {problem && <p role="alert">{problem}</p>}
            {selection && getVerifiedProductImage(p.code) && (
              <p className="text-xs">
                الصورة المعتمدة: {getVerifiedProductImage(p.code)?.source}{' · '}
                {getVerifiedProductImage(p.code)?.productUrl && (
                  <a href={getVerifiedProductImage(p.code)!.productUrl!} target="_blank" rel="noreferrer" className="underline">صفحة المنتج</a>
                )}
              </p>
            )}
            {!selection && imageStatus[i] === 'loading' && <p role="status">بجلب الصورة المطابقة للكود تلقائيًا…</p>}
            {!selection && imageStatus[i] === 'missing' && <p>مفيش صورة معتمدة لهذا الكود في المكتبة الحالية. استخدم صورة بديلة لو متاحة.</p>}
            {!selection && imageStatus[i] === 'failed' && <p role="status">المصدر تعذّر تحميله من المتصفح. تقدر تختار صورة بديلة.</p>}
            <input
              aria-label={'صورة بديلة ' + p.code + ' ' + p.branch}
              className="block max-w-full text-xs"
              type="file"
              disabled={!ready || (!selection && selected.length >= 10)}
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                e.target.value = '';
                const next = { ...picked };
                delete next[i];
                if (file.size > 5 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
                  setPicked(next);
                  note('اختار JPG أو PNG أو WebP لحد ٥ ميجا.');
                  return;
                }
                note('');
                setImageStatus((current) => ({ ...current, [i]: 'manual' }));
                setPicked({ ...next, [i]: { file, reviewed: false } });
              }}
            />
            {selection && (
              <button
                className={btn}
                onClick={() => {
                  const next = { ...picked };
                  delete next[i];
                  setPicked(next);
                  setImageStatus((current) => ({ ...current, [i]: getVerifiedProductImage(p.code) ? 'failed' : 'missing' }));
                  note('');
                }}
                type="button"
              >
                إزالة الصورة
              </button>
            )}
            {ready && selection && (
              <>
                <Proof settings={s} file={selection.file} item={p} />
                <p className="whitespace-pre-line">{preview?.caption}</p>
                <label className="block">
                  <input
                    type="checkbox"
                    checked={selection.reviewed}
                    onChange={(e) =>
                      setPicked({ ...picked, [i]: { ...selection, reviewed: e.target.checked } })
                    }
                  />{' '}
                  راجعت الصورة والكود والنوع والحجم والصلاحية وتفاصيل العرض
                </label>
                <button
                  className={btn}
                  type="button"
                  disabled={!selection.reviewed}
                  onClick={() => save([i], false)}
                >
                  تحميل PNG
                </button>
                <button
                  className={btn}
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(offer(p, s).caption);
                      note('اتنسخ الكابشن.');
                    } catch {
                      note('حدد الكابشن وانسخه يدويًا.');
                    }
                  }}
                >
                  نسخ الكابشن
                </button>
              </>
            )}
          </div>
        );
      })}
      <button
        className={btn}
        type="button"
        disabled={!valid || !selected.length || selected.some((i) => !picked[i].reviewed || !!offerProblem(products[i], s))}
        onClick={() => save(selected, true)}
      >
        تحميل الصور والكابشن ZIP ({selected.length})
      </button>
      <p role="status">{status}</p>
    </fieldset>
  );
}
