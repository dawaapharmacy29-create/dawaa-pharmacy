import { supabase } from '@/supabaseClient';
import type { StockFile } from './stockFile';
import type { PurchaseCategoryOverrides, PurchaseGroup } from './purchasePlan';

// رصيد المخازن (صاحب الصيدلية 2026-11-26), migration 20261127000000_inventory_stock_intelligence_v1:
// الملف بيترفع كل يوم ومنه قيمة المخزون في كل فرع، والطلبيات، والرواكد، والإكسبير، والجرد. للإدارة (د وائل ود معاذ).

export const BRANCH_OWNER: Record<string, string> = {
  'فرع شكري': 'د وائل',
  'فرع الشامي': 'د معاذ',
};

const ERRORS: Record<string, string> = {
  not_authorized: 'الصفحة دي للإدارة بس',
  inventory_upload_closed: 'الرفع ده اتقفل، ارفعي الملف تاني',
  inventory_upload_empty: 'الملف مفيهوش أصناف',
  inventory_invalid_kind: 'نوع الملف مش معروف',
  inventory_transfer_evidence_unavailable: 'تعذر التحقق من التحويلات والتشغيلات؛ ارفع ملف رصيد بالتواريخ أو أعد المحاولة.',
  inventory_snapshot_changed: 'تم رفع رصيد أحدث. حدّث الصفحة قبل تحميل الطلبية الكاملة.',
  inventory_search_too_many: 'ابحثي عن ٣٠٠ صنف بالكتير مرة واحدة',
};

function fail(error: { message?: string } | null, fallback: string): never {
  const message = String(error?.message || '');
  const known = Object.keys(ERRORS).find((k) => message.includes(k));
  if (/function .* does not exist|Could not find the function/i.test(message))
    throw new Error('الصفحة لسه مستنية تحديث قاعدة البيانات');
  throw new Error(known ? ERRORS[known] : message || fallback);
}

const CHUNK = 2500;

export async function uploadStockFile(
  file: StockFile,
  fileName: string,
  day: string,
  onProgress?: (done: number, total: number) => void
): Promise<{ rows: number; day: string }> {
  const { data: id, error } = await supabase.rpc('dawaa_inventory_upload_begin_v1', {
    p_day: day,
    p_file_name: fileName,
    p_kind: file.kind,
  });
  if (error || !id) fail(error, 'تعذّر بدء الرفع');
  for (let i = 0; i < file.rows.length; i += CHUNK) {
    const { error: e } = await supabase.rpc('dawaa_inventory_upload_rows_v1', {
      p_upload: id,
      p_rows: file.rows.slice(i, i + CHUNK),
    });
    if (e) fail(e, 'تعذّر رفع جزء من الملف');
    onProgress?.(Math.min(i + CHUNK, file.rows.length), file.rows.length);
  }
  const { data, error: e2 } = await supabase.rpc('dawaa_inventory_upload_finish_v1', {
    p_upload: id,
  });
  if (e2) fail(e2, 'تعذّر حفظ الملف');
  const d = (data ?? {}) as { rows?: number; day?: string };
  return { rows: Number(d.rows ?? file.rows.length), day: String(d.day ?? day) };
}

export type StoreKind = 'main' | 'doctor' | 'expiry' | 'office';

export type InvStore = {
  store: string;
  branch: string;
  kind: StoreKind;
  items: number;
  qty: number;
  value: number;
  sale_value: number;
  near_expiry: number;
  expired: number;
};

export type InvBranch = {
  branch: string;
  items: number;
  value: number;
  sale_value: number;
  /** Sales value of the last 14 days. */
  sold_value_30: number;
  /** Sales value of the 14 days before. */
  sold_value_prev30: number;
  cogs_30: number;
  dead_value: number;
  dead_items: number;
  over_value: number;
  out_of_stock: number;
  negative: number;
};

