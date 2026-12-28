import { supabase } from '@/lib/supabase';
import { loadActionList, loadPurchaseCategories } from '@/lib/inventory/stock';
import { effectivePurchaseGroup } from '@/lib/inventory/purchasePlan';
import { searchText } from './workspace';
import { isRequestChatNote } from '@/lib/customerServiceTasks/requestTextQuality';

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
  method?: string;
  stock: { branch: string; store: string; dated_usable: number }[];
};
type UnparsedRequest = { branch: string; request_day: string; reason?: 'chat_note' };
export async function purchaseRequests(day: string, branch: string) {
  const { data, error } = await supabase.rpc('dawaa_inventory_request_links_v1', {
    p_expected_day: day, p_branch: branch || null,
  });
  if (error || data?.complete !== true || data?.day !== day ||
      !Array.isArray(data?.rows) || !Array.isArray(data?.unparsed))
    throw new Error('تعذرت قراءة طلبات العملاء من أحدث رصيد.');
  const rows = data.rows as RequestRow[];
  const notes = rows.filter(row => row.method !== 'excluded' && isRequestChatNote(row.source_item?.name));
  return {
    ...(data as { rows: RequestRow[]; unparsed: UnparsedRequest[] }),
    rows: rows.filter(row => row.method !== 'excluded' && !isRequestChatNote(row.source_item?.name)),
    unparsed: [
      ...(data.unparsed as UnparsedRequest[]),
      ...notes.map(row => ({ branch: row.branch, request_day: row.request_day, reason: 'chat_note' as const })),
    ],
  };
}

export type ProcurementDailyReturnStatus='open'|'sent'|'replacement_received'|'credit_received'|'cash_received'|'rejected'|'closed';
export type ProcurementDailyReturnIssue='wrong_item'|'quantity_mismatch';
export type ProcurementDailyReturnSource='supplier'|'warehouse';
export type ProcurementDailyReturnEvent={id:string;from_status:ProcurementDailyReturnStatus|null;to_status:ProcurementDailyReturnStatus;document_reference:string|null;note:string;created_at:string};
export type ProcurementDailyReturn={id:string;branch:string;source_kind:ProcurementDailyReturnSource;source_name:string;document_reference:string;occurred_on:string;issue_kind:ProcurementDailyReturnIssue;expected_code:string|null;expected_name:string;expected_quantity:number;received_code:string|null;received_name:string;received_quantity:number;unit_cost:number;status:ProcurementDailyReturnStatus;note:string;status_note:string;resolution_reference:string|null;estimated_value:number;difference_quantity:number;created_at:string;events:ProcurementDailyReturnEvent[]};
export type ProcurementDailyReturnsData={complete:true;total:number;rows:ProcurementDailyReturn[];summary:{open_count:number;active_count:number;active_value:number;awaiting_resolution:number}};
export type ProcurementExpiryRow={branch:string;store:string;store_kind:'main'|'doctor'|'expiry';code:string;name:string;unit:string|null;expiry:string|null;expiry_end:string|null;supplier:string|null;qty:number;known_cost:number;unpriced_qty:number;source_rows:number;expiry_status:'overdue'|'month'|'future'|'unknown';destination:string;expiry_store_qty:number};
export type ProcurementExpirySummary={branch:string;overdue_lines:number;overdue_cost:number;month_lines:number;month_cost:number;store_lines:number;store_cost:number;store_overdue_cost:number;store_month_cost:number;unknown_lines:number;unpriced_lines:number;upcoming_lines:number;upcoming_cost:number;store_upcoming_lines:number;store_upcoming_cost:number};
export type ProcurementExpiryReturn={id:string;return_number:string;branch:string;supplier_name:string|null;invoice_number:string|null;return_reason:string|null;status:string;total_returned_value:number|null;returned_at:string|null;created_at:string;items:unknown};
export type ProcurementExpiryCandidate={branch:string;store:string;serial:string;invoice_day:string;supplier_name:string|null;supplier_invoice_no:string|null;line_no:number;code:string;name:string;expiry:string|null;return_qty:number;buy_price:number|null;line_value:number|null};
export type ProcurementExpiryData={complete:true;day:string;month:string;today:string;horizon_end:string;stale:boolean;summary:ProcurementExpirySummary[];rows:ProcurementExpiryRow[];returns:ProcurementExpiryReturn[];unclassified_invoice_returns:ProcurementExpiryCandidate[];recovery_verified:false};

