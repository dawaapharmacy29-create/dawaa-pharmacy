import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, PackageSearch } from 'lucide-react';
import { Panel } from '@/components/dashboard/DashboardPrimitives';
import { displayNumber as n, egp } from '@/lib/purchaseReview/workspace';
import {
  procurementCountItems, procurementCountSessions, procurementStockoutLines,
  type ProcurementCountItem, type ProcurementCountSession, type ProcurementStockoutLine,
} from '@/lib/purchaseReview/workspaceApi';

const todayCairo = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
const qty = (value: number | null | undefined) => value == null ? '—' : n(value);
const STATUS_LABELS: Record<string, string> = {
  open: 'مفتوح',
  pending: 'قيد المتابعة',
  planned: 'مخطط',
  counting: 'جارٍ الجرد',
  submitted: 'مرفوع للمراجعة',
  reviewed: 'تمت المراجعة',
  closed: 'مغلق',
};
const statusLabel = (value: string | null) => STATUS_LABELS[value || ''] || value || 'غير محدد';

type SharedProps = { account: string; branch: string; rev: number };

function StockoutLine({ row }: { row: ProcurementStockoutLine }) {
  const productLabel = row.product_name || row.product_code
    ? `${row.product_name || 'صنف بدون اسم'}${row.product_code ? ` · كود ${row.product_code}` : ''}`
    : 'الفاتورة مسجلة دون تفاصيل أصناف متاحة';
  return <details className="group rounded-xl border border-[var(--dawaa-theme-border)] p-3">
    <summary className="cursor-pointer list-none">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-black">{productLabel}</p>
          <p className="dawaa-caption mt-1 text-xs">{row.day} · {row.branch} · فاتورة {row.invoice_number || '—'}</p>
        </div>
        <div className="text-left text-sm">
          <b>{qty(row.quantity)} وحدة</b>
          <p className="dawaa-caption">{row.line_amount == null ? 'قيمة البند غير متاحة' : egp(row.line_amount)}</p>
        </div>
      </div>
    </summary>
    <dl className="mt-3 grid gap-2 border-t border-[var(--dawaa-theme-border)] pt-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
      {!row.product_name && !row.product_code ? <div className="sm:col-span-2 lg:col-span-3 rounded-lg bg-[var(--dawaa-theme-soft)] p-2">لا توجد تفاصيل أصناف مرتبطة بهذه الفاتورة، ولم نربط صنفًا من فرع آخر.</div> : null}
      <div><dt className="dawaa-caption">الموظف المسجل على الفاتورة</dt><dd className="mt-1 font-bold">{row.seller_name || '—'}</dd></div>
      <div><dt className="dawaa-caption">سعر الوحدة</dt><dd className="mt-1 font-bold">{row.unit_price == null ? '—' : egp(row.unit_price)}</dd></div>
      <div><dt className="dawaa-caption">الرصيد في آخر ملف مخزون ({row.stock_day || 'غير متاح'})</dt><dd className="mt-1 font-bold">الفرع {qty(row.branch_stock)} · المخزن {qty(row.warehouse_stock)}</dd></div>
      <div className="sm:col-span-2 lg:col-span-3">
        <dt className="dawaa-caption">مؤشرات النقص المرتبطة</dt>
        <dd className="mt-1 font-bold">
          {row.shortage_status
            ? `بلاغ نواقص مسجل · الحالة: ${statusLabel(row.shortage_status)} · الرصيد المسجل ${qty(row.shortage_current_qty)} · الحد الأدنى ${qty(row.shortage_min_qty)} · المطلوب ${qty(row.shortage_requested_qty)}`
            : 'لا يوجد بلاغ نواقص مطابق للصنف في السجل المتاح. كود العجز وحده لا يوضح سبب التسجيل.'}
        </dd>
      </div>
    </dl>
  </details>;
}