export type InvOrder = {
  branch: string;
  code: string;
  name: string;
  company: string | null;
  qty: number;
  rate30: number;
  n90: number;
  requests: number;
  need: number;
  transfer_qty: number;
  buy_qty: number;
  cost: number;
  buy_cost: number;
  in_budget: boolean;
  out: boolean;
  q30?: number; q90?: number; doctor_qty?: number; main_qty?: number; expiry_qty?: number;
  other_qty?: number; other_doctor_qty?: number; other_main_qty?: number; other_spare?: number; other_rate30?: number;
  days_cover?: number | null; last_sale?: string | null; last_buy?: string | null;
  cost_source?: 'stock_cost' | 'estimated_from_price' | 'unavailable';
  buy_cost_exact?: number;
  pending_supplier_lines?: number;
  pending_supplier_orders?: Array<{supplier:string;reference:string;remaining_qty:number;unit:string;sent_day:string;expected_day:string|null}>;
  linked_evidence?: boolean; usable_qty?: number; expired_qty?: number; undated_qty?: number;
  verified_transfer_qty?: number; outgoing_verified_qty?: number;
  verified_transfer_lots?: Array<{store:string;expiry:string;qty:number;available:number;unit:string|null}>;
  linked_requests?: number; confirmed_request_qty?: number | null; requests_missing_qty?: number; last_request_day?: string|null;
  last_purchase_invoice_day?: string|null; purchase_invoice_qty7?: number|null; purchase_invoice_count7?: number|null;
  last_purchase_supplier?: string|null; last_purchase_store?: string|null;
  evidence_day?: string;
};

export type InvNearExpiry = {
  branch: string;
  store: string;
  code: string;
  name: string;
  qty: number;
  expiry: string;
  days: number;
  cost: number | null;
  value: number;
  supplier: string | null;
  location: string | null;
  rate30: number;
  risk_qty: number;
  risk_value: number;
  other_rate30: number;
  // من dawaa_inventory_action_list_v1 (20261204120000): بتظهر لما التحديث يتطبق
  company?: string | null;
  n90?: number;
  branch_qty?: number;
  last_sale?: string | null;
  last_buy?: string | null;
  requests?: number;
  other_qty?: number;
  other_last_sale?: string | null;
};

export type InvExpiryStore = {
  branch: string;
  store: string;
  code: string;
  name: string;
  qty: number;
  value: number;
  expiry: string | null;
  supplier: string | null;
  company?: string | null;
  max_expiry?: string | null;
  days?: number | null;
  max_days?: number | null;
  last_buy?: string | null;
  shelf_qty?: number;
  rate30?: number;
  last_sale?: string | null;
  other_rate30?: number;
};

export type InvDead = {
  branch: string;
  code: string;
  name: string;
  company: string | null;
  qty: number;
  /** Current split from the same stock snapshot. */
  main_qty?: number;
  doctor_qty?: number;
  other_main_qty?: number;
  other_doctor_qty?: number;
  value: number;
  last_buy: string | null;
  last_sale: string | null;
  other_rate30: number;
  other_qty: number;
  cost?: number | null;
  price?: number | null;
  sold_total?: number;
  idle_days?: number | null;
  nearest_expiry?: string | null;
  expiry_days?: number | null;
  supplier?: string | null;
  location?: string | null;
  requests?: number;
  other_last_sale?: string | null;
  other_requests?: number;
};

export type InvOver = {
  branch: string;
  code: string;
  name: string;
  qty: number;
  /** Current split from the same stock snapshot. */
  main_qty?: number;
  doctor_qty?: number;
  other_main_qty?: number;
  other_doctor_qty?: number;
  rate30: number;
  cover_days: number;
  excess_qty: number;
  excess_value: number;
  value: number;
  other_rate30: number;
  other_qty: number;
  company?: string | null;
  n90?: number;
  cost?: number | null;
  last_buy?: string | null;
  last_sale?: string | null;
  nearest_expiry?: string | null;
  expiry_days?: number | null;
  risk_qty?: number;
  risk_value?: number;
  supplier?: string | null;
  location?: string | null;
  requests?: number;
  other_cover_days?: number | null;
};

export type RequestAdvice = 'release' | 'release_important' | 'low' | 'other_branch';
export type InvRequest = {
  fingerprint: string;
  branch: string;
  day: string;
  status: string;
  customer_code: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  code: string;
  item: string;
  want: number | null;
  stock: number;
  rate30: number;
  other_stock: number;
  important: boolean;
  spend90: number;
  invoices90: number;
  advice: RequestAdvice;
};

