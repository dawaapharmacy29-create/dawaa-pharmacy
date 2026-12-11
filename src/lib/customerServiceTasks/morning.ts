import { supabase } from '@/supabaseClient';
import { compareTransferLines } from '@/lib/purchaseReview/invoiceLines';

// مراجعة الصبح لفريق خدمة العملاء (migration 20261125090000): فواتير مشتريات امبارح من ٩ لـ ٩، التحويلات بين الفرعين،
// وتقرير أخطاء التسجيل للمدير العام بس. الربط التلقائي بين الشراء والبيع في التحويلات هنا (pairTransfers) عشان يتختبر.

export const PURCHASE_PROBLEMS = {
  qty: 'الكمية (فرق، أو الفاتورة متدخلة على مرتين)',
  sale_price: 'سعر البيع مش متراجع (الفاتورة فيها سعر جديد)',
  price: 'سعر الشراء',
  wrong_supplier: 'مورد غلط',
  serial: 'رقم الفاتورة أو المسلسل غلط/ناقص',
  wrong_store: 'مخزن أو فرع غلط',
  value: 'إجمالي الفاتورة مختلف',
  other: 'حاجة تانية',
} as const;
export type PurchaseProblem = keyof typeof PURCHASE_PROBLEMS;

export const TRANSFER_PROBLEMS = {
  no_sale: 'مش متسجلة بيع في الفرع التاني',
  no_purchase: 'مش متسجلة شراء عندنا',
  qty: 'صنف أو كمية مختلفة',
  split_entry: 'الفاتورة اتدخلت شراء على مرتين أو أكتر',
  value: 'القيمة مختلفة',
  returned: 'اتعمل مرتجع',
  from_store: 'تحويل من المخزن مش من الفرع',
  other_invoice: 'اتسجل في فاتورة تانية (اكتبي رقمها في الملاحظة)',
  other: 'حاجة تانية',
} as const;
export type TransferProblem = keyof typeof TRANSFER_PROBLEMS;

// الخصم على الدكتور بيبقى على الكمية وسعر البيع بس، ومبلغه ثابت (قرار صاحب الصيدلية ١٠/١٢). باقي المشاكل بتتسجل
// للمتابعة ومالهاش خصم.
export const DEDUCTIBLE_PROBLEMS = ['qty', 'sale_price', 'split_entry'] as const;
export const DEDUCTION_AMOUNT = 50;
export function isDeductible(problems: readonly string[]): boolean {
  return problems.some((key) => (DEDUCTIBLE_PROBLEMS as readonly string[]).includes(key));
}

export function problemLabel(key: string): string {
  return (
    (PURCHASE_PROBLEMS as Record<string, string>)[key] ??
    (TRANSFER_PROBLEMS as Record<string, string>)[key] ??
    key
  );
}

/** What she corrected on the invoice; only the fields she changed are kept. */
export type PurchaseFix = {
  quantity_items?: string[];
  sale_price_items?: string[];
  supplier_code?: string;
  supplier_name?: string;
  serial?: string;
  supplier_invoice_no?: string;
  store?: string;
  net?: number;
};

export type CheckStatus = 'ok' | 'fixed' | 'problem';

export type PurchaseCheck = {
  status: CheckStatus;
  problems: string[];
  fix: PurchaseFix;
  note: string | null;
  by: string | null;
  at: string;
};

export type PurchaseInvoice = {
  store: string;
  serial: string;
  invoice_at: string;
  supplier_code: string;
  supplier_name: string;
  supplier_invoice_no: string | null;
  items: number;
  net: number;
  payment: string | null;
  entered_by: string | null;
  note: string | null;
  check: PurchaseCheck | null;
  invoice_day?: string;
  branch?: string;
  /** Did whoever entered it write the BeeConnect serial by hand on the paper invoice? null = not answered yet. */
  paper_serial?: PaperSerial | null;
  returns_note?: string | null;
};

export type PaperSerial = 'yes' | 'no';

export type PurchaseDay = {
  day: string;
  branch: string;
  can_pick: boolean;
  from: string;
  to: string;
  uploads: Array<{ store: string; uploaded_at: string; last_invoice_at: string | null }>;
  invoices: PurchaseInvoice[];
  suppliers: Array<{ code: string; name: string }>;
};

export type TransferCheck = {
  status: 'ok' | 'problem';
  problems: string[];
  note: string | null;
  by: string | null;
  at: string;
  sale_invoice?: string | null;
  /** The other sales this purchase was saved against (one purchase on several sales). */
  extra_sales?: string[];
  purchase_serial?: string | null;
};

export type TransferPurchase = {
  store: string;
  serial: string;
  invoice_at: string;
  supplier_name: string;
  supplier_invoice_no: string | null;
  items: number;
  net: number;
  entered_by: string | null;
  note: string | null;
  /** The invoice's items, when its purchases report was uploaded with them, after what was returned on them. */
  lines: TransferLine[];
  check: TransferCheck | null;
  /** Entered a day before or after the day's period: only a candidate, to link a purchase entered late or early with one of the day's sales. */
  outside?: boolean;
  /** Lines with a return on them, as they were before the return. */
  returned?: TransferLine[];
  /** Every line was returned: the transfer was undone, nothing to pair. */
  fullyReturned?: boolean;
};

export type TransferLine = {
  code: string;
  name: string;
  qty: number;
  price: number;
  total: number;
  /** On a purchase line: the selling price of one box. The other branch often sells the transfer at it. */
  sell_price?: number;
  /** How much of the line was returned (sale return on the transfer sale, or purchase return on the purchase). */
  returned?: number;
};

/**
 * A transfer line as one side of the item-by-item compare. Sale lines of فرع شكري carry the whole line
 * value in the price and no total, so a missing total is the price, not price × qty.
 */
export const saleSide = (l: TransferLine) => ({
  code: l.code, name: l.name, qty: l.qty, price: l.price, total: l.total || l.price,
});
export const purchaseSide = (l: TransferLine) => ({
  code: l.code, name: l.name, qty: l.qty, price: l.price, total: l.total, sellPrice: l.sell_price,
});

export type TransferSale = {
  invoice: string;
  at: string;
  net: number;
  seller: string | null;
  lines: number;
  note: string | null;
  items: TransferLine[];
  check: TransferCheck | null;
  /** When the other branch sold the transfer as several invoices: each of them (this one is their sum). */
  parts?: TransferSale[];
  /** Lines with a return on them, as they were before the return. */
  returned?: TransferLine[];
  /** Every line was returned: the transfer was undone, nothing to pair. */
  fullyReturned?: boolean;
  /** Every purchase serial saved against this sale, from any day. */
  linked?: string[];
};

export type TransferDay = {
  day: string;
  branch: string;
  sale_branch: string;
  can_pick: boolean;
  from: string;
  to: string;
  purchases: TransferPurchase[];
  sales: TransferSale[];
};