export function ProcurementStockoutReview({ account, branch, rev }: SharedProps) {
  const end = todayCairo();
  const [from, setFrom] = useState(() => end.slice(0, 7) + '-01');
  const [to, setTo] = useState(end);
  const [page, setPage] = useState(0);
  const valid = !!from && !!to && from <= to && to <= end;
  const result = useQuery({
    queryKey: ['procurement-code5', account, branch, from, to, page, rev],
    queryFn: () => procurementStockoutLines(from, to, branch, page),
    enabled: valid,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  return <div className="space-y-4">
    <Panel className="space-y-3 p-4">
      <div className="flex items-start gap-3">
        <div className="dawaa-icon-tile p-2"><PackageSearch size={20}/></div>
        <div><h2 className="dawaa-title text-lg">متابعة الأصناف المسجلة على كود عجز رصيد</h2>
          <p className="dawaa-caption text-sm">يعرض بنود الفواتير بكود ٥ ويطابقها مع بلاغات النواقص ورصيد آخر ملف مخزون عند توفرهما.</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs font-bold">من تاريخ<input className="input-field mt-1" type="date" max={end} value={from} onChange={e=>{setFrom(e.target.value);setPage(0);}}/></label>
        <label className="text-xs font-bold">إلى تاريخ<input className="input-field mt-1" type="date" max={end} value={to} onChange={e=>{setTo(e.target.value);setPage(0);}}/></label>
      </div>
      {!valid ? <p role="alert" className="text-sm">راجع نطاق التاريخ؛ تاريخ النهاية لا يسبق البداية ولا يتجاوز اليوم.</p> : null}
      {result.error ? <p role="alert" className="text-sm">{result.error.message}</p> : null}
      {valid && result.isPending ? <p role="status">جارٍ تحميل بنود العجز…</p> : null}
      {valid && result.data ? <>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="dawaa-theme-surface rounded-xl p-3"><p className="dawaa-caption text-xs">الفواتير</p><b>{n(result.data.invoice_count)}</b></div>
          <div className="dawaa-theme-surface rounded-xl p-3"><p className="dawaa-caption text-xs">بنود الأصناف</p><b>{n(result.data.line_count)}</b></div>
          <div className="dawaa-theme-surface rounded-xl p-3"><p className="dawaa-caption text-xs">قيمة البنود المعروفة</p><b>{egp(result.data.total)}</b></div>
        </div>
        {result.data.count === 0 ? <p className="dawaa-caption text-sm">لا توجد فواتير مسجلة بكود عجز رصيد في الفترة والفرع المحددين.</p> :
          <div className="space-y-2">{result.data.rows.map((row,i)=><StockoutLine key={row.invoice_id+':'+(row.product_code||row.product_name||'')+':'+i} row={row}/>)}</div>}
        {result.data.count > 50 ? <div className="flex items-center justify-between text-xs">
          <b>{n(page*50+1)}–{n(Math.min((page+1)*50,result.data.count))} من {n(result.data.count)}</b>
          <div className="flex gap-2"><button className="btn-secondary" disabled={!page} onClick={()=>setPage(page-1)}>السابق</button><button className="btn-secondary" disabled={(page+1)*50>=result.data.count} onClick={()=>setPage(page+1)}>التالي</button></div>
        </div> : null}
      </> : null}
    </Panel>
  </div>;
}

function CountItem({ item }: { item: ProcurementCountItem }) {
  return <div className="rounded-lg border border-[var(--dawaa-theme-border)] p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><b>{item.item_name || 'صنف بدون اسم'}{item.product_code ? ` · ${item.product_code}` : ''}</b>
        <p className="dawaa-caption mt-1 text-xs">العدد المتوقع {qty(item.expected_qty)} · المعدود {qty(item.actual_qty)} · الفرق {qty(item.difference)}</p>
      </div>
      <span className="dawaa-badge dawaa-badge--info text-xs">{item.review_result || (item.actual_qty == null ? 'لم يُسجل العد' : 'بانتظار المراجعة')}</span>
    </div>
    {item.reason || item.action || item.expiry_date ? <div className="mt-2 grid gap-2 border-t border-[var(--dawaa-theme-border)] pt-2 text-xs sm:grid-cols-2">
      {item.reason ? <p><span className="dawaa-caption">السبب: </span>{item.reason}</p> : null}
      {item.action ? <p><span className="dawaa-caption">الإجراء: </span>{item.action}</p> : null}
      {item.expiry_date ? <p><span className="dawaa-caption">الصلاحية: </span>{item.expiry_date}</p> : null}
    </div> : null}
  </div>;
}

function CountSessionCard({ account, session }: { account: string; session: ProcurementCountSession }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const detail = useQuery({
    queryKey: ['procurement-count-items', account, session.id, page],
    queryFn: () => procurementCountItems(session.id,page),
    enabled: open,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  return <details className="rounded-xl border border-[var(--dawaa-theme-border)]" onToggle={e=>setOpen((e.currentTarget as HTMLDetailsElement).open)}>
    <summary className="cursor-pointer list-none p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><b>{session.title || 'جلسة جرد'} · {session.branch}</b><p className="dawaa-caption mt-1 text-xs">{session.week_start || session.due_date || session.created_at.slice(0,10)} · {statusLabel(session.status)}</p></div>
        <span className="text-xs font-bold">{n(session.item_count)} صنف · {n(session.difference_count)} فروق</span>
      </div>
    </summary>
    <div className="space-y-2 border-t border-[var(--dawaa-theme-border)] p-3">
      <p className="dawaa-caption text-xs">المسؤول عن الجرد: {session.responsible_staff_name || 'غير محدد'} · تم عد {n(session.counted_count)} من {n(session.item_count)} صنف{session.submitted_at ? ` · رفع ${session.submitted_at.slice(0,10)}` : ''}</p>
      {session.item_count === 0 ? <p className="dawaa-caption rounded-lg bg-[var(--dawaa-theme-soft)] p-3 text-sm">الجلسة مسجلة، لكن لم تُسجل أصناف معدودة فيها حتى الآن.</p> :
        detail.error ? <p role="alert">{detail.error.message}</p> : detail.isPending ? <p>جارٍ تحميل تفاصيل الجرد…</p> :
        <div className="space-y-2">{detail.data?.rows.map(item=><CountItem key={item.id} item={item}/>)}</div>}
      {detail.data && detail.data.count>100 ? <div className="flex items-center justify-between text-xs"><b>{n(page*100+1)}–{n(Math.min((page+1)*100,detail.data.count))} من {n(detail.data.count)}</b><div className="flex gap-2"><button className="btn-secondary" disabled={!page} onClick={e=>{e.preventDefault();setPage(page-1);}}>السابق</button><button className="btn-secondary" disabled={(page+1)*100>=detail.data.count} onClick={e=>{e.preventDefault();setPage(page+1);}}>التالي</button></div></div> : null}
    </div>
  </details>;
}

export function ProcurementCountReview({ account, branch, rev }: SharedProps) {
  const [page,setPage] = useState(0);
  const result = useQuery({
    queryKey: ['procurement-count-sessions',account,branch,page,rev],
    queryFn: () => procurementCountSessions(branch,page),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  return <Panel className="space-y-3 p-4">
    <div className="flex items-start gap-3">
      <div className="dawaa-icon-tile p-2"><ClipboardList size={20}/></div>
      <div><h2 className="dawaa-title text-lg">متابعة الأصناف التي تم جردها</h2>
        <p className="dawaa-caption text-sm">قراءة فقط لخطط الجرد ونتائج الأصناف والفروق والأسباب والإجراءات المسجلة.</p>
      </div>
    </div>
    {result.error ? <p role="alert">{result.error.message}</p> : result.isPending ? <p role="status">جارٍ تحميل سجل الجرد…</p> :
      !result.data?.count ? <p className="dawaa-caption">لا توجد جلسات جرد مسجلة للفرع أو الفروع المحددة.</p> :
      <div className="space-y-2">{result.data.rows.map(session=><CountSessionCard key={session.id} account={account} session={session}/>)}</div>}
    {result.data && result.data.count>50 ? <div className="flex items-center justify-between text-xs"><b>{n(page*50+1)}–{n(Math.min((page+1)*50,result.data.count))} من {n(result.data.count)}</b><div className="flex gap-2"><button className="btn-secondary" disabled={!page} onClick={()=>setPage(page-1)}>السابق</button><button className="btn-secondary" disabled={(page+1)*50>=result.data.count} onClick={()=>setPage(page+1)}>التالي</button></div></div> : null}
  </Panel>;
}