export async function loadProcurementExpiryControl(day:string,branch:string):Promise<ProcurementExpiryData>{
 const {data,error}=await supabase.rpc('dawaa_inventory_expiry_control_v1',{p_expected_day:day,p_branch:branch||null});
 if(error||!data||data.complete!==true||data.day!==day||!Array.isArray(data.rows)||!Array.isArray(data.summary)||!Array.isArray(data.returns)||!Array.isArray(data.unclassified_invoice_returns)||typeof data.horizon_end!=='string') throw new Error(error?.message||'ملف الرصيد بالتشغيلات غير متاح أو غير مطابق؛ ارفع أحدث ملف.');
 return data as ProcurementExpiryData;
}
export async function listProcurementDailyReturns(branch:string,status:string,search:string,limit:number,offset:number):Promise<ProcurementDailyReturnsData>{
 const {data,error}=await supabase.rpc('list_procurement_daily_returns_v1',{p_branch:branch||null,p_status:status,p_search:searchText(search),p_limit:limit,p_offset:offset});
 if(error||data?.complete!==true||!Array.isArray(data.rows)||!Number.isInteger(data.total)||!data.summary) throw new Error(error?.message||'تعذر تحميل سجل مرتجعات التوريد اليومية.');
 return data as ProcurementDailyReturnsData;
}
export async function recordProcurementDailyReturn(input:{branch:string;source_kind:ProcurementDailyReturnSource;source_name:string;document_reference:string;occurred_on:string;issue_kind:ProcurementDailyReturnIssue;expected_code:string|null;expected_name:string;expected_quantity:number;received_code:string|null;received_name:string;received_quantity:number;unit_cost:number;note:string}){
 const {data,error}=await supabase.rpc('record_procurement_daily_return_v1',{p_branch:input.branch,p_source_kind:input.source_kind,p_source_name:input.source_name,p_document_reference:input.document_reference,p_day:input.occurred_on,p_issue_kind:input.issue_kind,p_expected_code:input.expected_code,p_expected_name:input.expected_name,p_expected_quantity:input.expected_quantity,p_received_code:input.received_code,p_received_name:input.received_name,p_received_quantity:input.received_quantity,p_unit_cost:input.unit_cost,p_note:input.note});
 if(error||data?.saved!==true) throw new Error(error?.message||'لم يؤكد النظام حفظ مرتجع التوريد اليومي.');
 return data as {saved:true;id:string};
}
export async function updateProcurementDailyReturn(id:string,status:ProcurementDailyReturnStatus,reference:string,note:string){
 const {data,error}=await supabase.rpc('update_procurement_daily_return_v1',{p_id:id,p_status:status,p_reference:reference||null,p_note:note});
 if(error||data?.saved!==true) throw new Error(error?.message||'لم يؤكد النظام حفظ إجراء المرتجع.');
 return data as {saved:true};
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
  expiry_date: string | null;
  reviewed_qty: number | null;
  review_result: string | null;
  counted_at: string | null;
  reviewed_at: string | null;
};

export async function procurementCountItems(sessionId: string, page: number) {
  const { data, error } = await supabase.rpc('procurement_count_items_v1', {
    p_session_id: sessionId, p_offset: page * 100, p_limit: 100,
  });
  if (error || !Array.isArray(data?.rows) || !Number.isInteger(data?.count))
    throw new Error('تعذر تحميل صفحة أصناف جلسة الجرد. أعد المحاولة.');
  return data as { rows: ProcurementCountItem[]; count: number };
}
