import type { InvDead, InvExpiryStore, InvNearExpiry, InvOver } from './stock';

// قرار لكل صنف في الرواكد والأوفر ستوك وقرب الانتهاء ومخزن الإكسبير (صاحب الصيدلية 2026-12-04: «القرارات تبقى أحسن وأذكى»).
// القرار = خطوة واحدة واضحة + السبب بالأرقام + أولوية (١ النهارده، ٢ الأسبوع ده، ٣ لما يبقى فيه وقت).
// نفس القرار بيظهر في الصفحة وفي الإكسيل. الترتيب جوه كل دالة هو الأهم الأول: أول شرط يتحقق هو القرار.

export type DecisionKey =
  | 'pull'
  | 'request'
  | 'transfer'
  | 'return'
  | 'push_now'
  | 'push'
  | 'review'
  | 'stop'
  | 'check'
  | 'destroy'
  | 'hold'
  | 'ok';

export type Tone = 'danger' | 'warning' | 'info' | 'success' | 'muted';
export type Urgency = 1 | 2 | 3;

export type Decision = {
  key: DecisionKey;
  /** الخطوة بكلمتين، زي «حوّلي ٣ للشامي». */
  label: string;
  /** ليه، بالأرقام. */
  why: string;
  urgency: Urgency;
  /** الكمية المقترحة للتحويل أو المرتجع. */
  qty?: number;
};

export const DECISION_META: Record<DecisionKey, { title: string; tone: Tone; hint: string }> = {
  pull: {
    title: 'اسحبيه من الرف',
    tone: 'danger',
    hint: 'صلاحيته خلصت: ينزل مخزن الإكسبير النهارده',
  },
  request: { title: 'عليه طلب عميل', tone: 'success', hint: 'كلّمي العميل اللي طالبه قبل أي حاجة' },
  transfer: { title: 'تحويل للفرع التاني', tone: 'info', hint: 'الفرع التاني بيبيعه أو محتاجه' },
  return: { title: 'مرتجع للمورد', tone: 'danger', hint: 'كلّمي المورد قبل ما يفوت ميعاد المرتجع' },
  push_now: {
    title: 'صرف فوري',
    tone: 'danger',
    hint: 'أقل من شهرين: عرض أو خصم وأولوية للدكاترة',
  },
  push: { title: 'أولوية صرف', tone: 'warning', hint: 'رشّحيه للدكاترة أو اعمليه عرض صغير' },
  review: { title: 'راجعي الشرا', tone: 'warning', hint: 'اتشرى كمية أكبر من البيع بكتير' },
  stop: { title: 'وقفي الطلب', tone: 'muted', hint: 'ماتطلبيهوش تاني لحد ما الرصيد ينزل' },
  check: { title: 'اتأكدي منه', tone: 'warning', hint: 'ممكن يكون اتحط في المخزن ده غلط' },
  destroy: {
    title: 'إعدام بمحضر',
    tone: 'muted',
    hint: 'مفيش مورد يرجعله: كلّمي الشركة أو اعدميه بمحضر',
  },
  hold: { title: 'سيبيه على الرف', tone: 'muted', hint: 'قيمته قليلة: خليه ظاهر وماتطلبيهوش تاني' },
  ok: { title: 'هيتباع في ميعاده', tone: 'success', hint: 'معدل البيع بيخلّصه قبل الصلاحية' },
};

export const URGENCY_LABEL: Record<Urgency, string> = {
  1: 'النهارده',
  2: 'الأسبوع ده',
  3: 'لما يبقى فيه وقت',
};

const f = (v: number | null | undefined, d = 0) =>
  v == null ? '—' : Number(v).toLocaleString('ar-EG', { maximumFractionDigits: d });
const money = (v: number | null | undefined) => `${f(Math.round(Number(v) || 0))} ج`;
const dm = (iso: string | null | undefined) =>
  iso ? `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}/${iso.slice(2, 4)}` : '—';
const other = (branch: string) => (branch.includes('شكري') ? 'الشامي' : 'شكري');
const toOther = (branch: string) => `لفرع ${other(branch)}`;
/** المورد الحقيقي، أو «المورد» لو المسجل جرد أو رقم. */
export const realSupplier = (s: string | null | undefined) =>
  s && s.trim() && !/جرد|شحن خارجي|متابعة|^[\d٠-٩\s]+$/.test(s.trim()) ? s.trim() : null;