const ERRORS: Record<string, string> = {
  not_your_branch: 'الفاتورة دي مش في فرعك الشهر ده',
  unknown_invoice: 'الفاتورة مش موجودة',
  unknown_sale: 'رقم فاتورة البيع ده مش موجود في الفرع التاني',
  not_transfer_sale: 'الرقم ده مش فاتورة تحويل للفرعين قريبة من تاريخ الشراء. راجعي رقم الفاتورة',
  already_deducted_event: 'اتخصم قبل كده على نفس الغلطة',
  deduction_not_proven: 'الأرقام مش مثبتة الغلطة (أو في تحويل تاني لنفس الصنف لسه مش مربوط). راجعوا الربط الأول',
  payroll_closed: 'مرتب الموظف ده للدورة دي اتقفل، فالخصم مش هينزل فيه',
  deduction_no_items: 'مفيش أصناف مكتوبة للغلطة. اكتبوا الصنف في المراجعة الأول',
  empty_fix: 'اكتبي التعديل الأول',
  quantity_deduction_only: 'الخصم متاح لأخطاء الكمية وسعر البيع بس',
  quantity_or_sale_price_only: 'الخصم متاح لأخطاء الكمية وسعر البيع بس',
  invalid_amount: 'الخصم ٥٠ جنيه ثابتة',
  no_problem: 'اختاري نوع المشكلة',
  pair_required: 'عشان تقولي «مطابق» لازم يكون فيه شراء وبيع مربوطين',
  sale_already_paired: 'فاتورة البيع دي مربوطة بفاتورة شراء خلاص',
  not_authorized: 'الصفحة دي للمدير العام بس',
  already_decided: 'اتاخد فيها قرار قبل كده',
  invalid_outcome: 'اختار نوع الخصم',
  unknown_staff: 'اختار الموظف اللي سجّل الفاتورة',
  invalid_paper_serial: 'اختاري «مكتوب» أو «مش مكتوب»',
};

/** Why a recorded mistake can't be deducted, in words; empty when it can. */
export const deductionBlockLabel = (key: string | null | undefined) => (key ? (ERRORS[key] ?? key) : '');

