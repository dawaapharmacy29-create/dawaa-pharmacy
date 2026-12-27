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
