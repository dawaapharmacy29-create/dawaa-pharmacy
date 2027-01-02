import { supabase } from '@/supabaseClient';
import type { InventoryWorkspaceHeader } from './stock';

export type CrossView = 'bought' | 'sold' | 'empty';
export type CrossRisk = 'all' | 'dead' | 'over' | 'near';
export type CrossMatch = {
  src: string;
  dst: string;
  code: string;
  name: string | null;
  store: string | null;
  serial: string | null;
  invoice_day: string | null;
  supplier: string | null;
  bought: number | null;
  risk_day: string;
  risk_qty: number;
  dead: boolean;
  excess: boolean;
  near_qty: number | null;
  near_date: string | null;
  prior: boolean;
  qty: number;
  warehouse: number;
  unit: string | null;
  next_expiry: string | null;
  dated: number;
  other_qty: number;
  listed: boolean;
  other_listed: boolean;
  check_units: boolean;
  sold: number | null;
  last_sale: string | null;
  empty_target: boolean;
};
export type CrossReport = {
  day: string;
  today: string;
  start: string;
  coverage: { branch: string; sales_day: string | null; purchases_day: string | null }[];
  bought: number;
  sold: number;
  empty: number;
  prior: number;
  total: number;
  rows: CrossMatch[];
};
export const crossPageSize = 25;
export async function loadCrossBranch(
  upload: InventoryWorkspaceHeader['upload'],
  branch: string,
  view: CrossView,
  days: 7 | 30,
  risk: CrossRisk,
  query: string,
  page: number,
): Promise<CrossReport> {
  const { data, error } = await supabase.rpc('dawaa_inventory_cross_branch_v1', {
    p_expected_day: upload.day,
    p_expected_at: upload.at,
    p_source: branch || null,
    p_view: view,
    p_days: days,
    p_risk: risk,
    p_query: query,
    p_offset: page * crossPageSize,
  });
  if (error) {
    if (error.message.includes('inventory_snapshot_changed'))
      throw new Error('ملف الرصيد اتغيّر. حدّث البيانات.');
    if (error.message.includes('cross_stock_incomplete'))
      throw new Error('مطلوب رصيد تفصيلي للفرعين خلال آخر ٣ أيام مع سجل مبيعات كافٍ.');
    throw new Error('تعذرت مراجعة الشراء والبيع بين الفرعين.');
  }
  if (
    data?.day !== upload.day ||
    !Array.isArray(data.rows) ||
    data.rows.length > crossPageSize ||
    !Array.isArray(data.coverage) ||
    data.coverage.length !== 2 ||
    ![data.sold, data.empty, data.bought, data.prior, data.total].every((v) => Number.isInteger(v) && v >= 0) ||
    data.rows.some(
      (r: CrossMatch) =>
        !r.code ||
        !r.src ||
        !r.dst ||
        r.src === r.dst ||
        (branch && r.src !== branch) ||
        !Number.isFinite(r.qty) ||
        !Number.isFinite(r.other_qty) ||
        (view === 'bought' ? !r.bought : !r.sold),
    )
  )
    throw new Error('نتيجة مراجعة الفرعين غير مكتملة.');
  return data as CrossReport;
}