function fail(error: { message?: string } | null, fallback: string): never {
  const message = String(error?.message || '');
  const known = Object.keys(ERRORS).find((key) => message.includes(key));
  if (/function .* does not exist|Could not find the function/i.test(message))
    throw new Error('الصفحة لسه مستنية تحديث قاعدة البيانات');
  throw new Error(known ? ERRORS[known] : message || fallback);
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const cleanInvoice = (i: PurchaseInvoice): PurchaseInvoice => ({
  ...i,
  net: num(i.net),
  items: num(i.items),
});

/** The purchase invoices of the 9am-to-9am window that ends on `day` (today when omitted). */
export async function loadPurchaseDay(
  branch: string | null,
  day: string | null = null
): Promise<PurchaseDay> {
  const { data, error } = await supabase.rpc('dawaa_cs_purchase_day_v1', {
    p_day: day,
    p_branch: branch,
  });
  if (error) fail(error, 'تعذّر تحميل فواتير امبارح');
  const d = data as PurchaseDay;
  return {
    ...d,
    invoices: (d.invoices ?? []).map(cleanInvoice),
    uploads: d.uploads ?? [],
    suppliers: d.suppliers ?? [],
  };
}

export type InvoiceAlert = { store: string; serial: string; kind: 'duplicate' | 'sale_price'; text: string };

/** What looks wrong on the day's invoices, by «store|serial». A hint only: it never stops the page. */
export async function loadInvoiceAlerts(
  branch: string | null,
  day: string | null = null
): Promise<Record<string, InvoiceAlert[]>> {
  const { data, error } = await supabase.rpc('dawaa_cs_invoice_alerts_v1', {
    p_day: day,
    p_branch: branch,
  });
  if (error) return {};
  const out: Record<string, InvoiceAlert[]> = {};
  for (const a of (data ?? []) as InvoiceAlert[]) (out[`${a.store}|${a.serial}`] ??= []).push(a);
  return out;
}

/** Serial, supplier invoice number, whoever entered it, or supplier, in her branch over the last 90 days. */
export async function searchPurchases(
  q: string,
  branch: string | null
): Promise<PurchaseInvoice[]> {
  const { data, error } = await supabase.rpc('dawaa_cs_purchase_search_v1', {
    p_q: q,
    p_branch: branch,
  });
  if (error) fail(error, 'تعذّر البحث');
  return ((data ?? []) as PurchaseInvoice[]).map(cleanInvoice);
}

export type PurchaseMark = {
  store: string;
  serial: string;
  paper_serial?: PaperSerial | null;
  returns_note?: string | null;
};

export async function savePurchaseMarks(rows: PurchaseMark[]): Promise<number> {
  const { data, error } = await supabase.rpc('dawaa_cs_purchase_marks_save_v1', { p_rows: rows });
  if (error) fail(error, 'تعذّر الحفظ');
  return num((data as { saved?: number } | null)?.saved);
}

export type BulkApproveResult = {
  approved: number;
  kept: number;
  skipped: Array<{ serial: string; why: string }>;
};

/** Approves the picked invoices that were not reviewed yet (corrected or flagged ones are kept as they are). */
export async function bulkApprovePurchases(
  rows: Array<{ store: string; serial: string }>,
  paperSerial: PaperSerial | null
): Promise<BulkApproveResult> {
  const { data, error } = await supabase.rpc('dawaa_cs_purchase_bulk_approve_v1', {
    p_rows: rows.map((r) => ({ store: r.store, serial: r.serial })),
    p_paper_serial: paperSerial,
  });
  if (error) fail(error, 'تعذّر الاعتماد');
  const d = (data ?? {}) as Partial<BulkApproveResult>;
  return { approved: num(d.approved), kept: num(d.kept), skipped: d.skipped ?? [] };
}

const arabicDigits = (v: string) => v.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/** Filters the loaded invoices by a number (serial or supplier invoice) or a name (who entered it, or supplier). */
export function matchesPurchase(i: PurchaseInvoice, q: string): boolean {
  const query = arabicDigits(q.trim());
  if (!query) return true;
  if (/^\d+(\.\d+)?$/.test(query))
    return (
      // القيمة كمان: «٤٥٠» بتلاقي فاتورة بـ ٤٥٠ أو ٤٥٠.٧٥.
      String(Math.trunc(i.net)) === query.split('.')[0] ||
      i.serial.includes(query) ||
      (i.supplier_invoice_no ?? '').includes(query) ||
      (i.check?.fix?.serial ?? '').includes(query) ||
      (i.check?.fix?.supplier_invoice_no ?? '').includes(query)
    );
  const norm = (s: string | null | undefined) =>
    (s ?? '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ');
  const n = norm(query);
  return norm(i.entered_by).includes(n) || norm(i.supplier_name).includes(n);
}

export type PaperSerialPerson = {
  name: string;
  branches: string;
  invoices: number;
  checked: number;
  wrote: number;
  forgot: number;
};

export type PaperSerialReport = {
  from: string;
  to: string;
  people: PaperSerialPerson[];
  forgotten: Array<{
    store: string;
    serial: string;
    branch: string;
    day: string;
    supplier: string;
    net: number;
    who: string;
    by: string | null;
  }>;
  returns: Array<{
    store: string;
    serial: string;
    branch: string;
    day: string;
    supplier: string;
    net: number;
    who: string;
    note: string;
    by: string | null;
  }>;
};

/** For the general manager: per person who entered purchase invoices, how many had the serial written by hand. */
export async function loadPaperSerialReport(from: string, to: string): Promise<PaperSerialReport> {
  const { data, error } = await supabase.rpc('dawaa_cs_paper_serial_report_v1', {
    p_from: from,
    p_to: to,
  });
  if (error) fail(error, 'تعذّر تحميل تقرير المسلسل');
  const d = data as PaperSerialReport;
  return {
    ...d,
    people: (d.people ?? []).map((p) => ({
      ...p,
      invoices: num(p.invoices),
      checked: num(p.checked),
      wrote: num(p.wrote),
      forgot: num(p.forgot),
    })),
    forgotten: (d.forgotten ?? []).map((f) => ({ ...f, net: num(f.net) })),
    returns: (d.returns ?? []).map((f) => ({ ...f, net: num(f.net) })),
  };
}

/** Share of the answered invoices where the serial was written, as a whole percent; null before any answer. */
export function paperSerialRate(p: { checked: number; wrote: number }): number | null {
  return p.checked ? Math.round((p.wrote / p.checked) * 100) : null;
}

export async function savePurchaseCheck(input: {
  store: string;
  serial: string;
  status: CheckStatus;
  problems: string[];
  fix: PurchaseFix;
  note: string;
}) {
  const { error } = await supabase.rpc('dawaa_cs_purchase_check_save_v1', {
    p_store: input.store,
    p_serial: input.serial,
    p_status: input.status,
    p_problems: input.problems,
    p_fix: input.fix,
    p_note: input.note || null,
    p_day: null,
  });
  if (error) fail(error, 'تعذّر الحفظ');
}

export async function loadTransferDay(
  branch: string | null,
  day: string | null = null
): Promise<TransferDay> {
  const { data, error } = await supabase.rpc('dawaa_cs_transfer_day_v1', {
    p_day: day,
    p_branch: branch,
  });
  if (error) fail(error, 'تعذّر تحميل التحويلات');
  return transferData(data as TransferDay);
}

const transferLine = (l: Partial<TransferLine>): TransferLine => ({
  code: String(l.code ?? ''),
  name: String(l.name ?? ''),
  qty: num(l.qty),
  price: num(l.price),
  total: num(l.total),
  sell_price: num(l.sell_price),
  returned: num(l.returned),
});

/**
 * The lines after their returns («اتعمل مرتجع»): a returned line is taken off by its returned share, so a sale returned and
 * sold again, or a purchase returned on the same invoice, is not read as a quantity gap or a missing item.
 */
function afterReturns(raw: Array<Partial<TransferLine>> | null | undefined) {
  const all = (raw ?? []).map(transferLine);
  const returned = all.filter((l) => (l.returned ?? 0) > 0);
  const lines: TransferLine[] = [];
  for (const l of all) {
    const back = Math.min(l.returned ?? 0, l.qty);
    if (!back) {
      lines.push(l);
      continue;
    }
    const left = l.qty - back;
    if (left <= 0.0001) continue;
    const share = left / l.qty;
    lines.push({ ...l, qty: left, price: l.price * share, total: l.total * share });
  }
  return { lines, returned, fullyReturned: returned.length > 0 && lines.length === 0 };
}

/** Exported for the audit over real days. */
export function transferData(d: TransferDay): TransferDay {
  return {
    ...d,
    purchases: (d.purchases ?? []).map((p) => {
      const r = afterReturns(p.lines);
      return {
        ...p,
        net: num(p.net),
        items: num(p.items),
        lines: r.lines,
        returned: r.returned,
        fullyReturned: r.fullyReturned,
      };
    }),
    sales: (d.sales ?? []).map((s) => {
      const r = afterReturns(s.items);
      return {
        ...s,
        net: num(s.net),
        lines: num(s.lines),
        items: r.lines,
        returned: r.returned,
        fullyReturned: r.fullyReturned,
      };
    }),
  };
}

/** The transfers into a branch over a period (at most two months), for the accuracy report. */
export async function loadTransferPeriod(
  from: string,
  to: string,
  branch: string | null
): Promise<TransferDay> {
  const { data, error } = await supabase.rpc('dawaa_cs_transfer_period_v1', {
    p_from: from,
    p_to: to,
    p_branch: branch,
  });
  if (error) fail(error, 'تعذّر تحميل التحويلات');
  return transferData(data as TransferDay);
}

export async function saveTransferCheck(input: {
  purchaseStore: string | null;
  purchaseSerial: string | null;
  saleInvoice: string | null;
  status: 'ok' | 'problem';
  problems: string[];
  note: string;
  branch: string;
  day?: string;
}) {
  const { error } = await supabase.rpc('dawaa_cs_transfer_check_save_v1', {
    p_purchase_store: input.purchaseStore,
    p_purchase_serial: input.purchaseSerial,
    p_sale_invoice: input.saleInvoice,
    p_status: input.status,
    p_problems: input.problems,
    p_note: input.note || null,
    p_branch: input.branch,
    p_day: input.day ?? null,
  });
  if (error) fail(error, 'تعذّر الحفظ');
}

/** One purchase received for several sales: saved against the first sale, the others kept with it. */
export async function saveTransferMultiSale(input: {
  purchase: { store: string; serial: string };
  sales: string[];
  status?: 'ok' | 'problem';
  problems?: string[];
  note?: string;
}) {
  const { error } = await supabase.rpc('dawaa_cs_transfer_multi_sale_save_v1', {
    p_purchase_store: input.purchase.store,
    p_purchase_serial: input.purchase.serial,
    p_sales: input.sales,
    p_status: input.status ?? 'ok',
    p_problems: input.problems ?? [],
    p_note: input.note || null,
  });
  if (error) fail(error, 'تعذّر الحفظ');
}

/** One sale received as several purchases: each purchase is saved against the same sale, as a match or as one problem. */
export async function saveTransferSplit(input: {
  purchases: Array<{ store: string; serial: string }>;
  saleInvoice: string;
  note?: string;
  status?: 'ok' | 'problem';
  problems?: string[];
}) {
  const { error } = await supabase.rpc('dawaa_cs_transfer_split_save_v2', {
    p_purchases: input.purchases.map((p) => ({ store: p.store, serial: p.serial })),
    p_sale_invoice: input.saleInvoice,
    p_note: input.note || null,
    p_status: input.status ?? 'ok',
    p_problems: input.problems ?? [],
  });
  if (error) fail(error, 'تعذّر الحفظ');
}

export type UncodedBuild = { added: number; carried: number; dropped: number };

/** Adds the uncoded customers from yesterday's notes, carries unfinished new customers over, drops ones already welcomed. */
export async function buildUncodedNoteTasks(): Promise<UncodedBuild> {
  const { data, error } = await supabase.rpc('dawaa_cs_uncoded_note_tasks_build_v1');
  if (error) fail(error, 'تعذّر تجهيز العملاء اللي مش متكودين');
  const d = (data ?? {}) as Partial<UncodedBuild>;
  return { added: num(d.added), carried: num(d.carried), dropped: num(d.dropped) };
}

// ---- الربط التلقائي ----

export type PairHow =
  | 'saved'
  | 'number'
  | 'codes'
  | 'value_items'
  | 'split'
  | 'split_codes'
  | 'multi_sale'
  | 'value'
  | 'late';
/** One sale against one purchase, or (`rest`) against several purchases that add up to it. */
export type TransferPair = {
  purchase: TransferPurchase;
  rest: TransferPurchase[];
  sale: TransferSale;
  how: PairHow;
};
/** Every purchase of a pair: the first, then the others when the sale was received as several purchases. */
export const pairPurchases = (p: TransferPair) => [p.purchase, ...p.rest];
export type TransferPairing = {
  pairs: TransferPair[];
  purchasesOnly: TransferPurchase[];
  salesOnly: TransferSale[];
  /** Transfers returned in full on one side: nothing to review here, they are followed on the returns page. */
  returned: { purchases: TransferPurchase[]; sales: TransferSale[] };
  /** Everything left unpaired, also outside the day's period: what can explain a quantity gap on a pair. */
  loose: { purchases: TransferPurchase[]; sales: TransferSale[] };
};

/** The day's period, «من ٩ ص لـ ٩ ص». Sales a day around it and purchases a day after it only help the pairing. */
export type TransferWindow = { from: string; to: string };

const same = (a: number, b: number) => Math.abs(a - b) <= 0.5;
/** Share of the item codes the purchase and the sale have in common (0 when the purchase has no items). */
export function sharedCodes(p: TransferPurchase, s: TransferSale): number {
  if (!p.lines.length || !s.items.length) return 0;
  const a = new Set(p.lines.map((l) => l.code));
  const b = new Set(s.items.map((l) => l.code));
  const both = [...a].filter((c) => b.has(c)).length;
  return both / Math.max(a.size, b.size);
}
const minutes = (a: string, b: string) =>
  Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 60000;

const SPLIT_MINUTES = 180;
/** A purchase entered the next day for yesterday's sale («بيع ٣ العصر، والشراء اتسجل تاني يوم الضهر»): same items, up to a day and a half. */
const LATE_MINUTES = 36 * 60;
/** Problems that mean the purchase has no sale to link: kept out of the automatic pairing. */
const ASIDE_PROBLEMS = ['no_sale', 'from_store', 'returned'];
/** Invoice numbers she wrote in a note («فاتورة بيع 47644»), or the doctor in the purchase's own note. */
const noteNumbers = (p: TransferPurchase) =>
  `${p.check?.note ?? ''} ${p.note ?? ''}`.match(/\d{4,}/g) ?? ([] as string[]);
/** Sales of the same transfer can be hours apart («بيع 5:26 م و10 م، شراء 10:06 م»), matched by their items. */
const MULTI_SALE_MINUTES = 12 * 60;

/** Quantity per item code. */
function qtyByCode(lines: Array<{ code: string; qty: number }>) {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.code, (m.get(l.code) ?? 0) + (Number(l.qty) || 0));
  return m;
}
const sameQtys = (a: Map<string, number>, b: Map<string, number>) =>
  a.size === b.size && [...a].every(([k, v]) => b.has(k) && Math.abs(b.get(k)! - v) < 0.01);

