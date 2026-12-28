import { supabase } from '@/lib/supabase';
import { loadActionList, loadPurchaseCategories } from '@/lib/inventory/stock';
import { effectivePurchaseGroup } from '@/lib/inventory/purchasePlan';
import { searchText } from './workspace';

export type PurchaseItem = {
  day: string; store: string; serial: string; branch: string; supplier_code: string;
  supplier_name: string; supplier_invoice_no: string | null; net: number; payment: string;
  code: string; name: string; qty: number; bonus: number; buy_price: number | null;
  buy_total: number | null; expiry: string | null; return_qty: number;
};

export async function purchaseItems(month: string, branch: string, returns: boolean, q: string, page: number) {
  const { data, error } = await supabase.rpc('procurement_lines_v1', {
    p_month: month + '-01', p_branch: branch || null, p_returns: returns,
    p_search: searchText(q), p_offset: page * 50,
  });
  if (error || !Array.isArray(data?.rows) || !Number.isInteger(data.count) || !Number.isInteger(data.invoices))
    throw new Error('تعذر جلب بنود الفواتير. حدّث الصفحة وحاول مرة أخرى.');
  return data as { rows: PurchaseItem[]; count: number; invoices: number; estimate: number | null };
}

type Stock = { name: string; code: string; branch: string; qty: number; warehouse: number; expiry: string | null };
export async function accessoryStock(day: string, branch: string) {
  const [{ data, error }, groups] = await Promise.all([
    supabase.rpc('procurement_stock_v1', { p_day: day, p_branch: branch || null }),
    loadPurchaseCategories(),
  ]);
  if (error || data?.day !== day || !Array.isArray(data?.rows))
    throw new Error('تعذر قراءة آخر ملف تشغيلات. حدّث المخزون وأعد المحاولة.');
  return (data.rows as Stock[]).filter(r => effectivePurchaseGroup(r, groups) === 'الإكسسوارات والعناية');
}

export async function idleStock(branch: string) {
  const list = await loadActionList('dead', branch || null);
  if (!list || !list.totals || list.totals.count !== list.rows.length)
    throw new Error('تقرير الرواكد غير مكتمل. أعد المحاولة.');
  return list.rows;
}

type RequestRow = {
  branch: string; request_day: string; source_item: { name?: string; qty?: number | null };
  product_name: string | null; code: string | null; qty: number | null; supplier: string | null;
  stock: { branch: string; store: string; dated_usable: number }[];
};
export async function purchaseRequests(day: string, branch: string) {
  const { data, error } = await supabase.rpc('dawaa_inventory_request_links_v1', {
    p_expected_day: day, p_branch: branch || null,
  });
  if (error || data?.complete !== true || data?.day !== day ||
      !Array.isArray(data?.rows) || !Array.isArray(data?.unparsed))
    throw new Error('تعذرت قراءة طلبات العملاء من أحدث رصيد.');
  return data as { rows: RequestRow[]; unparsed: { branch: string; request_day: string }[] };
}

export type ProcurementStockoutLine = {
  invoice_id: string;
  invoice_number: string | null;
  day: string;
  branch: string;
  seller_name: string | null;
  product_code: string | null;
  product_name: string | null;
  quantity: number | null;
  unit_price: number | null;
  line_amount: number | null;
  stock_day: string | null;
  branch_stock: number | null;
  warehouse_stock: number | null;
  shortage_status: string | null;
  shortage_current_qty: number | null;
  shortage_min_qty: number | null;
  shortage_requested_qty: number | null;
  shortage_notes: string | null;
};

export async function procurementStockoutLines(from: string, to: string, branch: string, page: number) {
  const { data, error } = await supabase.rpc('procurement_code5_items_v1', {
    p_from: from, p_to: to, p_branch: branch || null, p_offset: page * 50, p_limit: 50,
  });
  if (error || !Array.isArray(data?.rows) || !Number.isInteger(data?.count) ||
      !Number.isInteger(data?.invoice_count) || !Number.isInteger(data?.line_count) ||
      typeof data?.total !== 'number')
    throw new Error('تعذر تحميل بنود كود عجز الرصيد كاملة. حدّث القسم وحاول مرة أخرى.');
  return data as { rows: ProcurementStockoutLine[]; count: number; invoice_count: number; line_count: number; total: number };
}

export type ProcurementCountSession = {
  id: string;
  title: string;
  branch: string;
  count_type: string | null;
  status: string | null;
  due_date: string | null;
  week_start: string | null;
  created_at: string;
  submitted_at: string | null;
  closed_at: string | null;
  responsible_staff_name: string | null;
  item_count: number;
  counted_count: number;
  difference_count: number;
};

export async function procurementCountSessions(branch: string, page: number) {
  const { data, error } = await supabase.rpc('procurement_count_sessions_v1', {
    p_branch: branch || null, p_offset: page * 50, p_limit: 50,
  });
  if (error || !Array.isArray(data?.rows) || !Number.isInteger(data?.count))
    throw new Error('تعذر تحميل سجل الجرد. حدّث القسم وحاول مرة أخرى.');
  return data as { rows: ProcurementCountSession[]; count: number };
}

export type ProcurementCountItem = {
  id: string;
  product_code: string | null;
  item_name: string | null;
  expected_qty: number | null;
  actual_qty: number | null;
  difference: number | null;
  reason: string | null;
  action: string | null;
  notes: string | null;
  expiry_date: string | null;
  reviewed_qty: number | null;
  review_result: string | null;
  counted_at: string | null;
  reviewed_at: string | null;
};

export async function procurementCountItems(sessionId: string) {
  const { data, error } = await supabase.rpc('procurement_count_items_v1', {
    p_session_id: sessionId, p_offset: 0, p_limit: 200,
  });
  if (error || !Array.isArray(data?.rows) || !Number.isInteger(data?.count) || data.count > 200)
    throw new Error('تعذر تحميل أصناف جلسة الجرد كاملة. أعد المحاولة أو افتح الجلسة من صفحة الجرد.');
  return data as { rows: ProcurementCountItem[]; count: number };
}
