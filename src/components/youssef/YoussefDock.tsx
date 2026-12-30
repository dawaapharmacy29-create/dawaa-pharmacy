import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  canAccessAccountRoute,
  getRoutePermissions,
  normalizeRole,
} from '@/lib/core/permissionSystem';
import { useAuth } from '@/hooks/useAuth';
const Assistant = lazy(() => import('@/pages/YoussefWorkspace'));
// Only fixed page labels and prompts. Never read underlying page content or URL parameters.
const pages: Record<string, [string, string]> = {
  '/reports': ['المبيعات', 'قارن مبيعات الفرعين الشهر ده'],
  '/consolidated-reports': ['التقارير المجمعة', 'مراجعتي اليومية'],
  '/purchase-review': ['مراجعة المشتريات', 'راجعلي مشتريات امبارح'],
  '/purchases': ['المشتريات', 'مشتريات الشهر ده'],
  '/supplier-accounts': ['الموردين', 'علينا كام للموردين؟'],
  '/purchase-cycle-report': ['دورة المشتريات', 'مشتريات الشهر ده'],
  '/inventory-stock': ['المخزون', 'هاتلي الأصناف اللي ما اتباعتش من 60 يوم'],
  '/stock-liberation': ['الرواكد', 'هاتلي الأصناف اللي ما اتباعتش من 60 يوم'],
  '/held-invoices': ['الفواتير المعلقة', 'الفواتير المعلقة أكتر من 24 ساعة بدون ملاحظة'],
  '/attendance-report': ['الحضور', 'مين اتأخر النهارده؟'],
  '/customer-requests': ['طلبات العملاء', 'طلبات العملاء'],
  '/inventory-counts': ['الجرد', 'نتيجة الجرد'],
  '/delivery': ['الدليفري', 'الدليفري امبارح'],
  '/stories': ['الاستوريز', 'استوريز النهارده'],
  '/dr-wael-fingerprints': ['الرواتب', 'كام ساعة أوفر تايم معتمدة؟'],
};
function Drawer({ context, close }: { context: [string, string]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label="يوسف"
      dir="rtl"
      onCancel={close}
      className="fixed inset-y-0 right-0 m-0 h-dvh max-h-none w-full max-w-xl overflow-y-auto bg-[var(--dawaa-theme-soft)] p-2 text-[var(--dawaa-theme-text)] backdrop:bg-slate-900/40"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between rounded-xl bg-[var(--dawaa-theme-surface)] p-3">
        <strong>يوسف · {context[0]}</strong>
        <button className="rounded-lg border px-3 py-1" type="button" onClick={close}>
          إغلاق
        </button>
      </div>
      <Suspense fallback={<p>بفتح يوسف…</p>}>
        <Assistant pagePrompt={context[1]} />
      </Suspense>
    </dialog>
  );
}
export default function YoussefDock({ path }: { path: string }) {
  const { user, checkPermission } = useAuth();
  const [open, setOpen] = useState(false);
  const context = pages[path];
  if (
    !context ||
    !user?.id ||
    normalizeRole(user.role) !== 'general_manager' ||
    !checkPermission('view_executive_dashboard') ||
    !canAccessAccountRoute('/youssef', user.id) ||
    !canAccessAccountRoute(path, user.id) ||
    !getRoutePermissions(path)?.some((p) => checkPermission(p))
  )
    return null;
  return (
    <>
      <button
        className="dawaa-button dawaa-button--secondary rounded-full px-3 py-1 text-xs"
        type="button"
        onClick={() => setOpen(true)}
      >
        اسأل يوسف عن {context[0]}
      </button>
      {open && <Drawer context={context} close={() => setOpen(false)} />}
    </>
  );
}