/**
 * The fewest invoices (up to three of the eight nearest) whose items add up exactly to `want`, item by item:
 * «شكري طلب علبتين كتافلام، الشامي باع علبة وبعد ساعة علبة، وشكري اشترى الاتنين مرة واحدة».
 */
export function exactSet<T>(
  want: Map<string, number>,
  near: T[],
  linesOf: (x: T) => TransferLine[],
  minSize = 1
): T[] | null {
  if (!want.size) return null;
  const pool = near
    .filter((x) => linesOf(x).length && linesOf(x).every((l) => want.has(l.code)))
    .slice(0, 8);
  const fits = (set: T[]) => sameQtys(qtyByCode(set.flatMap(linesOf)), want);
  if (minSize <= 1) for (const a of pool) if (fits([a])) return [a];
  for (let i = 0; i < pool.length; i++)
    for (let j = i + 1; j < pool.length; j++)
      if (fits([pool[i], pool[j]])) return [pool[i], pool[j]];
  for (let i = 0; i < pool.length; i++)
    for (let j = i + 1; j < pool.length; j++)
      for (let k = j + 1; k < pool.length; k++)
        if (fits([pool[i], pool[j], pool[k]])) return [pool[i], pool[j], pool[k]];
  return null;
}

/** The sale invoices of a pair: one, or the several invoices one purchase was received for. */
export const pairSales = (s: TransferSale) => s.parts ?? [s];

/** Several sales as one: the sum, all the items, the earliest time. */
export function combineSales(list: TransferSale[]): TransferSale {
  const sorted = [...list].sort((a, b) => a.at.localeCompare(b.at));
  return {
    invoice: sorted.map((s) => s.invoice).join(' + '),
    at: sorted[0].at,
    net: sorted.reduce((t, s) => t + s.net, 0),
    seller: [...new Set(sorted.map((s) => s.seller).filter(Boolean))].join('، ') || null,
    lines: sorted.reduce((t, s) => t + s.lines, 0),
    note:
      sorted
        .map((s) => s.note)
        .filter(Boolean)
        .join(' · ') || null,
    items: sorted.flatMap((s) => s.items),
    check: sorted[0].check,
    parts: sorted,
  };
}

/** The two or three sales (of up to eight nearby ones) one purchase was received for: the same items, or the same total. */
function multiSaleFor(p: TransferPurchase, near: TransferSale[]): TransferSale[] | null {
  const list = near.slice(0, 8);
  const want = new Set(p.lines.map((l) => l.code));
  let best: TransferSale[] | null = null;
  let bestFar = Infinity;
  const consider = (set: TransferSale[]) => {
    const far = Math.max(...set.map((s) => minutes(s.at, p.invoice_at)));
    let fits = false;
    if (want.size && set.every((s) => s.items.length)) {
      const got = new Set(set.flatMap((s) => s.items.map((i) => i.code)));
      // كل فاتورة بيع ليها صنف على الأقل من الشراء، ومجموع أصنافهم هو أصناف الشراء.
      fits =
        got.size === want.size &&
        [...got].every((c) => want.has(c)) &&
        set.every((s) => s.items.some((i) => want.has(i.code)));
    }
    if (!fits && far <= SPLIT_MINUTES)
      fits = same(
        set.reduce((t, s) => t + s.net, 0),
        p.net
      );
    if (fits && far < bestFar) {
      best = set;
      bestFar = far;
    }
  };
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      consider([list[i], list[j]]);
      for (let k = j + 1; k < list.length; k++) consider([list[i], list[j], list[k]]);
    }
  return best;
}

/**
 * The two or three purchases (of up to eight nearby ones) whose items together are exactly the sale's items, whatever the
 * quantities: «بيع ٣ أصناف، والشراء اتدخل على مسلسلين بينهم ربع ساعة». The quantities are compared on the card after.
 */
function splitByCodes(s: TransferSale, near: TransferPurchase[]): TransferPurchase[] | null {
  const want = new Set(s.items.map((i) => i.code));
  if (want.size < 2) return null;
  const list = near
    .filter((p) => p.lines.length && p.lines.every((l) => want.has(l.code)))
    .slice(0, 8);
  let best: TransferPurchase[] | null = null;
  let bestFar = Infinity;
  const consider = (set: TransferPurchase[]) => {
    const got = new Set(set.flatMap((p) => p.lines.map((l) => l.code)));
    if (got.size !== want.size) return;
    // كل مسلسل لازم يزوّد صنف مش في الباقيين، عشان شراء كامل لوحده مايتلزقش فيه شراء تاني.
    const needed = set.every((p, n) => {
      const others = new Set(set.filter((_, m) => m !== n).flatMap((x) => x.lines.map((l) => l.code)));
      return p.lines.some((l) => !others.has(l.code));
    });
    if (!needed) return;
    const far = Math.max(...set.map((p) => minutes(s.at, p.invoice_at)));
    if (far < bestFar) {
      best = [...set].sort((a, b) => a.invoice_at.localeCompare(b.invoice_at));
      bestFar = far;
    }
  };
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      consider([list[i], list[j]]);
      for (let k = j + 1; k < list.length; k++) consider([list[i], list[j], list[k]]);
    }
  return best;
}

/** The two or three purchases (of up to eight nearby ones) that add up to the sale, closest in time first. */
function splitFor(s: TransferSale, near: TransferPurchase[]): TransferPurchase[] | null {
  const list = near.slice(0, 8);
  let best: TransferPurchase[] | null = null;
  let bestFar = Infinity;
  const consider = (set: TransferPurchase[]) => {
    if (
      !same(
        set.reduce((t, p) => t + p.net, 0),
        s.net
      )
    )
      return;
    const far = Math.max(...set.map((p) => minutes(s.at, p.invoice_at)));
    if (far < bestFar) {
      best = [...set].sort((a, b) => a.invoice_at.localeCompare(b.invoice_at));
      bestFar = far;
    }
  };
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      consider([list[i], list[j]]);
      for (let k = j + 1; k < list.length; k++) consider([list[i], list[j], list[k]]);
    }
  return best;
}