export type CountReason = 'fast' | 'negative' | 'value' | 'multi_code' | 'multi_pack';
export type InvCount = {
  reason: CountReason;
  branch: string;
  code: string;
  name: string;
  qty: number;
  note: string;
};

export type InvMover = {
  branch: string;
  code: string;
  name: string;
  v30: number;
  vprev30: number;
  diff: number;
};

export type InvCompany = {
  company: string;
  value: number;
  v30: number;
  vprev30: number;
  dead_value: number;
};

export type InventoryOverview = {
  empty?: boolean;
  upload: {
    day: string;
    kind: 'batches' | 'summary';
    file: string | null;
    by: string | null;
    at: string | null;
    rows: number;
    batches_day: string | null;
  };
  cover_days: number;
  budget: number | null;
  stores: InvStore[];
  trend: Array<{ day: string; branch: string; value: number; expiry: number }>;
  branches: InvBranch[];
  near_expiry: InvNearExpiry[];
  expiry_store: InvExpiryStore[];
  dead: InvDead[];
  overstock: InvOver[];
  order_totals: Array<{
    branch: string;
    lines: number;
    cost: number;
    in_budget_cost: number;
    in_budget_lines: number;
    transfer_lines: number;
  }>;
  orders: InvOrder[];
  requests_in_stock: InvRequest[];
  count: InvCount[];
  movers_up: InvMover[];
  movers_down: InvMover[];
  companies: InvCompany[];
};


export type InventoryWorkspaceHeader = {
  complete: true;
  today: string;
  upload: InventoryOverview['upload'];
  stores: InvStore[];
  branches: Array<{
    branch: string;
    main_value: number | null;
    doctor_value: number | null;
    expiry_value: number | null;
    expiry_actionable_lines: number | null;
    expiry_actionable_cost: number | null;
    open_requests: number;
    unparsed_requests: number;
    missing_customer_id: number;
    pending_supplier_lines: number;
    overdue_supplier_lines: number;
  }>;
};

export async function loadInventoryWorkspaceHeader(branch: string | null): Promise<InventoryWorkspaceHeader | null> {
  const { data, error } = await supabase.rpc('dawaa_inventory_workspace_header_v1', { p_branch: branch });
  if (error) fail(error, 'تعذر تحميل مركز قرارات المخزون');
  if (data?.complete !== true) throw new Error('تعذر التحقق من ملخص المخزون');
  if (data.empty === true) return null;
  if (!data.upload?.day || !Array.isArray(data.stores) || !Array.isArray(data.branches)) throw new Error('ملخص المخزون غير مكتمل');
  return data as InventoryWorkspaceHeader;
}

export async function loadInventoryRiskTrends(branch: string | null, upload: InventoryWorkspaceHeader['upload']) {
  const { data, error } = await supabase.rpc('dawaa_inventory_risk_trends_v1', { p_branch: branch });
  if (error) fail(error, 'تعذر تحميل اتجاهات المخزون');
  if (!Array.isArray(data?.rows) || !upload.at || data.day !== upload.day || data.at !== upload.at)
    throw new Error('تعذر مطابقة التحليل بملف الرصيد. حدّث البيانات.');
  return data.rows as import('./riskTrends').RiskRow[];
}

export type ActionList = 'dead' | 'over' | 'near_expiry' | 'expiry_store';
export type ListTotals = { count: number; value: number };
export type ActionListRow = {
  dead: InvDead;
  over: InvOver;
  near_expiry: InvNearExpiry;
  expiry_store: InvExpiryStore;
};

