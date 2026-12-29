import type { Candidate } from './youssefLookup';
import { offer, offerProblem, type Settings } from './youssefDesign';

/**
 * قالب «عرض الـ3 أيام» المعتمد من صاحب الصيدلية (16/12/2026).
 * نفس مقاسات التصميمات الأصلية بالظبط: لوحة 756×1344 بتترسم على 1080×1920.
 * اللوجو والعنوان و«3 أيام فقط» جزء من الخلفية، فالمدة والمقاس ثابتين.
 */
export type OfferArt = {
  brand: string;
  lines: string[];
  size: string;
  /** النسبة المعتمدة للبراند: 25٪ أو 30٪. */
  percent: number;
  /** نص الصورة على محور العرض. */
  center: number;
};
type Row = [string, string[], string, number, number];
const ROOT = '/offer-3days/';
const GOLD = '#e9c763';

let pending: Promise<Record<string, Row>> | null = null;
export async function offerCatalog(): Promise<Record<string, OfferArt>> {
  return Object.fromEntries(Object.entries(await catalog()).map(([c, r]) => [c, toArt(r)]));
}
function catalog() {
  pending ??= fetch(ROOT + 'catalog.json')
    .then((r) => {
      if (!r.ok) throw Error('catalog');
      return r.json() as Promise<Record<string, Row>>;
    })
    .catch((e) => {
      pending = null;
      throw e;
    });
  return pending;
}
const toArt = ([brand, lines, size, percent, center]: Row): OfferArt => ({
  brand,
  lines,
  size,
  percent,
  center,
});

export async function offerArts(codes: string[]): Promise<Record<string, OfferArt>> {
  const all = await catalog();
  return Object.fromEntries(
    codes.filter((c) => Object.hasOwn(all, c)).map((c) => [c, toArt(all[c])])
  );
}
export async function offerPhoto(code: string): Promise<File> {
  if (!/^\d{4,6}$/.test(code)) throw Error('code');
  const r = await fetch(ROOT + code + '.webp');
  if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) throw Error('photo');
  return new File([await r.blob()], code + '.webp', { type: 'image/webp' });
}

/** البراند مكتوب إنجليزي في الملف، والمالك بيقوله بالعربي. */
const spoken: Record<string, string> = {
  VICHY: 'فيشي',
  'LA ROCHE-POSAY': 'لاروش بوزيه لاروش',
  CERAVE: 'سيرافي',
  EUCERIN: 'يوسيرين ايوسيرين',
  BIODERMA: 'بيوديرما',
  'ISIS PHARMA': 'ايزيس',
  URIAGE: 'يورياج',
  BIONNEX: 'بيونكس',
  AZHA: 'ازها',
  BEESLINE: 'بيزلين',
  INFINITY: 'انفينيتي',
  CLARY: 'كلاري',
  VACATION: 'فاكيشن',
  ALEJON: 'اليجون',
  CAPIXY: 'كابكسي',
  ARGENTO: 'ارجينتو',
  BOBAI: 'بوباي',
  NIVEA: 'نيفيا',
};
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** أكواد الأصناف اللي اسمها العربي فيه كل كلمات الطلب. فاضي = مفيش تطابق مؤكد. */
export function matchArabic(all: Record<string, Row>, term: string): string[] {
  const words = plain(term).split(' ').filter(Boolean);
  if (!words.length || !/[ء-ي]/.test(term)) return [];
  return Object.entries(all)
    .filter(([, [brand, lines, size]]) => {
      const has = new Set(plain([brand, spoken[brand] ?? '', ...lines, size].join(' ')).split(' '));
      return words.every(
        (w) =>
          has.has(w) || [/^ل/, /^ال/, /^لل/].some((p) => p.test(w) && has.has(w.replace(p, '')))
      );
    })
    .map(([code]) => code);
}
export async function codesForArabic(term: string) {
  return /[ء-ي]/.test(term) ? matchArabic(await catalog(), term) : [];
}