/**
 * Pairs each transfer purchase with the other branch's sale: what she saved first, then the sale number written as the
 * supplier invoice number, then the same value with the same number of lines, then a sale that two or three purchases add up to
 * (within three hours), then the same value, nearest in time.
 * Each sale is used once.
 */
export function pairTransfers(
  allPurchases: TransferPurchase[],
  allSales: TransferSale[],
  window?: TransferWindow
): TransferPairing {
  const purchases = allPurchases.filter((p) => !p.fullyReturned);
  const sales = allSales.filter((s) => !s.fullyReturned);
  const pairs: TransferPair[] = [];
  const used = new Set<string>();
  const open: TransferPurchase[] = [];
  const byInvoice = new Map(sales.map((s) => [s.invoice, s]));

  const savedPairs = new Map<string, TransferPair>();
  for (const p of purchases) {
    // شراء متسجل على كذا فاتورة بيع.
    const extra = p.check?.extra_sales ?? [];
    if (p.check?.sale_invoice && extra.length) {
      const list = [p.check.sale_invoice, ...extra].map((i) => byInvoice.get(i));
      if (list.every((s): s is TransferSale => !!s && !used.has(s.invoice))) {
        pairs.push({ purchase: p, rest: [], sale: combineSales(list), how: 'saved' });
        list.forEach((s) => used.add(s.invoice));
        continue;
      }
    }
    const saved = p.check?.sale_invoice ? byInvoice.get(p.check.sale_invoice) : undefined;
    const pair = saved ? savedPairs.get(saved.invoice) : undefined;
    if (pair) pair.rest.push(p);
    else if (saved && !used.has(saved.invoice)) {
      const next: TransferPair = { purchase: p, rest: [], sale: saved, how: 'saved' };
      pairs.push(next);
      savedPairs.set(saved.invoice, next);
      used.add(saved.invoice);
    } else open.push(p);
  }
  // فاتورة شراء متسجل عليها «مش متسجلة بيع» (أو من المخزن، أو اترجعت) مابتتربطش تلقائي. «حاجة تانية» بتتربط عادي:
  // غالبًا البيع ماكانش اترفع وقتها، وكتبت رقمه في الملاحظة.
  const stillOpen = open.filter(
    (p) =>
      !(
        p.check?.status === 'problem' &&
        !p.check.sale_invoice &&
        p.check.problems.some((k) => ASIDE_PROBLEMS.includes(k))
      )
  );
  const keptAside = open.filter((p) => !stillOpen.includes(p));

  const rounds: Array<{
    how: PairHow;
    match: (p: TransferPurchase, s: TransferSale) => boolean;
    exact?: boolean;
  }> = [
    {
      how: 'number',
      match: (p, s) =>
        (!!p.supplier_invoice_no && p.supplier_invoice_no.trim() === s.invoice) ||
        (minutes(p.invoice_at, s.at) <= LATE_MINUTES && noteNumbers(p).includes(s.invoice)),
    },
    // نفس الأصناف بنفس الكميات بالظبط، حتى لو على كذا فاتورة في الناحيتين (في حدود ١٢ ساعة).
    { how: 'codes', match: () => false, exact: true },
    // بيع واحد متدخل شراء على كذا مسلسل بأصنافه، قبل ما مسلسل منهم يتربط لوحده بأغلب الأكواد.
    { how: 'split_codes', match: () => false },
    // أصناف الفاتورتين (لما تقرير المشتريات يترفع بالأصناف): أغلب الأكواد واحدة.
    { how: 'codes', match: (p, s) => sharedCodes(p, s) >= 0.6 },
    {
      how: 'value_items',
      match: (p, s) => same(p.net, s.net) && p.items > 0 && p.items === s.lines,
    },
    { how: 'split', match: () => false },
    { how: 'multi_sale', match: () => false },
    { how: 'value', match: (p, s) => same(p.net, s.net) },
    // شراء اتسجل تاني يوم: نفس الأصناف بنفس الكميات، في حدود يوم ونص.
    { how: 'late', match: () => false },
  ];
  let remaining = stillOpen;
  const free = (s: TransferSale) => !used.has(s.invoice) && !s.check?.purchase_serial;
  for (const round of rounds) {
    if (round.exact) {
      const byTime = <T>(list: T[], at: (x: T) => string, from: string) =>
        list
          .filter((x) => minutes(at(x), from) <= MULTI_SALE_MINUTES)
          .sort((a, b) => minutes(at(a), from) - minutes(at(b), from));
      const next: TransferPurchase[] = [];
      for (const p of remaining) {
        const set = p.lines.length
          ? exactSet(
              qtyByCode(p.lines),
              byTime(sales.filter(free), (x) => x.at, p.invoice_at),
              (x) => x.items
            )
          : null;
        if (!set) {
          next.push(p);
          continue;
        }
        pairs.push({
          purchase: p,
          rest: [],
          sale: set.length > 1 ? combineSales(set) : set[0],
          how: set.length > 1 ? 'multi_sale' : 'codes',
        });
        set.forEach((x) => used.add(x.invoice));
      }
      remaining = next;
      // بيع واحد اتسجل شراء على كذا فاتورة بنفس الكميات.
      for (const sale of sales.filter(free)) {
        if (!sale.items.length) continue;
        const set = exactSet(
          qtyByCode(sale.items),
          byTime(remaining, (x) => x.invoice_at, sale.at),
          (x) => x.lines,
          2
        );
        if (!set) continue;
        const ordered = [...set].sort((a, b) => a.invoice_at.localeCompare(b.invoice_at));
        pairs.push({ purchase: ordered[0], rest: ordered.slice(1), sale, how: 'split' });
        used.add(sale.invoice);
        remaining = remaining.filter((x) => !set.includes(x));
      }
      continue;
    }
    if (round.how === 'late') {
      const next: TransferPurchase[] = [];
      for (const p of remaining) {
        const near = sales
          .filter((s) => free(s) && s.items.length && minutes(s.at, p.invoice_at) <= LATE_MINUTES)
          .sort((a, b) => minutes(a.at, p.invoice_at) - minutes(b.at, p.invoice_at));
        const want = qtyByCode(p.lines);
        const s = p.lines.length ? near.find((x) => sameQtys(qtyByCode(x.items), want)) : undefined;
        if (!s) {
          next.push(p);
          continue;
        }
        pairs.push({ purchase: p, rest: [], sale: s, how: 'late' });
        used.add(s.invoice);
      }
      remaining = next;
      continue;
    }
    if (round.how === 'split') {
      // بيع واحد اتسجل شراء على فاتورتين أو تلاتة: مجموعهم قد البيع، وكلهم في حدود ٣ ساعات من البيع.
      for (const s of sales.filter(free)) {
        const near = remaining.filter((p) => minutes(s.at, p.invoice_at) <= SPLIT_MINUTES);
        const best = splitFor(s, near);
        if (!best) continue;
        pairs.push({ purchase: best[0], rest: best.slice(1), sale: s, how: 'split' });
        used.add(s.invoice);
        remaining = remaining.filter((p) => !best.includes(p));
      }
      continue;
    }
    if (round.how === 'split_codes') {
      // بيع واحد اتدخل شراء على مسلسلين أو تلاتة: كل الأصناف موجودة بينهم، حتى لو الكميات مختلفة.
      for (const s of sales.filter(free)) {
        if (!s.items.length) continue;
        const near = remaining
          .filter((p) => minutes(s.at, p.invoice_at) <= MULTI_SALE_MINUTES)
          .sort((a, b) => minutes(s.at, a.invoice_at) - minutes(s.at, b.invoice_at));
        const best = splitByCodes(s, near);
        if (!best) continue;
        pairs.push({ purchase: best[0], rest: best.slice(1), sale: s, how: 'split_codes' });
        used.add(s.invoice);
        remaining = remaining.filter((p) => !best.includes(p));
      }
      continue;
    }
    if (round.how === 'multi_sale') {
      // شراء واحد اتسجل على فاتورتين أو تلاتة بيع: نفس الأصناف (في حدود ١٢ ساعة) أو نفس المجموع (في حدود ٣ ساعات).
      const next: TransferPurchase[] = [];
      for (const p of remaining) {
        const near = sales
          .filter((s) => free(s) && minutes(s.at, p.invoice_at) <= MULTI_SALE_MINUTES)
          .sort((a, b) => minutes(a.at, p.invoice_at) - minutes(b.at, p.invoice_at));
        const best = near.length >= 2 ? multiSaleFor(p, near) : null;
        if (!best) {
          next.push(p);
          continue;
        }
        pairs.push({ purchase: p, rest: [], sale: combineSales(best), how: 'multi_sale' });
        best.forEach((s) => used.add(s.invoice));
      }
      remaining = next;
      continue;
    }
    const next: TransferPurchase[] = [];
    for (const p of remaining) {
      const candidates = sales
        .filter((s) => free(s) && round.match(p, s))
        .sort((a, b) => minutes(a.at, p.invoice_at) - minutes(b.at, p.invoice_at));
      const s = candidates[0];
      if (s) {
        pairs.push({ purchase: p, rest: [], sale: s, how: round.how });
        used.add(s.invoice);
      } else next.push(p);
    }
    remaining = next;
  }
  // بيع اتربط (أو اتحفظ) بمسلسل واحد وفيه أصناف لسه ناقصة أو كميتها أقل، ومسلسل تاني فاضل لوحده أصنافه من الناقص:
  // ده نفس البيع متدخل شراء على مرتين («86589 على 13653 و13652»، «TRITONE ٠٫٤ و٠٫٢ قصاد ٠٫٦»). لو الكمية زادت بعد الضم
  // (نفس الصنف اتدخل مرتين) الكارت بيقول كمية مختلفة. مسلسل اتسجل عليه «مش متسجلة بيع» مابيتلمسش.
  const joinable = [...remaining, ...keptAside.filter((p) => !p.check?.problems.includes('no_sale'))];
  for (const pair of pairs) {
    if (pair.sale.parts || !pair.sale.items.length) continue;
    if (pairPurchases(pair).some((x) => !x.lines.length)) continue;
    const rows = compareTransferLines(
      pair.sale.items.map(saleSide),
      pairPurchases(pair).flatMap((x) => x.lines.map(purchaseSide))
    );
    const missing = new Set(
      rows
        .filter((r) => r.check === 'only_sale' || (r.check === 'qty' && r.sale && r.purchase && boxesShort(r.sale, r.purchase)))
        .map((r) => r.sale!.code)
    );
    if (!missing.size) continue;
    const near = joinable
      .filter((p) => p.lines.length && p.lines.every((l) => missing.has(l.code)) &&
        minutes(p.invoice_at, pair.sale.at) <= MULTI_SALE_MINUTES)
      .sort((a, b) => minutes(a.invoice_at, pair.sale.at) - minutes(b.invoice_at, pair.sale.at));
    for (const p of near) {
      if (!p.lines.some((l) => missing.has(l.code))) continue;
      pair.rest.push(p);
      p.lines.forEach((l) => missing.delete(l.code));
      joinable.splice(joinable.indexOf(p), 1);
      if (!missing.size) break;
    }
    pair.rest.sort((a, b) => a.invoice_at.localeCompare(b.invoice_at));
  }
  const joined = new Set(pairs.flatMap((x) => x.rest));
  remaining = remaining.filter((p) => !joined.has(p));
  const asideLeft = keptAside.filter((p) => !joined.has(p));
  const purchasesLeft = [...remaining, ...asideLeft];
  const salesLeft = sales.filter((s) => !used.has(s.invoice));
  // في الشاشة: شراء الفترة بس، والبيع اللي جوه الفترة بس. اللي براها تبع يوم تاني، وكان هنا عشان الربط بس.
  const inWindow = (at: string) => !window || (at >= window.from && at < window.to);
  return {
    pairs: pairs.filter(
      (x) => pairPurchases(x).some((p) => !p.outside) || pairSales(x.sale).some((s) => inWindow(s.at))
    ),
    purchasesOnly: purchasesLeft.filter((p) => !p.outside),
    salesOnly: salesLeft.filter((s) => inWindow(s.at)),
    returned: {
      purchases: allPurchases.filter((p) => p.fullyReturned && !p.outside),
      sales: allSales.filter((s) => s.fullyReturned && inWindow(s.at)),
    },
    loose: { purchases: purchasesLeft, sales: salesLeft },
  };
}

