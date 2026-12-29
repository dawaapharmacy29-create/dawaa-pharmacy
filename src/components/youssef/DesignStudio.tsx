import { MAX_DESIGNS } from '@/lib/youssefOfferItems';
import { useState, useEffect, useRef } from 'react';
import {
  drawDesign,
  localPhoto,
  offer,
  offerProblem,
  validateBatch,
  type Settings,
  type Format,
} from '@/lib/youssefDesign';
import { branches } from '@/lib/youssefConversation';
import type { Candidate } from '@/lib/youssefLookup';
import type { Choice } from '@/lib/youssefIntent';
import {
  drawOffer,
  offerArts,
  offerPhoto,
  offerSettings,
  offerTemplateProblem,
  type OfferArt,
} from '@/lib/youssefOfferTemplate';
import { fetchVerifiedProductImage, getVerifiedProductImage } from '@/lib/youssefProductImages';

const btn = 'rounded-xl border p-2 text-xs font-bold disabled:opacity-40';
const field = btn + ' bg-white text-slate-900';
type Selected = { file: File; reviewed: boolean; source: 'catalog' | 'manual' };
const threeDays = (s: Settings) => s.template === 'threeDays';
async function render(item: Candidate, { file, source }: Selected, s: Settings, art?: OfferArt) {
  if (!threeDays(s)) return drawDesign(item, file, s);
  const photo = await localPhoto(file);
  try {
    return await drawOffer(item, photo, s, art, source === 'catalog' && !!art);
  } finally {
    photo.close();
  }
}
const problemOf = (item: Candidate, s: Settings, art?: OfferArt) =>
  threeDays(s) ? offerTemplateProblem(item, s, art) : offerProblem(item, s);