/** القايمة بالتفاصيل والقرارات (من غير limit = كلها، للإكسيل). null = التحديث لسه متطبقش على قاعدة البيانات. */
export async function loadActionList<L extends ActionList>(
  list: L,
  branch: string | null,
  limit: number | null = null
): Promise<{
  rows: ActionListRow[L][];
  day?: string | null;
  totals: ListTotals | null;
  sales_since: string | null;
} | null> {
  const { data, error } = await supabase.rpc('dawaa_inventory_action_list_v1', {
    p_list: list,
    p_branch: branch,
    p_limit: limit,
  });
  if (error) {
    if (/function .* does not exist|Could not find the function/i.test(String(error.message)))
      return null;
    fail(error, 'تعذّر تحميل القايمة كلها');
  }
  const d = (data ?? {}) as {
    rows?: ActionListRow[L][];
    day?: string | null;
    totals?: ListTotals;
    sales_since?: string | null;
  };
  return { day: d.day ?? null, rows: d.rows ?? [], totals: d.totals ?? null, sales_since: d.sales_since ?? null };
}

export async function loadPurchaseCategories(): Promise<PurchaseCategoryOverrides> {
  const { data,error }=await supabase.rpc('list_inventory_purchase_categories_v1');
  if(error)fail(error,'تعذر تحميل التصنيفات المحفوظة');
  if(!data || typeof data!=='object' || Array.isArray(data))throw new Error('تعذر التحقق من التصنيفات المحفوظة');
  return data as PurchaseCategoryOverrides;
}

export async function savePurchaseCategory(code:string,category:PurchaseGroup|null):Promise<{product_code:string;category:PurchaseGroup|null}> {
  const {data,error}=await supabase.rpc('set_inventory_purchase_category_v1',{p_code:code,p_category:category});
  if(error)fail(error,'تعذر حفظ التصنيف');
  const result=data as {product_code:string;category:PurchaseGroup|null}|null;
  if(!result || result.product_code!==code || result.category!==category)throw new Error('تعذر تأكيد حفظ التصنيف');
  return result;
}

export type FullInventoryOrders = {
  day: string; upload_id: string; complete: true; orders: InvOrder[];
  order_totals: InventoryOverview['order_totals']; cover_days: number; budget: number | null;
  link_summary: {request_items:number;matched_items:number;unmatched_items:number;matched_outside_order:number;matched_request_stock:Array<{branch:string;code:string;requests:number;unknown_qty:number;confirmed_qty?:number|null;usable_qty:number;transfer_qty:number}>;supplier_order_records:number;pending_supplier_qty_verified:false;tracked_pending_codes?:number;purchase_lines_latest:string|null;transfer_recommended_count:number};
};

export async function loadFullInventoryOrders(opts: { branch: string | null; budget: number | null; coverDays: number; day: string }): Promise<FullInventoryOrders> {
  const { data, error } = await supabase.rpc('dawaa_inventory_purchase_linked_v1', {
    p_branch: opts.branch, p_budget: opts.budget, p_cover_days: opts.coverDays, p_expected_day: opts.day,
  });
  if (error) fail(error, 'تعذّر تحميل الطلبية الكاملة');
  const d = data as FullInventoryOrders | null;
  if (!d || d.complete !== true || d.day !== opts.day || !Array.isArray(d.orders) || !Array.isArray(d.order_totals) || !d.link_summary || d.orders.some(r=>r.linked_evidence!==true)) throw new Error('الطلبية الكاملة غير متاحة. حدّث رصيد الصفحة.');
  return {...d,orders:d.orders.map(r=>({...r,evidence_day:d.day}))};
}

export async function loadInventoryOverview(opts: {
  branch: string | null;
  budget: number | null;
  coverDays: number;
}): Promise<InventoryOverview | null> {
  const { data, error } = await supabase.rpc('dawaa_inventory_overview_v1', {
    p_branch: opts.branch,
    p_budget: opts.budget,
    p_cover_days: opts.coverDays,
  });
  if (error) fail(error, 'تعذّر تحميل تحليل المخزون');
  const d = (data ?? {}) as Partial<InventoryOverview>;
  if (d.empty || !d.upload) return null;
  const arr = <T>(v: T[] | null | undefined) => v ?? [];
  return {
    ...(d as InventoryOverview),
    stores: arr(d.stores),
    trend: arr(d.trend),
    branches: arr(d.branches),
    near_expiry: arr(d.near_expiry),
    expiry_store: arr(d.expiry_store),
    dead: arr(d.dead),
    overstock: arr(d.overstock),
    order_totals: arr(d.order_totals),
    orders: arr(d.orders),
    requests_in_stock: arr(d.requests_in_stock),
    count: arr(d.count),
    movers_up: arr(d.movers_up),
    movers_down: arr(d.movers_down),
    companies: arr(d.companies),
  };
}