/** The purchase has less of the item than was sold, counted in boxes (the sale value over the box's selling price). */
function boxesShort(sale: { qty: number; total?: number; price?: number }, purchase: { qty: number; sellPrice?: number }) {
  const box = purchase.sellPrice ?? 0;
  const value = sale.total || sale.price || 0;
  const sold = box > 0 && value > 0 ? value / box : sale.qty;
  return purchase.qty < sold - 0.015;
}

// ---- اللي محتاج مراجعة (صاحب الصيدلية 2026-11-26) ----
// المهم في التحويل: كمية مختلفة، كود مختلف، صنف مش موجود. فرق الفلوس بيظهر بس لو أكتر من ٥٠ ج.

export const TRANSFER_MONEY_TOLERANCE = 50;
/** The name the server saves on a transfer it approved by itself (dawaa_cs_transfer_auto_approve_v1). */
export const TRANSFER_AUTO_APPROVER = 'تلقائي (السيستم)';

export type TransferIssue = {
  kind: 'split' | 'qty' | 'code' | 'missing' | 'money' | 'count';
  label: string;
};

/** Money that matches to the pound: a quantity gap with it is a unit gap (strips against a box), not a wrong entry. */
const UNIT_MONEY_TOLERANCE = 1;

/** What is wrong with a pair; empty when it is a clean match that needs no review. */
export function transferIssues(p: TransferPair): TransferIssue[] {
  return analyzeTransfer(p).issues;
}

/** The quantities differ only in the unit: the items are the same and the money matches (e.g. 20 strips sold, 1 box bought). */
export function transferUnitOnly(p: TransferPair): boolean {
  return analyzeTransfer(p).unitOnly;
}