/** القالب بيثبّت المقاس والمدة وإظهار السعر، وبياخد نسبة البراند لو المالك ماحددش. */
export function offerSettings(s: Settings, art?: OfferArt, percent?: number): Settings {
  if (s.template !== 'threeDays') return s;
  return {
    ...s,
    format: 'story',
    show: true,
    durationDays: 3,
    headline: 'عرض الـ3 أيام',
    discount: s.cash ? 0 : s.discount || art?.percent || percent || 0,
  };
}
const money = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(2));
export function offerNumbers(p: Candidate, raw: Settings, art?: OfferArt) {
  const s = offerSettings(raw, art, p.percent);
  const problem = offerProblem(p, s);
  if (problem) throw Error(problem);
  const after = Number.parseFloat(offer(p, s).price);
  // بالقريب لتحت: مانكتبش نسبة أكبر من الخصم الحقيقي.
  const percent = s.cash ? Math.floor((1 - after / p.price) * 100 + 1e-9) : s.discount;
  if (!(percent >= 1)) throw Error('القالب محتاج خصم 1٪ على الأقل.');
  return { before: money(p.price), after: money(after), percent: money(percent) + '%' };
}
export function offerTemplateProblem(p: Candidate, s: Settings, art?: OfferArt): string {
  try {
    offerNumbers(p, s, art);
    return '';
  } catch (e) {
    return e instanceof Error ? e.message : 'راجع السعر والخصم.';
  }
}

/** صنف مش في الكتالوج: اسمه من ملف الرصيد متقسم على 3 سطور بالكتير. */
export function wrapName(name: string, limit = 15): string[] {
  const lines: string[] = [];
  for (const word of name.trim().split(/\s+/)) {
    const last = lines.at(-1);
    if (last !== undefined && (last + ' ' + word).length <= limit)
      lines[lines.length - 1] = last + ' ' + word;
    else lines.push(word);
  }
  return lines.length > 3 ? [...lines.slice(0, 2), lines.slice(2).join(' ')] : lines;
}

async function picture(url: string) {
  const im = new Image();
  im.src = url;
  await im.decode();
  return im;
}

