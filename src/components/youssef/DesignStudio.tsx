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
  onReady,
}: {
  onReady: () => void;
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
    <img
      className="mx-auto max-h-[35dvh] w-auto max-w-full rounded-xl shadow-sm sm:max-h-[54dvh]"
      src={src}
      alt={'معاينة ' + item.code + ' · ' + item.branch}
      onLoad={onReady}
      onError={() => setSrc('error')}
    />
  ) : (
    <p>بجهز المعاينة…</p>
  );
}
export default function DesignStudio({
  products,
  choice,
  onDismiss,
}: {
  onDismiss: () => void;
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, select] = useState(0);
  const [gallery, showAll] = useState(false);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  const [revision, redraw] = useState(0);
  const [photoVersion, bumpPhoto] = useState<Record<number, number>>({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const modal = dialog.current;
    modal?.showModal();
    return () => {
      modal?.close();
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
    setLoaded({});
    redraw((n) => n + 1);
    review(selected, false);
  }
  function review(ids: number[], checked: boolean) {
    setPicked((current) => {
      const next = { ...current };
      for (const i of ids) {
        if (current[i] && (!checked || loaded[i])) next[i] = { ...current[i], reviewed: checked };
      }
      return next;
    });
  }
  function replacePhoto(i: number, file?: File) {
    if (file && (file.size > 5 * 1024 * 1024 || !/^image\/(jpeg|png|webp)$/.test(file.type))) {
      note('اختار JPG أو PNG أو WebP لحد ٥ ميجا.');
      return;
    }
    note('');
    // Drop the old image node before it can acknowledge a replacement file.
    bumpPhoto((prev) => ({ ...prev, [i]: (prev[i] || 0) + 1 }));
    setLoaded((prev) => ({ ...prev, [i]: false }));
    setImageStatus((current) => ({ ...current, [i]: file ? 'manual' : 'missing' }));
    setPicked((prev) => {
      const next = { ...prev };
      if (file) next[i] = { file, reviewed: false, source: 'manual' };
      else delete next[i];
      return next;
    });
  }
  function confirmed(i: number) {
    return loaded[i] && picked[i]?.reviewed && !problemOf(products[i], s, arts?.[products[i].code]);
  }
  async function save(ids: number[], zip: boolean) {
    if (!valid || busy || !ids.length || !ids.every(confirmed)) return;
    const batch = ids.map((i) => products[i]);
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
  const many = products.length > 1;
  const reviewed = selected.filter(confirmed).length;
  const canZip = valid && selected.length > 0 && reviewed === selected.length;
  const archive = (
    <button type="button" className={btn} disabled={!canZip} onClick={() => save(selected, true)}>
      {many ? 'تحميل المجموعة' : 'تحميل الصورة والكابشن'} ZIP {many && '(' + selected.length + ')'}
    </button>
  );
  const settings = (
    <details className="rounded-xl border bg-slate-50 p-3">
      <summary className="cursor-pointer font-bold text-teal-800">
        {many ? 'تعديل العرض والشكل للكل' : 'تعديل العرض والشكل'}
      </summary>
      <div className="mt-3 flex flex-wrap items-center gap-3">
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
    </details>
  );
  return (
    <dialog
      ref={dialog}
      aria-label="استوديو دواء"
      dir="rtl"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onDismiss();
      }}
      className="fixed inset-0 m-auto max-h-[94dvh] w-[96vw] max-w-2xl overflow-y-auto overscroll-contain whitespace-normal rounded-2xl bg-white p-0 text-right text-sm leading-relaxed text-slate-900 shadow-xl backdrop:bg-slate-950/60"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-4 py-3">
        <h2 className="font-bold">
          استوديو دواء <span className="mr-2 text-xs font-normal text-slate-600">مسودة</span>
        </h2>
        <button type="button" disabled={busy} className={btn} onClick={onDismiss}>
          إغلاق
        </button>
      </header>
      <fieldset disabled={busy} className="min-w-0 space-y-3 p-4">
        {many && (
          <>
            <div className="flex items-center gap-2">
              {!gallery && (
                <select
                  aria-label="اختيار التصميم"
                  className={field + ' min-w-0 flex-1'}
                  value={index}
                  onChange={(e) => {
                    select(Number(e.target.value));
                    note('');
                  }}
                >
                  {products.map((p, i) => (
                    <option key={i} value={i}>
                      {confirmed(i) ? '✓ ' : ''}
                      {i + 1} من {products.length} · {p.branch} · {p.code} · {p.name}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" className={btn} onClick={() => showAll(!gallery)}>
                {gallery ? 'تصميم واحد' : 'عرض الكل'}
              </button>
            </div>
            {settings}
          </>
        )}
        {products.map((p, i) => {
          if (!gallery && i !== index) return null;
          const selection = picked[i],
            art = arts?.[p.code];
          const problem = problemOf(p, s, art);
          const used = offerSettings(s, art, p.percent);
          const preview = valid && !problem ? offer(p, used) : null;
          const source =
            selection?.source === 'catalog' && !art ? getVerifiedProductImage(p.code) : null;
          const loading = !arts || imageStatus[i] === 'loading';
          const upload = (
            <label
              className={
                btn + ' inline-block cursor-pointer bg-white text-teal-800 focus-within:ring-2'
              }
            >
              {selection ? 'تغيير الصورة' : 'اختار صورة المنتج'}
              <input
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label={'صورة المنتج ' + p.code + ' ' + p.branch}
                disabled={loading || (!selection && selected.length >= MAX_DESIGNS)}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) replacePhoto(i, file);
                }}
              />
            </label>
          );
          return (
            <section
              key={i}
              className="grid items-center gap-3 border-b pb-4 last-of-type:border-0 last-of-type:pb-0 sm:grid-cols-2 sm:gap-5"
            >
              <div className="min-w-0 space-y-1 sm:self-end">
                <p className="text-xs font-bold text-teal-800">
                  {p.branch} · كود {p.code}
                </p>
                <h3 className="break-words text-base font-bold">
                  <bdi dir={/[ء-ي]/.test(p.name) ? 'rtl' : 'auto'}>{p.name}</bdi>
                </h3>
                <p className="text-xs text-slate-600">
                  الرصيد {p.qty} · الصلاحية <bdi>{p.expiry || 'تحتاج تأكيد يدوي'}</bdi>
                </p>
                {preview && (
                  <p className="font-bold text-teal-800">
                    {[
                      { story: 'ستوري', post: 'بوست', square: 'مربع' }[used.format],
                      preview.discount,
                      preview.price || 'من غير سعر',
                      preview.before,
                      preview.duration,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {!p.price && <p>سعر الفرع مش مؤكّد. اختار تصميم بسيط من غير سعر.</p>}
                {problem && (
                  <p role="alert" className="text-red-700">
                    {problem}
                  </p>
                )}
              </div>
              <div className="flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl bg-slate-100 p-2 text-center sm:col-start-2 sm:row-start-1 sm:row-span-2">
                {selection && preview ? (
                  <Proof
                    key={revision + '-' + (photoVersion[i] || 0)}
                    settings={s}
                    picked={selection}
                    item={p}
                    art={art}
                    onReady={() => setLoaded((prev) => (prev[i] ? prev : { ...prev, [i]: true }))}
                  />
                ) : loading ? (
                  <p role="status">بجهز صورة الصنف…</p>
                ) : !selection ? (
                  <>
                    <p>
                      {imageStatus[i] === 'failed'
                        ? 'تعذّر تحميل الصورة. اختار صورة من جهازك.'
                        : 'محتاجين صورة للصنف ده.'}
                    </p>
                    {upload}
                  </>
                ) : (
                  <p>راجع إعدادات العرض عشان تظهر المعاينة.</p>
                )}
              </div>
              <div className="min-w-0 space-y-3 sm:self-start">
                {!many && settings}
                {selection && (
                  <>
                    <details className="text-xs">
                      <summary className="cursor-pointer font-bold text-slate-700">
                        الصورة والكابشن
                      </summary>
                      <div className="mt-2 space-y-2">
                        <p>
                          {selection.source === 'manual'
                            ? 'صورة من جهازك'
                            : source?.source || 'صورة من مكتبة دواء'}{' '}
                          · ملف الرصيد {p.day}
                          {source?.productUrl && (
                            <a
                              href={source.productUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="mr-2 underline"
                            >
                              صفحة المنتج
                            </a>
                          )}
                        </p>
                        {upload}
                        <button
                          type="button"
                          className={btn + ' mr-1'}
                          onClick={() => replacePhoto(i)}
                        >
                          {many ? 'شيله من المجموعة' : 'إزالة الصورة'}
                        </button>
                        {preview && (
                          <>
                            <p className="whitespace-pre-line">{preview.caption}</p>
                            <button
                              type="button"
                              className={btn}
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(preview.caption);
                                  note('اتنسخ الكابشن.');
                                } catch {
                                  note('حدد الكابشن وانسخه يدويًا.');
                                }
                              }}
                            >
                              نسخ الكابشن
                            </button>
                            {!many && archive}
                          </>
                        )}
                      </div>
                    </details>
                    {preview && (
                      <>
                        <label className="flex items-center gap-2 text-xs font-bold">
                          <input
                            type="checkbox"
                            className="h-4 w-4 shrink-0 accent-teal-700"
                            disabled={!loaded[i]}
                            checked={!!confirmed(i)}
                            onChange={(e) => review([i], e.target.checked)}
                          />
                          راجعت الصورة والصنف والحجم والصلاحية والعرض
                        </label>
                        <button
                          className={btn + ' w-full bg-teal-700 py-3 text-sm text-white'}
                          type="button"
                          disabled={!confirmed(i)}
                          onClick={() => save([i], false)}
                        >
                          تحميل التصميم PNG
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </section>
          );
        })}
        {many && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            {gallery && selected.length > 1 && (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={canZip}
                  disabled={selected.some((i) => !loaded[i])}
                  onChange={(e) => review(selected, e.target.checked)}
                />
                راجعت كل الصور والأصناف والصلاحية والعروض
              </label>
            )}
            <span className="text-xs">
              راجعت {reviewed} من {selected.length} · من غير صورة{' '}
              {products.length - selected.length}
            </span>
            {archive}
          </div>
        )}
      </fieldset>
      {status && (
        <p
          role="status"
          className="sticky bottom-0 border-t bg-teal-50 p-3 text-center text-teal-950"
        >
          {status}
        </p>
      )}
    </dialog>
  );
}