// ---------- بحث صنف: رصيد أي صنف من آخر ملف (migration 20261127100000_inventory_item_search_v1) ----------

export type BranchStockEvidence = { low: number | null; high: number | null; expiry: string | null };
export type InvItem = {
  stock_shokry?: BranchStockEvidence;
  stock_shami?: BranchStockEvidence;
  code: string;
  name: string | null;
  company: string | null;
  /** The search term (normalized) that matched this item; null when listing all items. */
  term: string | null;
  shokry: number;
  shami: number;
  expiry_store: number;
  nearest_expiry: string | null;
  cost: number | null;
  price: number | null;
  sold30_shokry: number;
  sold30_shami: number;
};

export type InvItemSearch = { day: string | null; rows: InvItem[]; unmatched: string[] };

/** Terms: one item per entry (code, or name words that must all appear). Empty = every item. */
export async function searchInventoryItems(terms: string[]): Promise<InvItemSearch> {
  const list = [...new Set(terms.map((t) => t.trim()).filter(Boolean))];
  const { data, error } = await supabase.rpc('dawaa_inventory_item_search_v1', {
    p_terms: list.length ? list : null,
  });
  if (error) fail(error, 'تعذّر البحث في الرصيد');
  const d = (data ?? {}) as Partial<InvItemSearch> & { empty?: boolean };
  return { day: d.day ?? null, rows: d.rows ?? [], unmatched: d.unmatched ?? [] };
}

// ---------- رصيد أصناف طلبات العملاء (لفريق خدمة العملاء) ----------

export type StockByCode = { day: string | null; stock: Map<string, Record<string, number>> };

export async function loadStockForCodes(codes: string[]): Promise<StockByCode> {
  const list = [...new Set(codes.filter(Boolean))];
  if (!list.length) return { day: null, stock: new Map() };
  const { data, error } = await supabase.rpc('dawaa_inventory_stock_for_codes_v1', {
    p_codes: list,
  });
  if (error) fail(error, 'تعذّر تحميل الرصيد');
  const d = (data ?? {}) as {
    day?: string | null;
    rows?: Array<{ code: string; branch: string; qty: number }>;
  };
  const stock = new Map<string, Record<string, number>>();
  for (const r of d.rows ?? []) {
    const e = stock.get(r.code) ?? {};
    e[r.branch] = Number(r.qty) || 0;
    stock.set(r.code, e);
  }
  return { day: d.day ?? null, stock };
}

// ---------- التصدير ----------

type Col<T> = { header: string; width: number; value: (r: T) => string | number | null; sum?: boolean };