/** own = الصورة هي المفرّغة المعتمدة بتاعة الصنف نفسه، مش صورة رفعها المالك. */
let platePicture: Promise<HTMLImageElement> | null = null;
function plate() {
  platePicture ??= picture(ROOT + 'plate.webp').catch((e) => {
    platePicture = null;
    throw e;
  });
  return platePicture;
}
export async function drawOffer(
  p: Candidate,
  photo: ImageBitmap,
  raw: Settings,
  art?: OfferArt,
  own = false
) {
  const { before, after, percent } = offerNumbers(p, raw, art);
  const [background] = await Promise.all([
    plate(),
    ...[600, 700, 800, 900].map((w) => document.fonts.load(w + ' 40px Cairo', 'عرض 25%')),
  ]);
  const c = document.createElement('canvas');
  c.width = 1080;
  c.height = 1920;
  const g = c.getContext('2d');
  if (!g) throw Error('No canvas');
  g.imageSmoothingQuality = 'high';
  g.drawImage(background, 0, 0, 1080, 1920);
  const k = 1080 / 756;
  g.scale(k, k);

  // الصورة واقفة على المنصة، وضلها تحتها.
  const maxW = 310,
    maxH = 535;
  const cutout = own || transparent(photo);
  const pad = cutout ? 0 : 16;
  const r = Math.min((maxW - pad * 2) / photo.width, (maxH - pad * 2) / photo.height);
  const w = photo.width * r,
    h = photo.height * r;
  const cx = own && art ? art.center : 487,
    floor = 894;
  g.save();
  g.filter = 'blur(' + 7 * k + 'px)';
  g.globalAlpha = 0.75;
  g.fillStyle = '#001317';
  g.beginPath();
  g.ellipse(cx, floor - 1, (w + pad * 2) * 0.52, 9, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.save();
  g.shadowColor = 'rgba(0,19,23,.5)';
  g.shadowBlur = 14 * k;
  g.shadowOffsetY = 5 * k;
  if (!cutout) {
    g.fillStyle = 'white';
    g.beginPath();
    g.roundRect(cx - w / 2 - pad, floor - h - pad * 2, w + pad * 2, h + pad * 2, 20);
    g.fill();
    g.shadowColor = 'transparent';
  }
  g.drawImage(photo, cx - w / 2, floor - h - pad, w, h);
  g.restore();

  g.shadowColor = 'rgba(0,13,18,.75)';
  g.shadowBlur = 6 * k;
  g.shadowOffsetY = 3 * k;
  g.textBaseline = 'alphabetic';
  const gold = (y: number, size: number) => {
    const fill = g.createLinearGradient(0, y - size, 0, y + size * 0.3);
    fill.addColorStop(0.2, '#fff0a8');
    fill.addColorStop(0.5, '#ffd257');
    fill.addColorStop(0.8, '#f3a21c');
    return fill;
  };
  /** بيصغّر الخط لو النص أعرض من مكانه بدل ما يخرج برّه. */
  const text = (
    t: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    fill: string | CanvasGradient,
    width: number,
    center = false
  ) => {
    g.direction = !center && /[ء-ي]/.test(t) ? 'rtl' : 'ltr';
    g.font = weight + ' ' + size + 'px Cairo';
    const actual =
      width === Infinity ? size : Math.min(size, (size * width) / g.measureText(t).width);
    g.font = weight + ' ' + actual + 'px Cairo';
    g.textAlign = center ? 'center' : 'left';
    g.fillStyle = fill;
    g.fillText(t, x, y);
  };
  // النسبة ممدودة لعرض الإطار زي الأصل (textLength=190).
  g.save();
  g.font = '900 96px Cairo';
  g.translate(158, 0);
  g.scale(190 / g.measureText(percent).width, 1);
  text(percent, 0, 506, 96, 900, gold(506, 96), Infinity, true);
  g.restore();
  const lines = art?.lines ?? wrapName(p.name);
  const room = Math.max(150, Math.min(185, cx - w / 2 - pad - 62));
  if (art) text(art.brand, 50, 625, 29, 700, GOLD, room);
  lines.forEach((line, i) => text(line, 50, 663 + 43 * i, 36, 800, 'white', room));
  if (art) {
    g.fillStyle = GOLD;
    g.fillRect(50, 771, 174, 2.5);
    text(art.size, 50, 808, 29, 600, 'white', room);
  }
  text(before, 200, 1161, 80, 800, 'white', 250, true);
  g.save();
  g.shadowColor = 'transparent';
  g.strokeStyle = '#ea3d52';
  g.lineWidth = 7;
  g.beginPath();
  const half = Math.max(88, Math.min(135, g.measureText(before).width / 2 + 18));
  g.moveTo(200 - half, 1143);
  g.lineTo(200 + half, 1125);
  g.stroke();
  g.restore();
  // القروش أصغر من الجنيهات زي الأصل.
  const [pounds, piastres] = after.split('.');
  const wide = (t: string, size: number) => {
    g.font = '900 ' + size + 'px Cairo';
    return g.measureText(t).width;
  };
  const cents = piastres ? '.' + piastres : '';
  const total = wide(pounds, 98) + (cents ? wide(cents, 54) : 0);
  const fit = Math.min(1, 300 / total);
  const from = 549 - (total * fit) / 2;
  text(pounds, from, 1165, 98 * fit, 900, gold(1165, 98), Infinity);
  if (cents)
    text(cents, from + wide(pounds, 98 * fit), 1165, 54 * fit, 900, gold(1165, 98), Infinity);
  return await new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(Error('No PNG'))), 'image/png')
  );
}
/** صورة مفرّغة = أركانها شفافة. غير كده بتتحط على كارت أبيض بدل ما تبان مقصوصة. */
function transparent(photo: ImageBitmap) {
  const c = document.createElement('canvas');
  c.width = c.height = 24;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return false;
  g.drawImage(photo, 0, 0, 24, 24);
  return [
    [0, 0],
    [23, 0],
    [0, 23],
    [23, 23],
  ].every(([x, y]) => g.getImageData(x, y, 1, 1).data[3] < 40);
}