function analyzeTransfer(p: TransferPair): { issues: TransferIssue[]; unitOnly: boolean } {
  const all = pairPurchases(p);
  const out: TransferIssue[] = [];
  let unitOnly = false;
  // صاحب الصيدلية (١٠/١٢): بيع واحد متدخل شراء على أكتر من مسلسل غلط في التسجيل، حتى لو المجموع مظبوط.
  if (p.rest.length)
    out.push({ kind: 'split', label: `اتدخلت شراء على ${all.length} مسلسلات` });
  const hasLines = all.every((x) => x.lines.length > 0) && p.sale.items.length > 0;
  let qtyRows = 0;
  if (hasLines) {
    const rows = compareTransferLines(
      p.sale.items.map(saleSide),
      all.flatMap((x) => x.lines.map(purchaseSide))
    );
    const qty = rows.filter(
      (r) => r.check === 'qty' || (r.check === 'code' && r.qtyDiffers)
    ).length;
    const code = rows.filter((r) => r.check === 'code').length;
    const missing = rows.filter(
      (r) => r.check === 'only_sale' || r.check === 'only_purchase'
    ).length;
    qtyRows = code || missing ? 0 : qty;
    if (qty && !(code || missing)) {
      // بيتحدد تحت بعد ما الفلوس تتحسب: لو متطابقة يبقى فرق وحدة.
    } else if (qty) out.push({ kind: 'qty', label: `كمية مختلفة في ${qty} صنف` });
    if (code) out.push({ kind: 'code', label: `${code} صنف بكود مختلف` });
    if (missing) out.push({ kind: 'missing', label: `${missing} صنف مش موجود في الناحية التانية` });
  } else {
    const items = all.reduce((t, x) => t + x.items, 0);
    if (items && p.sale.lines && items !== p.sale.lines)
      out.push({ kind: 'count', label: `أصناف الشراء ${items} والبيع ${p.sale.lines}` });
  }
  const diff = all.reduce((t, x) => t + x.net, 0) - p.sale.net;
  // الفرع التاني ساعات بيبيع التحويل بسعر البيع مش بسعر الشراء: لو قيمة أصناف الشراء بسعر البيع
  // هي قيمة فاتورة البيع، الفلوس مظبوطة.
  const atSellPrice =
    hasLines && all.every((x) => x.lines.every((l) => (l.sell_price ?? 0) > 0))
      ? all.reduce((t, x) => t + x.lines.reduce((u, l) => u + l.qty * (l.sell_price ?? 0), 0), 0)
      : null;
  const sellDiff = atSellPrice == null ? Infinity : atSellPrice - p.sale.net;
  if (qtyRows) {
    unitOnly = Math.abs(diff) <= UNIT_MONEY_TOLERANCE || Math.abs(sellDiff) <= UNIT_MONEY_TOLERANCE;
    if (!unitOnly) out.splice(p.rest.length ? 1 : 0, 0, { kind: 'qty', label: `كمية مختلفة في ${qtyRows} صنف` });
  }
  if (Math.abs(diff) > TRANSFER_MONEY_TOLERANCE && Math.abs(sellDiff) > TRANSFER_MONEY_TOLERANCE)
    out.push({
      kind: 'money',
      label: `فرق ${diff.toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج`,
    });
  return { issues: out, unitOnly };
}

/** The day with the given purchases (or sale) marked as checked, so the page updates without reloading. */
// ---- المشكلة المؤكدة (صاحب الصيدلية ١٠/١٢) ----
// الخصم على الدكتور بيتسجل بس على مشكلة الأرقام بتثبتها: لو فيه بيع أو شراء تاني لنفس الصنف من غير ربط قريب منه،
// أو مرتجع على الصنف، الفرق ممكن يكون تبعه، فالمشكلة «محتاجة تأكيد» ومابيتسجلش عليها خصم.

const DOUBT_MINUTES = 24 * 60;

/** Why a quantity or item gap on a pair may not be a real entry mistake; empty when the numbers prove it. */
export function transferDoubts(p: TransferPair, pairing: Pick<TransferPairing, 'loose'>): string[] {
  const all = pairPurchases(p);
  if (!all.every((x) => x.lines.length) || !p.sale.items.length) return [];
  const rows = compareTransferLines(
    p.sale.items.map(saleSide),
    all.flatMap((x) => x.lines.map(purchaseSide))
  ).filter((r) => r.check !== 'ok');
  const out: string[] = [];
  // البيع متسجل قبل كده على مسلسل تاني مش في الكارت ده (من يوم تاني): الناقص غالبًا اتدخل عليه.
  const elsewhere = [...new Set(pairSales(p.sale).flatMap((x) => [x.check?.purchase_serial, ...(x.linked ?? [])]))].filter(
    (serial): serial is string => !!serial && !all.some((x) => x.serial === serial)
  );
  if (rows.length && elsewhere.length)
    out.push(`فاتورة البيع متربطة كمان بمسلسل ${elsewhere.join(' و')}: ممكن الناقص اتدخل عليه`);
  const seen = new Set<string>();
  for (const r of rows) {
    for (const line of [r.sale, r.purchase]) {
      if (!line || seen.has(line.code)) continue;
      seen.add(line.code);
      const name = line.name || line.code;
      const sale = pairing.loose.sales.find(
        (s) => minutes(s.at, p.sale.at) <= DOUBT_MINUTES && s.items.some((i) => i.code === line.code)
      );
      if (sale) out.push(`فيه بيع تاني ${sale.invoice} فيه ${name} ومالوش شراء: ممكن الفرق تبعه`);
      const purchase = pairing.loose.purchases.find(
        (x) =>
          !all.includes(x) &&
          minutes(x.invoice_at, p.sale.at) <= DOUBT_MINUTES &&
          x.lines.some((l) => l.code === line.code)
      );
      if (purchase) out.push(`فيه شراء تاني ${purchase.serial} فيه ${name} ومالوش بيع: ممكن الفرق تبعه`);
      const returned = [...all.flatMap((x) => x.returned ?? []), ...pairSales(p.sale).flatMap((x) => x.returned ?? [])];
      if (returned.some((l) => l.code === line.code)) out.push(`${name} عليه مرتجع: راجعي المرتجع الأول`);
    }
  }
  return out;
}

/** The deductible problems the numbers prove on a pair; the form offers only these with a deduction. */
export function confirmedDeductions(p: TransferPair, pairing: Pick<TransferPairing, 'loose'>): string[] {
  const issues = transferIssues(p);
  const out: string[] = [];
  // «اتدخلت على مسلسلين» مؤكدة لما كل مسلسل فيه أصناف من البيع نفسه، مش مجرد مجموع فلوس بيطلع قد البيع.
  const all = pairPurchases(p);
  const saleCodes = new Set(p.sale.items.map((i) => i.code));
  if (
    p.rest.length &&
    p.sale.items.length &&
    all.every((x) => x.lines.length && x.lines.every((l) => saleCodes.has(l.code)))
  )
    out.push('split_entry');
  if (issues.some((x) => x.kind === 'qty' || x.kind === 'code' || x.kind === 'missing') && !transferDoubts(p, pairing).length)
    out.push('qty');
  return out;
}

export function withTransferCheck(
  d: TransferDay,
  target: { purchases: Array<{ store: string; serial: string }>; saleInvoice: string | null },
  check: TransferCheck
): TransferDay {
  const hit = (p: TransferPurchase) =>
    target.purchases.some((x) => x.store === p.store && x.serial === p.serial);
  return {
    ...d,
    purchases: d.purchases.map((p) =>
      hit(p) ? { ...p, check: { ...check, sale_invoice: target.saleInvoice } } : p
    ),
    sales:
      target.purchases.length === 0 && target.saleInvoice
        ? d.sales.map((s) =>
            s.invoice === target.saleInvoice
              ? { ...s, check: { ...check, purchase_serial: null } }
              : s
          )
        : d.sales,
  };
}

/** Every purchase of the pair is saved against its sale. */
export const pairSaved = (x: TransferPair) => {
  const [first, ...more] = pairSales(x.sale).map((s) => s.invoice);
  return pairPurchases(x).every(
    (p) =>
      p.check &&
      p.check.sale_invoice === first &&
      (p.check.extra_sales ?? []).join('|') === more.join('|')
  );
};

