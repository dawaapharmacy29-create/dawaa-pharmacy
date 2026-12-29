import type { CashOffer } from './youssefAmounts';
import { branches, cairoToday } from './youssefConversation';
import { branchStock, type Candidate } from './youssefLookup';
import type { InvItemSearch } from './inventory/stock';

export type Format = 'story' | 'post' | 'square';
export type Settings = {
  format: Format;
  discount: number;
  cash?: CashOffer;
  durationDays?: number;
  show: boolean;
  theme: 'auto' | 'navy' | 'mint';
  headline: string;
  /** «عرض الـ3 أيام» = القالب المعتمد، في youssefOfferTemplate. */
  template?: 'plain' | 'threeDays';
};
export const heights = { story: 1920, post: 1350, square: 1080 };
export function validateBatch(
  rows: Candidate[],
  current: InvItemSearch,
  minimum: number,
  show: boolean
) {
  if (!rows.length || rows.length > 50 || current.day !== cairoToday()) return false;
  return rows.every((p) => {
    const hits = current.rows.filter((r) => r.code === p.code);
    if (hits.length !== 1 || p.day !== current.day || !branches.includes(p.branch)) return false;
    const hit = hits[0];
    const { qty, price, expiry, verified } = branchStock(hit, p.branch);
    return (
      verified &&
      hit.name?.trim() === p.name.trim() &&
      Number.isFinite(qty) &&
      qty >= minimum &&
      qty === p.qty &&
      expiry === p.expiry &&
      (!p.expiry || p.expiry > current.day) &&
      (!show || (Number.isFinite(p.price) && p.price > 0 && p.price === price))
    );
  });
}
export function offerProblem(p: Candidate, s: Settings): string {
  if (!Number.isFinite(s.discount) || s.discount < 0 || s.discount >= 100)
    return 'راجع نسبة الخصم.';
  if ((s.show || s.cash) && (!Number.isFinite(p.price) || p.price <= 0))
    return 'محتاج سعر ملف صحيح لتأكيد العرض.';
  if (s.cash) {
    if (s.cash.expected !== undefined && s.cash.expected !== p.price)
      return 'السعر الأصلي في الطلب مختلف عن سعر الملف. راجع السعر قبل التصميم.';
    if (
      s.discount ||
      !Number.isFinite(s.cash.value) ||
      s.cash.value <= 0 ||
      s.cash.value >= p.price
    )
      return 'قيمة العرض بالجنيه لازم تكون موجبة وأقل من سعر الملف.';
  } else if (s.show && Math.round(p.price * (100 - s.discount)) < 1) {
    return 'السعر بعد الخصم أقل من قرش. راجع العرض.';
  }
  return '';
}