export async function exportSheets(
  sheets: Array<{ name: string; rows: unknown[]; cols: Col<never>[] }>,
  title: string
): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'صيدلية دواء';
  wb.created = new Date();
  const exportedAt = new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date());
  const moneyHeader = /قيمة|سعر|تكلفة|مبلغ|جنيه|فلوس|المبيعات المالية/i;
  const toExcelDate = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    return match ? new Date(Date.UTC(Number(match[1]), Number(match[2])-1, Number(match[3]))) : null;
  };
  for (const s of sheets) {
    const count = Math.max(s.cols.length, 1);
    const ws = wb.addWorksheet(s.name.slice(0, 31), {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 3, xSplit: Math.min(2, count), showGridLines: false }],
      pageSetup: {
        orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0,
        margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
      },
      headerFooter: { oddFooter: '&C&8صفحة &P من &N' },
    });
    ws.properties.defaultRowHeight = 20;
    s.cols.forEach((col, i) => { ws.getColumn(i + 1).width = col.width; });
    ws.mergeCells(1, 1, 1, count);
    const titleCell = ws.getCell(1, 1);
    titleCell.value = s.name;
    titleCell.font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF134E4A' } };
    titleCell.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl', indent: 1 };
    ws.getRow(1).height = 30;
    ws.mergeCells(2, 1, 2, count);
    const subtitle = ws.getCell(2, 1);
    subtitle.value = title + ' · ' + s.rows.length.toLocaleString('ar-EG') + ' صنفًا · ' + exportedAt;
    subtitle.font = { size: 9, color: { argb: 'FF334155' } };
    subtitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F4F1' } };
    subtitle.alignment = { horizontal: 'right', vertical: 'middle', readingOrder: 'rtl', wrapText: true, indent: 1 };
    ws.getRow(2).height = 34;
    const header = ws.getRow(3);
    s.cols.forEach((col, i) => {
      const cell = header.getCell(i + 1);
      cell.value = col.header;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
      cell.border = { bottom: { style: 'medium', color: { argb: 'FF134E4A' } } };
    });
    header.height = 38;
    s.rows.forEach((item, rowIndex) => {
      const row = ws.getRow(rowIndex + 4);
      s.cols.forEach((col, colIndex) => {
        const cell = row.getCell(colIndex + 1);
        const raw = (col.value as (r: unknown) => string | number | null)(item);
        if (typeof raw === 'string') {
          const parsed = toExcelDate(raw);
          if (parsed) {
            cell.value = parsed;
            cell.numFmt = 'd/m/yyyy';
          } else cell.value = raw;
        } else if (typeof raw === 'number' && Number.isFinite(raw)) {
          cell.value = raw;
          cell.numFmt = moneyHeader.test(col.header) ? '#,##0.00 "ج"' : '#,##0.##';
        } else cell.value = raw ?? '';
        cell.font = { size: 10, color: { argb: 'FF0F172A' } };
        cell.alignment = {
          horizontal: typeof raw === 'number' ? 'center' : 'right',
          vertical: 'middle', wrapText: true, readingOrder: typeof raw === 'string' ? 'rtl' : undefined,
        };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFE2E8F0' } } };
        if (rowIndex % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      });
      row.height = 26;
    });
    const sums = s.cols.map((col, i) => col.sum ? i + 1 : null).filter((v): v is number => v !== null);
    if (sums.length && s.rows.length) {
      const totalRowNo = s.rows.length + 4;
      const total = ws.getRow(totalRowNo);
      total.getCell(1).value = 'الإجمالي (يتغير مع الفلتر)';
      for (const column of sums) {
        const letter = ws.getColumn(column).letter;
        const cell = total.getCell(column);
        cell.value = { formula: 'SUBTOTAL(109,' + letter + '4:' + letter + (totalRowNo - 1) + ')' };
        cell.numFmt = moneyHeader.test(s.cols[column - 1].header) ? '#,##0.00 "ج"' : '#,##0.##';
      }
      for (let i = 1; i <= count; i++) {
        const cell = total.getCell(i);
        cell.font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        cell.border = { top: { style: 'medium', color: { argb: 'FF0F766E' } } };
      }
      total.height = 26;
    }
    if (s.rows.length) {
      ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: s.rows.length + 3, column: count } };
      ws.pageSetup.printTitlesRow = '3:3';
    }
  }
  const info = wb.addWorksheet('عن الملف', { views: [{ rightToLeft: true, showGridLines: false }] });
  info.getColumn(1).width = 24;
  info.getColumn(2).width = 100;
  info.addRow(['التقرير', title]);
  info.addRow(['وقت التصدير', exportedAt]);
  info.addRow(['عدد الأوراق', sheets.length]);
  info.addRow(['ملاحظة', 'الأرصدة والاقتراحات تعكس ملف الرصيد وتاريخ التصدير الموضحين. راجع السبب والتشغيلة قبل التنفيذ.']);
  info.eachRow((row, rowNo) => {
    row.height = rowNo === 1 ? 28 : 24;
    row.eachCell(cell => {
      cell.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true, readingOrder: 'rtl' };
      cell.border = { bottom: { style: 'hair', color: { argb: 'FFCBD5E1' } } };
    });
    if (rowNo === 1) {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
    }
  });
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export type { Col };