// المعاينات بتترسم واحدة واحدة وبحجم صغير، عشان ٥٠ تصميم مايتقلوش الموبايل.
let queue: Promise<unknown> = Promise.resolve();
async function resized(png: Blob, width: number, quality: number, kind = 'image/jpeg') {
  const full = await createImageBitmap(png);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round((full.height * width) / full.width);
  const g = c.getContext('2d');
  if (!g) throw Error('No canvas');
  g.imageSmoothingQuality = 'high';
  g.drawImage(full, 0, 0, c.width, c.height);
  full.close();
  return await new Promise<Blob>((ok, no) =>
    c.toBlob((b) => (b ? ok(b) : no(Error('No image'))), kind, quality)
  );
}
function Proof({
  item,
  picked,
  settings,
  art,
}: {
  item: Candidate;
  picked: Selected;
  settings: Settings;
  art?: OfferArt;
}) {
  const { file, source } = picked;
  const [src, setSrc] = useState('');
  useEffect(() => {
    let active = true;
    setSrc('');
    const job = queue.then(async () =>
      active
        ? resized(await render(item, { file, source, reviewed: false }, settings, art), 540, 0.86)
        : null
    );
    queue = job.catch(() => null);
    job
      .then((blob) => {
        if (active && blob) {
          // سياسة أمان الموقع بتمنع صور blob:، فالمعاينة بتتعرض كـ data:.
          const reader = new FileReader();
          reader.onload = () => active && setSrc(String(reader.result));
          reader.onerror = () => active && setSrc('error');
          reader.readAsDataURL(blob);
        }
      })
      .catch(() => {
        if (active) setSrc('error');
      });
    return () => {
      active = false;
    };
  }, [item, file, source, settings, art]);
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
    // «ستوري عرض 3 أيام» بيفتح على القالب المعتمد على طول.
    template:
      !choice.post && !choice.hidePrice && choice.durationDays === 3 ? 'threeDays' : 'plain',
  });
  const [arts, setArts] = useState<Record<string, OfferArt> | null>(null);
  const [busy, lock] = useState(false),
    [status, note] = useState('');
  const [imageStatus, setImageStatus] = useState<
    Record<number, 'loading' | 'ready' | 'failed' | 'missing' | 'manual'>
  >({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    // الصور المفرّغة المعتمدة بتاعة القالب أولى من صور المواقع.
    void (async () => {
      const ready = await offerArts(products.map((p) => p.code)).catch(
        () => ({}) as Record<string, OfferArt>
      );
      if (!active) return;
      setArts(ready);
      const rows = products.map((item, index) => ({
        item,
        index,
        image: !!ready[item.code] || !!getVerifiedProductImage(item.code),
      }));
      const targets = rows.filter((row) => row.image).slice(0, MAX_DESIGNS);
      setImageStatus(
        Object.fromEntries(
          rows.map(({ index, image }) => [index, image ? 'loading' : 'missing'])
        ) as Record<number, 'loading' | 'missing'>
      );
      let cursor = 0;
      async function worker() {
        while (active && cursor < targets.length) {
          const { item, index } = targets[cursor++];
          try {
            const file = await (ready[item.code]
              ? offerPhoto(item.code)
              : fetchVerifiedProductImage(item.code));
            if (!active) return;
            setPicked((current) =>
              current[index]
                ? current
                : { ...current, [index]: { file, reviewed: false, source: 'catalog' } }
            );
            setImageStatus((current) => ({ ...current, [index]: 'ready' }));
          } catch {
            if (!active) return;
            setImageStatus((current) => ({ ...current, [index]: 'failed' }));
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(3, targets.length) }, () => worker()));
    })();
    return () => {
      active = false;
    };
  }, [products]);
  const selected = Object.keys(picked).map(Number);
  const valid =
    s.discount >= 0 &&
    s.discount < 100 &&
    Number.isFinite(s.discount) &&
    selected.length <= MAX_DESIGNS;
  function edit(changes: Partial<Settings>) {
    set({ ...s, ...changes });
    note('');
    setPicked(Object.fromEntries(selected.map((i) => [i, { ...picked[i], reviewed: false }])));
  }
  async function save(ids: number[], zip: boolean) {
    if (!valid || busy || !ids.length || ids.some((i) => !picked[i]?.reviewed)) return;
    const batch = ids.map((i) => products[i]);
    if (batch.some((p) => problemOf(p, s, arts?.[p.code]))) return;
    lock(true);
    note('براجع أحدث رصيد والأسعار…');
    try {
      const { searchInventoryItems, download } = await import('@/lib/inventory/stock');
      const codes = batch.map((p) => p.code);
      if (!codes.every((code) => /^\d{2,12}$/.test(code))) throw Error('invalid code');
      const latest = await searchInventoryItems([...new Set(codes)]);
      if (!mounted.current) return;
      if (!validateBatch(batch, latest, choice.minimum, s.show || !!s.cash || threeDays(s))) {
        note('الرصيد أو بيانات الصنف اتغيّرت أو تعذّر تأكيدها. اطلب ترشيح جديد قبل التحميل.');
        return;
      }
      const files: Record<string, Uint8Array> = {};
      for (const i of ids) {
        if (!mounted.current) return;
        const item = products[i],
          name =
            item.code +
            '-' +
            (item.branch === branches[0] ? 'shokry' : 'shami') +
            '-' +
            (threeDays(s) ? '3days' : s.format);
        const art = arts?.[item.code];
        const png = await render(item, picked[i], s, art);
        if (!mounted.current) return;
        if (!zip) {
          download(png, name + '.png');
          note('اتجهّز ملف الصورة.');
          return;
        }
        if (files[name + '.txt']) throw Error('Duplicate');
        // ٥٠ صورة PNG بتعدي ١٠٠ ميجا. الدفعات الكبيرة JPG بنفس المقاس.
        const small = ids.length > 10;
        const image = small ? await resized(png, 1080, 0.93) : png;
        files[name + (small ? '.jpg' : '.png')] = new Uint8Array(await image.arrayBuffer());
        note('بجهز ' + (ids.indexOf(i) + 1) + ' من ' + ids.length + '…');
        files[name + '.txt'] = new TextEncoder().encode(
          offer(item, offerSettings(s, art, item.percent)).caption
        );
      }
      const { zipSync } = await import('fflate');
      if (!mounted.current) return;
      download(
        new Blob([Uint8Array.from(zipSync(files, { level: 0 }))], { type: 'application/zip' }),
        'Dawaa-' + (threeDays(s) ? '3days' : s.format) + '.zip'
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
          className={field}
          aria-label="القالب"
          value={s.template}
          onChange={(e) => edit({ template: e.target.value as Settings['template'] })}
        >
          <option value="threeDays">عرض الـ3 أيام · المعتمد</option>
          <option value="plain">تصميم بسيط</option>
        </select>
        {!threeDays(s) && (
          <>
            <select
              className={field}
              aria-label="مقاس التصميم"
              value={s.format}
              onChange={(e) => edit({ format: e.target.value as Format })}
            >
              <option value="story">ستوري 1080×1920</option>
              <option value="post">بوست 1080×1350</option>
              <option value="square">مربع 1080×1080</option>
            </select>
            <select
              className={field}
              aria-label="الخلفية"
              value={s.theme}
              onChange={(e) => edit({ theme: e.target.value as Settings['theme'] })}
            >
              <option value="auto">حسب البراند والنوع</option>
              <option value="navy">كحلي</option>
              <option value="mint">نعناعي</option>
            </select>
            <select
              className={field}
              aria-label="عنوان التصميم"
              value={s.headline}
              onChange={(e) => edit({ headline: e.target.value })}
            >
              {['اختيارات دواء', 'اختار اللي يناسبك', 'جهّز طلبك مع دواء', 'معاك كل يوم'].map(
                (t) => (
                  <option key={t}>{t}</option>
                )
              )}
            </select>
          </>
        )}
        {s.cash && !threeDays(s) ? (
          <strong>
            {s.cash.kind === 'amount' ? 'خصم ثابت' : 'سعر العرض'} {s.cash.value} ج.م
            {s.cash.expected !== undefined && ' بدل ' + s.cash.expected + ' ج.م'}
          </strong>
        ) : (
          <label>
            الخصم ٪{' '}
            <input
              className="w-20 rounded-lg border bg-white p-1 text-slate-900 placeholder:text-slate-500"
              type="number"
              min="0"
              max="99.99"
              step=".01"
              value={
                Number.isFinite(s.discount) && !(threeDays(s) && !s.discount) ? s.discount : ''
              }
              placeholder={threeDays(s) ? 'المعتمدة' : undefined}
              onChange={(e) =>
                edit({
                  discount: threeDays(s) && !e.target.value ? 0 : e.target.valueAsNumber,
                  ...(threeDays(s) && { cash: undefined }),
                })
              }
            />
          </label>
        )}
        {threeDays(s) && products.length === 1 && (
          <label>
            السعر بعد الخصم{' '}
            <input
              className="w-24 rounded-lg border bg-white p-1 text-slate-900 placeholder:text-slate-500"
              type="number"
              min="1"
              step=".01"
              placeholder="تلقائي"
              value={s.cash?.kind === 'final' && Number.isFinite(s.cash.value) ? s.cash.value : ''}
              onChange={(e) =>
                edit({
                  discount: 0,
                  cash: e.target.value
                    ? { kind: 'final', value: e.target.valueAsNumber }
                    : undefined,
                })
              }
            />{' '}
            ج.م
          </label>
        )}
        {!threeDays(s) && (
          <label>
            <input
              type="checkbox"
              checked={s.show}
              onChange={(e) => edit({ show: e.target.checked })}
            />{' '}
            عرض السعر من ملف الرصيد
          </label>
        )}
      </div>
      <p className="text-xs">
        يوسف بيجلب تلقائيًا صورًا مطابقة للكود من مكتبة دواء المراجَعة، ويطبّق اللوجو والألوان. راجع
        لحد ٥٠ صورة قبل التحميل. التصميم مسودة فقط ومفيش نشر أو تعديل للأسعار.
      </p>
      {!valid && <p role="alert">راجع نسبة الخصم وعدد المنتجات.</p>}
      {selected.length > 1 && (
        <label className="block font-bold">
          <input
            type="checkbox"
            checked={selected.every((i) => picked[i].reviewed)}
            onChange={(e) =>
              setPicked(
                Object.fromEntries(
                  selected.map((i) => [i, { ...picked[i], reviewed: e.target.checked }])
                )
              )
            }
          />{' '}
          راجعت الـ{selected.length} تصميم كلهم: الصور والأسعار والصلاحية
        </label>
      )}
      {products.map((p, i) => {
        const selection = picked[i];
        const art = arts?.[p.code];
        const problem = problemOf(p, s, art);
        const used = offerSettings(s, art, p.percent);
        const ready = valid && !problem;
        const preview = ready ? offer(p, used) : null;
        return (
          <div className="space-y-2 rounded-xl border p-3" key={i}>
            <b dir="auto">
              {p.code} · {p.name}
            </b>
            <p>
              {p.branch} · {p.qty} علبة · {p.day} · الصلاحية {p.expiry || 'تحتاج تأكيد يدوي'}
            </p>
            {!p.price && <p>مفيش سعر موحّد مؤكّد للفرع. متاح تصميم من غير سعر بعد مراجعة الصنف.</p>}
            {preview && used.show && (
              <p>{[preview.price, preview.before, preview.duration].filter(Boolean).join(' · ')}</p>
            )}
            {problem && <p role="alert">{problem}</p>}
            {selection?.source === 'catalog' && getVerifiedProductImage(p.code) && (
              <p className="text-xs" hidden={!!art}>
                الصورة المعتمدة: {getVerifiedProductImage(p.code)?.source}
                {' · '}
                {getVerifiedProductImage(p.code)?.productUrl && (
                  <a
                    href={getVerifiedProductImage(p.code)!.productUrl!}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    صفحة المنتج
                  </a>
                )}
              </p>
            )}
            {!selection && imageStatus[i] === 'loading' && (
              <p role="status">بجلب الصورة المطابقة للكود تلقائيًا…</p>
            )}
            {!selection && imageStatus[i] === 'missing' && (
              <p>مفيش صورة معتمدة لهذا الكود في المكتبة الحالية. استخدم صورة بديلة لو متاحة.</p>
            )}
            {!selection && imageStatus[i] === 'failed' && (
              <p role="status">المصدر تعذّر تحميله من المتصفح. تقدر تختار صورة بديلة.</p>
            )}
            <input
              aria-label={'صورة بديلة ' + p.code + ' ' + p.branch}
              className="block max-w-full text-xs"
              type="file"
              disabled={!ready || (!selection && selected.length >= MAX_DESIGNS)}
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
                setPicked({ ...next, [i]: { file, reviewed: false, source: 'manual' } });
              }}
            />
            {selection && (
              <button
                className={btn}
                onClick={() => {
                  const next = { ...picked };
                  delete next[i];
                  setPicked(next);
                  note('');
                }}
                type="button"
              >
                {products.length > 1 ? 'شيله من العروض' : 'إزالة الصورة'}
              </button>
            )}
            {ready && selection && (
              <>
                <Proof settings={s} picked={selection} item={p} art={art} />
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
                      await navigator.clipboard.writeText(offer(p, used).caption);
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
        disabled={
          !valid ||
          !selected.length ||
          selected.some(
            (i) => !picked[i].reviewed || !!problemOf(products[i], s, arts?.[products[i].code])
          )
        }
        onClick={() => save(selected, true)}
      >
        تحميل الصور والكابشن ZIP ({selected.length})
      </button>
      <p role="status">{status}</p>
    </fieldset>
  );
}