export function offer(p: Candidate, s: Settings) {
  const problem = offerProblem(p, s);
  if (problem) throw Error(problem);
  // Convert pounds to piastres before subtracting. Never use a cash value as a rate.
  const cents = s.cash
    ? s.cash.kind === 'amount'
      ? Math.round(p.price * 100) - Math.round(s.cash.value * 100)
      : Math.round(s.cash.value * 100)
    : Math.round(p.price * (100 - s.discount));
  const price = s.show ? (cents / 100).toFixed(2) + ' ج.م' : '';
  const discount = s.cash
    ? s.show && s.cash.kind === 'amount'
      ? 'خصم ' + s.cash.value + ' ج.م'
      : ''
    : s.discount
      ? 'خصم ' + s.discount + '٪'
      : '';
  const before = s.show && (s.discount || s.cash) ? 'بدل ' + p.price.toFixed(2) + ' ج.م' : '';
  const duration =
    s.durationDays === 1
      ? 'لمدة يوم واحد'
      : s.durationDays === 2
        ? 'لمدة يومين'
        : s.durationDays
          ? 'لمدة ' + s.durationDays + (s.durationDays <= 10 ? ' أيام' : ' يوم')
          : '';
  const caption = [
    s.headline,
    p.name,
    discount,
    [price, before].filter(Boolean).join(' '),
    duration,
    // عرض على صلاحية قريبة: العميل لازم يعرف الشهر.
    p.near && p.expiry ? 'الصلاحية لحد ' + Number(p.expiry.slice(5, 7)) + '/' + p.expiry.slice(0, 4) : '',
    'صيدليات دواء • ابعتلنا رسالة عشان نأكدلك التوفر ونجهّز طلبك.',
  ]
    .filter(Boolean)
    .join('\n');
  return { price, before, discount, caption, duration };
}
export async function localPhoto(file: File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024)
    throw Error('Unsupported photo');
  const photo = await createImageBitmap(file);
  if (photo.width * photo.height > 16000000) {
    photo.close();
    throw Error('Image too large');
  }
  return photo;
}
export async function dawaaLogo() {
  const im = new Image();
  im.src = '/dawaa-logo-full.jpeg';
  await im.decode();
  return im;
}
export async function drawDesign(product: Candidate, file: File, s: Settings) {
  const { price, before, discount, duration } = offer(product, s);
  const logo = await dawaaLogo();
  const photo = await localPhoto(file);
  try {
    const c = document.createElement('canvas'),
      H = heights[s.format];
    c.width = 1080;
    c.height = H;
    const g = c.getContext('2d');
    if (!g) throw Error('No canvas');
    const navy = '#0c2236',
      teal = '#00998c',
      mint = '#73f6de';
    const key =
      product.name.toLowerCase().split(/\s+/)[0] +
      (/cream|serum|كريم|سيرم/i.test(product.name) ? 'skin' : '');
    const dark =
      s.theme === 'auto'
        ? Array.from(key).reduce((n, ch) => n + ch.charCodeAt(0), 0) % 2 === 0
        : s.theme === 'navy';
    const ink = dark ? 'white' : navy;
    const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(x, y, w, h, r);
      g.fill();
    };
    const label = (t: string, y: number, size: number, color: string, width = 930, x = 540) => {
      g.font = 'bold ' + size + 'px Tahoma, Arial, sans-serif';
      g.fillStyle = color;
      g.direction = 'rtl';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(t, x, y, width);
    };
    const bg = g.createLinearGradient(0, 0, 920, H);
    bg.addColorStop(0, dark ? navy : '#f6fffc');
    bg.addColorStop(1, dark ? '#064755' : '#b4f4ea');
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, H);
    for (const [x, y, r] of [
      [1020, 80, 430],
      [90, H - 460, 390],
    ]) {
      g.lineWidth = 105;
      g.strokeStyle = dark ? '#32efda16' : '#1fd1b51f';
      g.beginPath();
      g.arc(x, y, r, 0, 2 * Math.PI);
      g.stroke();
    }
    const top = H === 1920 ? 160 : 30,
      bottom = H === 1920 ? 1770 : H - 36;
    box(76, top, 146, 164, 32, 'white');
    g.drawImage(logo, 85, top, 128, 160);
    label(s.headline, top + 86, 68, ink, 670, 640);
    const start = top + 208,
      end = bottom - (price ? 350 : 264);
    box(76, start, 928, end - start, 62, 'white');
    const k = Math.min(802 / photo.width, (end - start - 88) / photo.height);
    g.drawImage(
      photo,
      540 - (photo.width * k) / 2,
      (start + end - photo.height * k) / 2,
      photo.width * k,
      photo.height * k
    );
    if (discount) {
      box(659, start - 24, 312, 95, 40, dark ? mint : teal);
      label(discount, start + 25, 48, dark ? navy : 'white', 270, 815);
    }
    label(product.name, end + 77, 58, ink);
    if (price) {
      label(price, end + 174, 60, dark ? mint : '#006b62', 475, before ? 732 : 540);
      if (before) label(before, end + 174, 41, ink, 382, 292);
    }
    box(75, bottom - 92, 930, 92, 45, dark ? mint : navy);
    label(
      [duration, 'ابعتلنا رسالة للطلب'].filter(Boolean).join('  •  '),
      bottom - 46,
      42,
      dark ? navy : 'white',
      830
    );
    return await new Promise<Blob>((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(Error('No PNG'))), 'image/png')
    );
  } finally {
    photo.close();
  }
}