/** A transfer row is done when it has a saved check: a confirmed pair or a recorded problem. */
export function transferProgress(pairing: Pick<TransferPairing, 'pairs' | 'purchasesOnly' | 'salesOnly'>) {
  const total = pairing.pairs.length + pairing.purchasesOnly.length + pairing.salesOnly.length;
  // التحويل المطابق (نفس الأصناف والكميات والفرق أقل من ٥٠ ج) مش محتاج حد يراجعه: بيتحسب خلصان لوحده.
  const done =
    pairing.pairs.filter((x) => pairSaved(x) || transferIssues(x).length === 0).length +
    pairing.purchasesOnly.filter((p) => p.check).length +
    pairing.salesOnly.filter((s) => s.check).length;
  return { total, done };
}

// ---- تقرير المدير ----

export const DEDUCTION_OUTCOMES = {
  mixup_unregistered: 'لغبطة أو عدم تسجيل',
  negligence: 'إهمال في الإدخال',
  customer_problem: 'خطأ سبب مشكلة مع عميل',
} as const;
export type DeductionOutcome = keyof typeof DEDUCTION_OUTCOMES;


export type DoctorErrorCheck = {
  status?: string;
  problems?: string[];
  fix?: PurchaseFix;
  sale_invoice?: string | null;
  note?: string | null;
};

export type EvidenceInvoice = {
  serial?: string;
  invoice?: string;
  at: string;
  net: number;
  name: string | null;
  staff_id: string | null;
  items: TransferLine[];
};

export type DoctorError = {
  id: string;
  kind: 'purchase' | 'transfer';
  branch: string | null;
  day: string | null;
  label: string | null;
  net: number | null;
  responsible: string | null;
  deduction_amount?: number | null;
  deducted_from?: string | null;
  /** Why it can't be deducted (already deducted, or the numbers don't prove it); null when it can. */
  deduction_block?: string | null;
  /** On a transfer waiting for a deduction: every invoice on both sides, and who entered or sold each. */
  evidence?: { purchases: EvidenceInvoice[]; sales: EvidenceInvoice[] } | null;
  responsible_staff_id: string | null;
  problems: string[];
  note: string | null;
  reported_by: string | null;
  reported_at: string;
  decision: 'pending' | 'deducted' | 'dismissed';
  outcome: string | null;
  points: number | null;
  quantity_evidence?: { purchase: TransferLine[]; sale: TransferLine[]; comparable: boolean } | null;
  review_before?: { store?: string; serial?: string; supplier?: string; supplier_code?: string; supplier_invoice_no?: string | null; net?: number } | null;
  check_before?: DoctorErrorCheck | null;
  check_after?: DoctorErrorCheck | null;
  check_by?: string | null;
  check_at?: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
};

export type DoctorErrorsReport = {
  from: string;
  to: string;
  rows: DoctorError[];
  staff: Array<{ id: string; name: string; branch: string | null }>;
};

export async function loadDoctorErrors(
  from: string | null,
  to: string | null
): Promise<DoctorErrorsReport> {
  const { data, error } = await supabase.rpc('dawaa_cs_doctor_errors_v5', {
    p_from: from,
    p_to: to,
  });
  if (error) fail(error, 'تعذّر تحميل التقرير');
  const d = data as DoctorErrorsReport;
  return { ...d, rows: d.rows ?? [], staff: d.staff ?? [] };
}

export async function decideDoctorError(
  id: string,
  outcome: DeductionOutcome | 'dismissed',
  staffId: string | null,
  note: string,
  amount: number | null = null
) {
  const { error } = await supabase.rpc('dawaa_cs_doctor_error_decide_v5', {
    p_id: id,
    p_outcome: outcome,
    p_amount: amount,
    p_staff_id: staffId,
    p_note: note || null,
  });
  if (error) fail(error, 'تعذّر الحفظ');
}

export function doctorErrorGroup(row: DoctorError) {
  return row.responsible_staff_id ?? JSON.stringify([row.responsible, row.branch]);
}

// ---- صفحة اعتماد الخصم (صاحب الصيدلية ١١/١٢: من غير تعقيد، والقرار دقيق) ----

/** A total that differs by less than this is rounding, not an entry mistake. */
export const VALUE_TOLERANCE = 1;

/** What is really wrong on an invoice, in words; empty when it is only a note or a difference of piasters. */
export function errorReasons(r: DoctorError): string[] {
  const fix = r.check_after?.fix;
  const out: string[] = [];
  for (const p of r.problems) {
    if (p === 'other') continue;
    if (p === 'value') {
      const before = r.review_before?.net ?? r.net;
      // تصحيح بصفر أو بفرق قروش مش غلطة تتحسب على حد.
      if (
        fix?.net != null &&
        before != null &&
        (Number(fix.net) <= 0 || Math.abs(Number(fix.net) - Number(before)) < VALUE_TOLERANCE)
      )
        continue;
      out.push('الإجمالي مختلف');
    } else if (p === 'serial') {
      const onlySupplier = fix?.supplier_invoice_no !== undefined && !fix.serial;
      out.push(
        !onlySupplier
          ? 'رقم الفاتورة أو المسلسل غلط'
          : r.review_before?.supplier_invoice_no?.trim()
            ? 'رقم فاتورة المورد غلط'
            : 'رقم فاتورة المورد مش مكتوب'
      );
    } else out.push(problemLabel(p));
  }
  return out;
}

export type ErrorPlace = 'decide' | 'recheck' | 'follow' | 'note' | 'decided' | 'dismissed';

/** Where an error goes on the manager's page: only a proven deductible one waits for a decision. */
export function errorPlace(r: DoctorError): ErrorPlace {
  if (r.decision === 'deducted') return 'decided';
  if (r.decision === 'dismissed') return 'dismissed';
  if (isDeductible(r.problems)) return r.deduction_block ? 'recheck' : 'decide';
  return errorReasons(r).length ? 'follow' : 'note';
}

/** Follow-up errors by person, the most first. */
export function followByPerson(rows: DoctorError[]) {
  const map = new Map<
    string,
    { key: string; name: string; branch: string | null; rows: DoctorError[]; reasons: Array<[string, number]> }
  >();
  for (const r of rows) {
    const key = doctorErrorGroup(r);
    const e = map.get(key) ?? { key, name: r.responsible || 'مش معروف', branch: r.branch, rows: [], reasons: [] };
    if (e.branch !== r.branch) e.branch = null;
    e.rows.push(r);
    map.set(key, e);
  }
  for (const e of map.values()) {
    const count: Record<string, number> = {};
    for (const r of e.rows) for (const x of errorReasons(r)) count[x] = (count[x] ?? 0) + 1;
    e.reasons = Object.entries(count).sort((a, b) => b[1] - a[1]);
  }
  return [...map.values()].sort((a, b) => b.rows.length - a.rows.length);
}

export type DeductionSuspect = { name: string; staffId: string | null; why: string };

/** Who may have made the mistake: whoever entered the purchase and, on a quantity gap, whoever sold it. The numbers don't say which. */
export function deductionSuspects(r: DoctorError): DeductionSuspect[] {
  const all: DeductionSuspect[] = [];
  for (const p of r.evidence?.purchases ?? [])
    if (p.name) all.push({ name: p.name, staffId: p.staff_id, why: `سجّل شراء ${p.serial}` });
  if (r.problems.includes('qty'))
    for (const s of r.evidence?.sales ?? [])
      if (s.name) all.push({ name: s.name, staffId: s.staff_id, why: `باع فاتورة ${s.invoice}` });
  if (!all.length && r.responsible)
    all.push({ name: r.responsible, staffId: r.responsible_staff_id, why: 'سجّل الفاتورة' });
  const out: DeductionSuspect[] = [];
  for (const x of all) {
    const same = out.find((y) => (x.staffId ? y.staffId === x.staffId : y.name === x.name));
    if (same) same.why += ` و${x.why}`;
    else out.push({ ...x });
  }
  return out;
}