const supplierOf = (s: string | null | undefined) => realSupplier(s) ?? 'المورد';
const cairoToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
/** تاريخ بعد عدد أيام، أو null لو الرقم مش منطقي (كان بيوقّع الصفحة بـ Invalid time value). */
const addDays = (days: number): string | null => {
  if (!Number.isFinite(days)) return null;
  const d = new Date(`${cairoToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
const daysSince = (iso: string | null | undefined) =>
  iso
    ? Math.round(
        (Date.parse(`${cairoToday()}T00:00:00Z`) - Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)) /
          86400000
      )
    : null;

/** الكمية اللي تتحوّل: تكفي الفرع التاني شهرين على معدله، من غير ما تزيد عن اللي عندنا. */
function transferQty(have: number, otherRate30: number, otherQty: number, months = 2) {
  if (!(otherRate30 > 0)) return 0;
  const need = Math.ceil(otherRate30 * months - Math.max(otherQty, 0));
  return Math.max(0, Math.min(Math.floor(have), need));
}

export function decideDead(r: InvDead, salesSince?: string | null): Decision {
  const exp = r.expiry_days ?? null;
  const value = Number(r.value) || 0;
  const since = salesSince ? ` من ${dm(salesSince)}` : '';
  const ago = daysSince(r.last_sale);
  // صافي بيع ٩٠ يوم صفر بس فيه بيع قريب = اتباع واترجع
  const sold = r.last_sale
    ? ago != null && ago < 90
      ? `اتباع ${dm(r.last_sale)} بس اترجع (صافي ٩٠ يوم صفر)`
      : `آخر بيع ${dm(r.last_sale)} (من ${f(ago)} يوم)`
    : `مااتباعش ولا مرة${since}`;

  if (exp != null && exp < 0)
    return {
      key: 'pull',
      label: 'اسحبيه لمخزن الإكسبير',
      why: `صلاحيته خلصت ${dm(r.nearest_expiry)}`,
      urgency: 1,
    };
  if ((r.requests ?? 0) > 0)
    return {
      key: 'request',
      label: 'كلّمي العميل اللي طالبه',
      why: `عليه ${f(r.requests)} طلب عميل مفتوح والرصيد ${f(r.qty, 1)}`,
      urgency: 1,
    };
  const tq = transferQty(r.qty, r.other_rate30, r.other_qty);
  if ((r.other_requests ?? 0) > 0 && r.qty >= 1)
    return {
      key: 'transfer',
      label: `حوّلي ${f(Math.max(tq, 1))} ${toOther(r.branch)}`,
      qty: Math.max(tq, 1),
      why: `${other(r.branch)} عليه طلب عميل للصنف ده`,
      urgency: 1,
    };
  if (tq > 0)
    return {
      key: 'transfer',
      label: `حوّلي ${f(tq)} ${toOther(r.branch)}`,
      qty: tq,
      why: `بيبيع ${f(r.other_rate30, 1)} في الشهر هناك ورصيده ${f(r.other_qty, 1)}، وهنا ${sold}`,
      urgency: value >= 500 ? 1 : 2,
    };
  if (exp != null && exp <= 180 && value >= 100)
    return {
      key: 'return',
      label: `مرتجع لـ${supplierOf(r.supplier)}`,
      qty: r.qty,
      why: `صلاحيته ${dm(r.nearest_expiry)} (باقي ${f(exp)} يوم) و${sold}`,
      urgency: exp <= 120 ? 1 : 2,
    };
  if (!r.last_sale && value >= 300)
    return {
      key: 'return',
      label: `كلّمي ${supplierOf(r.supplier)}: مرتجع أو تبديل`,
      qty: r.qty,
      why: `${sold}، آخر شرا ${dm(r.last_buy)}، واقف فيه ${money(value)}`,
      urgency: value >= 1000 ? 1 : 2,
    };
  if (value >= 300)
    return {
      key: 'push',
      label: 'أولوية صرف: رشّحيه أو اعمليه عرض',
      why: `${sold}، واقف فيه ${money(value)}`,
      urgency: value >= 1000 ? 2 : 3,
    };
  return {
    key: 'hold',
    label: 'سيبيه على الرف وماتطلبيهوش',
    why: `قيمته ${money(value)} بس، ${sold}`,
    urgency: 3,
  };
}

export function decideOver(r: InvOver): Decision {
  const excessValue = Number(r.excess_value) || 0;
  const risk = Number(r.risk_qty) || 0;
  const tq = transferQty(Math.max(r.excess_qty, 0), r.other_rate30, r.other_qty, 1.5);
  const otherCover =
    r.other_cover_days ?? (r.other_rate30 > 0 ? (r.other_qty / r.other_rate30) * 30 : null);

  if (risk >= 1 && r.expiry_days != null) {
    if (tq > 0)
      return {
        key: 'transfer',
        label: `حوّلي ${f(Math.min(tq, Math.ceil(risk)))} ${toOther(r.branch)}`,
        qty: Math.min(tq, Math.ceil(risk)),
        why:
          `${f(risk, 1)} مش هيخلصوا قبل الصلاحية ${dm(r.nearest_expiry)}، و${other(r.branch)} بيبيع ${f(r.other_rate30, 1)} في الشهر` +
          (risk - tq >= 1
            ? `؛ الباقي (${f(Math.ceil(risk - tq))}) مرتجع لـ${supplierOf(r.supplier)}`
            : ''),
        urgency: 1,
      };
    return {
      key: 'return',
      label: `مرتجع ${f(Math.ceil(risk))} لـ${supplierOf(r.supplier)}`,
      qty: Math.ceil(risk),
      why: `على معدل ${f(r.rate30, 1)} في الشهر، ${f(risk, 1)} مش هيخلصوا قبل الصلاحية ${dm(r.nearest_expiry)} (${money(r.risk_value)})`,
      urgency: (r.expiry_days ?? 999) <= 240 ? 1 : 2,
    };
  }
  if (tq > 0 && otherCover != null && otherCover < 30)
    return {
      key: 'transfer',
      label: `حوّلي ${f(tq)} ${toOther(r.branch)}`,
      qty: tq,
      why:
        otherCover < 1
          ? `${other(r.branch)} مفيهوش رصيد وبيبيع ${f(r.other_rate30, 1)} في الشهر`
          : `${other(r.branch)} رصيده يكفي ${f(otherCover)} يوم بس وبيبيع ${f(r.other_rate30, 1)} في الشهر`,
      urgency: 2,
    };
  const bought = daysSince(r.last_buy);
  if (bought != null && bought <= 30 && excessValue >= 500)
    return {
      key: 'review',
      label: 'راجعي الطلبية دي مع المشتريات',
      why: `اتشرى ${dm(r.last_buy)} والرصيد يكفي ${f(r.cover_days)} يوم (الزيادة ${money(excessValue)})`,
      urgency: 2,
    };
  const cover = Number(r.cover_days);
  // فوق سنتين مفيش معنى لتاريخ، والأرقام الكبيرة أوي كانت بتطلع تاريخ مش صالح.
  const until =
    Number.isFinite(cover) && cover - 60 <= 730
      ? addDays(Math.max(0, Math.round(cover - 60)))
      : null;
  return {
    key: 'stop',
    label: until ? `وقفي طلبه لحد ${dm(until)}` : 'وقفي طلبه خالص (يكفي أكتر من سنتين)',
    why: `الرصيد يكفي ${f(r.cover_days)} يوم على بيع ${f(r.rate30, 1)} في الشهر`,
    urgency: excessValue >= 2000 ? 2 : 3,
  };
}

export function decideNearExpiry(r: InvNearExpiry): Decision {
  const risk = Number(r.risk_qty) || 0;
  if (r.days < 0)
    return {
      key: 'pull',
      label: 'اسحبيها لمخزن الإكسبير',
      why: `خلصت ${dm(r.expiry)}`,
      urgency: 1,
    };
  if (risk <= 0)
    return {
      key: 'ok',
      label: 'اصرفي التشغيلة دي الأول',
      why: `بيتباع ${f(r.rate30, 1)} في الشهر: هتخلص قبل الصلاحية`,
      urgency: 3,
    };
  const monthsLeft = Math.max(r.days - 30, 0) / 30;
  const otherCanSell = (r.other_rate30 || 0) * monthsLeft;
  if (otherCanSell >= Math.min(risk, 1) && r.other_rate30 > 0)
    return {
      key: 'transfer',
      label: `حوّلي ${f(Math.ceil(Math.min(risk, otherCanSell)))} ${toOther(r.branch)}`,
      qty: Math.ceil(Math.min(risk, otherCanSell)),
      why: `${other(r.branch)} بيبيع ${f(r.other_rate30, 1)} في الشهر، وهنا ${f(risk, 1)} مش هيتباعوا`,
      urgency: r.days < 90 ? 1 : 2,
    };
  if (r.days >= 60)
    return {
      key: 'return',
      label: `مرتجع ${f(Math.ceil(risk))} لـ${supplierOf(r.supplier)}`,
      qty: Math.ceil(risk),
      why: `باقي ${f(r.days)} يوم وعلى البيع ده ${f(risk, 1)} مش هيتباعوا (${money(r.risk_value)})`,
      urgency: r.days <= 120 ? 1 : 2,
    };
  return {
    key: 'push_now',
    label: 'صرف فوري: عرض أو خصم',
    why: `باقي ${f(r.days)} يوم بس و${f(risk, 1)} مش هيتباعوا`,
    urgency: 1,
  };
}

export function decideExpiryStore(r: InvExpiryStore): Decision {
  const value = Number(r.value) || 0;
  if (r.max_days != null && r.max_days > 90)
    return {
      key: 'check',
      label: 'اتأكدي: ممكن يرجع للبيع',
      why: `فيه تشغيلة صلاحيتها ${dm(r.max_expiry)} (باقي ${f(r.max_days)} يوم)`,
      urgency: value >= 300 ? 1 : 2,
    };
  if (realSupplier(r.supplier))
    return {
      key: 'return',
      label: `مرتجع لـ${realSupplier(r.supplier)}`,
      qty: r.qty,
      why: `${f(r.qty, 1)} بـ ${money(value)}، صلاحيتها ${dm(r.expiry)}`,
      urgency: value >= 500 ? 1 : 2,
    };
  return {
    key: 'destroy',
    label: 'كلّمي الشركة أو اعدميه بمحضر',
    why: `مفيش مورد مسجل، ${money(value)}`,
    urgency: value >= 500 ? 2 : 3,
  };
}
