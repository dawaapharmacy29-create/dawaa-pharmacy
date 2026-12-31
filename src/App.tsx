import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { isIOSWebKit } from '@/lib/mobileSafariCompat';
import { Toaster } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { canAccessAccountRoute, canAccessHRRoute, getRoleLandingPath, getRoutePermissions, normalizeRole, singleAccountRoute } from '@/lib/core/permissionSystem';
import Layout from '@/components/layout/Layout';
import PWABanner from '@/components/features/PWABanner';
import { isDoctorRole, isManagerRole } from '@/lib/security/userDataScope';
import AppRecoveryScreen from '@/components/system/AppRecoveryScreen';
import { diagnosticsUrl, logRuntimeError, loginRecoveryUrl, recoverFromStaleChunkOnce } from '@/lib/appRecovery';
import PageSafetyBoundary from '@/components/system/PageSafetyBoundary';
import AppHealthBanner from '@/components/system/AppHealthBanner';
import DeploymentWatcher from '@/components/system/DeploymentWatcher';
import ExecutiveDashboardRoute from '@/pages/ExecutiveDashboardRoute';
import { rememberHomePath } from '@/lib/navigation/homePath';
import { LEAD_PAGES_PATH, leadPagesStarted } from '@/lib/customerServiceTasks/leadStart';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

const Login = lazy(() => import('@/pages/Login'));
const youssefPages = {
  manager: () => import('@/pages/YoussefWorkspace'),
  lead: () => import('@/pages/YoussefCustomerService'),
};
const YoussefWorkspace = lazy(youssefPages.manager);
const YoussefCustomerService = lazy(youssefPages.lead);
// الكود بينزل مع فتح التطبيق بدل ما يستنى تسجيل الدخول. ده تحميل بدري بس، والصلاحية بتتفحص زي ما هي.
const YOUSSEF_PAGE = 'dawaa_youssef_page';
if (window.location.pathname.startsWith('/youssef')) {
  try {
    const last = window.localStorage.getItem(YOUSSEF_PAGE);
    if (last === 'manager' || last === 'lead') void youssefPages[last]().catch(() => {});
  } catch {
    /* التخزين مقفول: الصفحة بتتحمّل بالطريقة العادية */
  }
}
const BranchComparison = lazy(() => import('@/pages/BranchComparison'));
const EvaluationRules2027 = lazy(() => import('@/pages/EvaluationRules2027'));
const EvaluationLab = lazy(() => import('@/pages/EvaluationLab'));
const WeeklyReviews = lazy(() => import('@/pages/WeeklyReviews'));
const CustomerServiceReport = lazy(() => import('@/pages/CustomerServiceReport'));
const CustomerServiceTasks = lazy(() => import('@/pages/CustomerServiceTasks'));
const HeldInvoices = lazy(() => import('@/pages/HeldInvoices'));
const QuarterlyIncentives2027 = lazy(() => import('@/pages/QuarterlyIncentives2027'));
const OperationsCenter2027 = lazy(() => import('@/pages/OperationsCenter2027'));
const DataHealthCenter = lazy(() => import('@/pages/DataHealthCenter'));
const Customers = lazy(() => import('@/pages/Customers'));
const Customer360 = lazy(() => import('@/pages/Customer360'));
const CustomerImport = lazy(() => import('@/pages/CustomerImport'));
const CustomerService = lazy(() => import('@/pages/SmartCustomerService'));
const CustomerRequests = lazy(() => import('@/pages/CustomerRequests'));
const OwnerReviewPages = lazy(() => import('@/pages/OwnerReviewPages'));
const CustomerServiceLead = lazy(() => import('@/pages/CustomerServiceLead'));
const CustomerDataReview = lazy(() => import('@/pages/CustomerDataReview'));
const CustomerCashback = lazy(() => import('@/pages/CustomerCashback'));
const CustomerPointsLedger = lazy(() => import('@/pages/CustomerPointsLedger'));
const WelcomeMessages = lazy(() => import('@/pages/WelcomeMessages'));
const CustomerCoding = lazy(() => import('@/pages/CustomerCoding'));
const QuickReplies = lazy(() => import('@/pages/QuickReplies'));
const StaffDailyChecklist = lazy(() => import('@/pages/StaffDailyChecklist'));
const AssistantOperationalLog = lazy(() => import('@/pages/AssistantOperationalLog'));
const AssistantOperationalBonus = lazy(() => import('@/pages/AssistantOperationalBonus'));
const PharmacyZoneTasks = lazy(() => import('@/pages/PharmacyZoneTasks'));
const PurchaseCycleReport = lazy(() => import('@/pages/PurchaseCycleReport'));
const ProcurementWorkspace = lazy(() => import('@/pages/ProcurementWorkspace'));
const PurchaseReview = lazy(() => import('@/pages/PurchaseReview'));
const PurchaseProblems = lazy(() => import('@/pages/PurchaseProblems'));
const UncodedInvoicesAnalysis = lazy(() => import('@/pages/UncodedInvoicesAnalysis'));
const InventoryStock = lazy(() => import('@/pages/InventoryStock'));
const StockLiberation = lazy(() => import('@/pages/StockLiberation'));
const BranchChecklistReview = lazy(() => import('@/pages/BranchChecklistReview'));
const DoctorCompetition = lazy(() => import('@/pages/DoctorCompetition'));
const Team = lazy(() => import('@/pages/Team'));
const Schedule = lazy(() => import('@/pages/Schedule'));
const Points = lazy(() => import('@/pages/Points'));
const Delivery = lazy(() => import('@/pages/Delivery'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const Invoices = lazy(() => import('@/pages/Invoices'));
const InternalCodesSales = lazy(() => import('@/pages/InternalCodesSales'));
const ActivityLog = lazy(() => import('@/pages/ActivityLog'));
const Reviews = lazy(() => import('@/pages/ReviewsEnhanced'));
const SalesIntelligenceQA = lazy(() => import('@/pages/SalesIntelligenceQA'));
const SalesIntelligenceQACaseDetail = lazy(() => import('@/pages/SalesIntelligenceQACaseDetail'));
const WhatsAppSmartFolderWatcher = lazy(() => import('@/pages/WhatsAppSmartFolderWatcher'));
const ShiftNotes = lazy(() => import('@/pages/ShiftNotes'));
const StaffDetail = lazy(() => import('@/pages/StaffDetail'));
const StaffMonthlyEvaluation = lazy(() => import('@/pages/StaffMonthlyEvaluation'));
const MonthlyIncentiveReport = lazy(() => import('@/pages/MonthlyIncentiveReport'));
const TimeOff = lazy(() => import('@/pages/TimeOff'));
const MyAttendance = lazy(() => import('@/pages/MyAttendance'));
const DoctorDashboard = lazy(() => import('@/pages/DoctorDashboardEnhanced'));
const IncentiveMedicines = lazy(() => import('@/pages/IncentiveMedicines'));
const StaffAccounts = lazy(() => import('@/pages/StaffAccounts'));
const StaffDuplicateAudit = lazy(() => import('@/pages/StaffDuplicateAudit'));
const PenaltyIncentiveManagement = lazy(() => import('@/pages/PenaltyIncentiveManagement'));
const DoctorPerformancePillars = lazy(() => import('@/pages/DoctorPerformancePillars'));
const DailyManagerChecklist = lazy(() => import('@/pages/DailyManagerChecklist'));
const CustomerMonthlyPerformance = lazy(() => import('@/pages/CustomerMonthlyPerformance'));
const StaffDashboard = lazy(() => import('@/pages/StaffDashboard'));
const CustomerServiceManagerDashboard = lazy(
  () => import('@/pages/CustomerServiceManagerDashboard')
);
const RolesPermissions = lazy(() => import('@/pages/RolesPermissions'));
const InventoryCounts = lazy(() => import('@/pages/InventoryCounts'));
const Shortages = lazy(() => import('@/pages/Shortages'));
const ShiftHandovers = lazy(() => import('@/pages/ShiftHandovers'));
const BranchShift = lazy(() => import('@/pages/BranchShift'));
const ConsolidatedReports = lazy(() => import('@/pages/ConsolidatedReports'));
const DrWaelFingerprints = lazy(() => import('@/pages/DrWaelFingerprints'));
const WhatsappAnalytics = lazy(() => import('@/pages/WhatsappAnalytics'));
const NotFound = lazy(() => import('@/pages/NotFound'));
const RetiredSurfacePage = lazy(() => import('@/components/system/RetiredSurfacePage'));
const AttendanceReport = lazy(() => import('@/pages/AttendanceReport'));
const LoyaltyTiers = lazy(() => import('@/pages/LoyaltyTiers'));
const DailyCommand = lazy(() => import('@/pages/DailyCommand'));
const DailyTarget = lazy(() => import('@/pages/DailyTarget'));
const EmployeeOperatingSystem = lazy(() => import('@/pages/EmployeeOperatingSystem'));
const HRWorkforceCenter = lazy(() => import('@/pages/HRWorkforceCenter'));
const HRStaffMilestones = lazy(() => import('@/pages/HRStaffMilestones'));
const HRDataQuality = lazy(() => import('@/pages/HRDataQuality'));
const HRReportsHub = lazy(() => import('@/pages/HRReportsHub'));
const HRSettings = lazy(() => import('@/pages/HRSettings'));
const ReportsCenter = lazy(() => import('@/pages/ReportsCenter'));
const MonthlyPerformanceReport360 = lazy(() => import('@/pages/MonthlyPerformanceReport360'));
const Diagnostics = lazy(() => import('@/pages/Diagnostics'));
const CampaignStories = lazy(() => import('@/pages/CampaignStories'));

function PageLoadingFallback({ pageName }: { pageName: string }) {
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    const timerId = window.setTimeout(() => setIsSlow(true), 8000);
    return () => window.clearTimeout(timerId);
  }, []);

  if (isSlow) {
    return (
      <div className="dawaa-card dawaa-card--raised p-6 text-center" dir="rtl">
        <div className="dawaa-icon-tile mx-auto text-2xl">⚠️</div>
        <h2 className="dawaa-title mt-3 text-xl">تعذر تحميل {pageName}</h2>
        <p className="dawaa-body mx-auto mt-2 max-w-2xl text-sm leading-7">
          استغرق تحميل هذه الصفحة أكثر من المعتاد. التطبيق ما زال يعمل، ويمكنك فتح التشخيص أو تسجيل
          الدخول من جديد.
        </p>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            onClick={() => window.location.reload()}
            className="dawaa-button dawaa-button--primary px-5 py-3 text-sm font-black"
          >
            إعادة المحاولة
          </button>
          <a
            href={diagnosticsUrl('route_slow_loading')}
            className="dawaa-button dawaa-button--secondary px-5 py-3 text-sm font-black"
          >
            فتح التشخيص
          </a>
          <a
            href={loginRecoveryUrl('route_slow_loading')}
            className="dawaa-button dawaa-button--ghost px-5 py-3 text-sm font-black"
          >
            تسجيل الدخول
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="dawaa-card dawaa-card--soft p-6" dir="rtl">
      <div className="flex items-center gap-3">
        <div className="h-6 w-6 animate-spin rounded-full border-4 border-[var(--dawaa-theme-border)] border-t-[var(--dawaa-theme-primary)]" />
        <div className="dawaa-body text-sm font-black">جاري تحميل {pageName}...</div>
      </div>
      <div className="mt-5 grid gap-3 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div
            key={index}
            className="h-24 animate-pulse rounded-2xl bg-[var(--dawaa-theme-soft)]"
          />
        ))}
      </div>
    </div>
  );
}

function routeSuspense(component: ReactNode, pageName: string) {
  return (
    <PageSafetyBoundary pageName={pageName}>
      <Suspense fallback={<PageLoadingFallback pageName={pageName} />}>{component}</Suspense>
    </PageSafetyBoundary>
  );
}

function ProtectedRoute({ children, permission }: { children: ReactNode; permission?: string }) {
  const { user, loading, checkPermission } = useAuth();
  const location = useLocation();
  const effectivePermissions = permission || getRoutePermissions(location.pathname);
  if (loading) return <PageLoadingFallback pageName="بيانات الدخول" />;
  if (!user) return <Navigate to="/login" replace />;
  const onlyPath = singleAccountRoute(user.id);
  if (onlyPath && location.pathname !== onlyPath)
    return <Navigate to={rememberHomePath(onlyPath)} replace />;
  // كل الأدوار بترجع لـ "/" تلقائيًا بعد تسجيل الدخول، ولوحة القيادة التنفيذية اللي
  // بتتحمل هناك (ExecutiveDashboard2027) كانت بترفض الأدوار غير التنفيذية وترجّعهم
  // لصفحتهم الصح، لكن ده كان بيحصل جوه الصفحة نفسها بعد ما تتحمّل (useEffect)، يعني
  // الصفحة كانت بتفتح فعليًا وتبدأ تجيب بيانات المبيعات/الفروع الحساسة للحظة قبل
  // ما ترجّع المستخدم. التوجيه هنا بيحصل قبل ما الصفحة تتحمل خالص، فمفيش أي بيانات
  // تنفيذية بتتجاب أصلًا لدور مش مسموح له بيها.
  if (location.pathname === '/') {
    if (isDoctorRole(user) && !checkPermission('view_executive_dashboard')) {
      // مسئولة خدمة العملاء (صيدلانية) بتفتح على التشيك ليست بتاعتها، مش لوحة الدكتور.
      if (checkPermission('customer_service_daily_tasks_manage'))
        return <Navigate to={rememberHomePath(leadPagesStarted() ? LEAD_PAGES_PATH : '/customer-service-tasks')} replace />;
      return <Navigate to={rememberHomePath('/doctor-dashboard')} replace />;
    }
    const canViewExecutive =
      isManagerRole(user) ||
      checkPermission('view_executive_dashboard') ||
      checkPermission('view_branch_dashboard');
    if (!isDoctorRole(user) && !canViewExecutive) {
      const landingPath = getRoleLandingPath(user.role);
      if (landingPath) return <Navigate to={rememberHomePath(landingPath)} replace />;
    }
    // اللي بيفضل على «/» دي رئيسيته.
    rememberHomePath('/');
  }
  if (
    !canAccessHRRoute(location.pathname, user.role) ||
    !canAccessAccountRoute(location.pathname, user.id) ||
    (effectivePermissions &&
      (Array.isArray(effectivePermissions)
        ? !effectivePermissions.some((item) => checkPermission(item))
        : !checkPermission(effectivePermissions)))
  ) {
    return (
      <Layout>
        <div className="dawaa-card dawaa-card--soft dawaa-body py-16 text-center" dir="rtl">
          ليس لديك صلاحية للوصول إلى هذه الصفحة.
        </div>
      </Layout>
    );
  }
  return <Layout>{children}</Layout>;
}

// Retired alias paths keep old bookmarks and notification links working by forwarding to the
// single canonical route (query string and hash preserved), so each page has one URL.
function CompatibilityRedirect({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}${location.hash}`} replace />;
}

function AdminRoute({ children, permission }: { children: ReactNode; permission?: string }) {
  const { isAdmin, checkPermission } = useAuth();
  if (!isAdmin && (!permission || !checkPermission(permission)))
    return (
      <div className="dawaa-card dawaa-card--soft dawaa-body py-16 text-center" dir="rtl">
        ليس لديك صلاحية للوصول إلى هذه الصفحة.
      </div>
    );
  return <>{children}</>;
}

// The review pages open for the general manager alone: not executive or branches managers, whatever permissions
// their accounts hold. The check runs before the page code loads.
function GeneralManagerRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (normalizeRole(user?.role) !== 'general_manager')
    return (
      <div className="dawaa-card dawaa-card--soft dawaa-body py-16 text-center" dir="rtl">
        ليس لديك صلاحية للوصول إلى هذه الصفحة.
      </div>
    );
  return <>{children}</>;
}

// صفحتين منفصلتين: كود صفحة المدير وتقاريره مابيتحمّلش أصلًا عند مسئولة خدمة العملاء.
function YoussefRoute() {
  const { user, checkPermission } = useAuth();
  const manager = normalizeRole(user?.role) === 'general_manager';
  const lead = !manager && checkPermission('customer_service_daily_tasks_manage');
  useEffect(() => {
    if (!manager && !lead) return;
    try {
      window.localStorage.setItem(YOUSSEF_PAGE, manager ? 'manager' : 'lead');
    } catch {
      /* مش مهم: ده تسريع بس */
    }
  }, [manager, lead]);
  if (lead) return routeSuspense(<YoussefCustomerService />, 'يوسف');
  return <GeneralManagerRoute>{routeSuspense(<YoussefWorkspace />, 'يوسف')}</GeneralManagerRoute>;
}

function isStaleChunkError(error: Error | undefined) {
  const message = String(error?.message || '');
  return /Failed to fetch dynamically imported module|Loading chunk|dynamically imported module|error loading dynamically imported module/i.test(
    message
  );
}

type ErrorBoundaryState = {
  hasError: boolean;
  message?: string;
  isIOS?: boolean;
  recovering?: boolean;
};
class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, isIOS: false, recovering: false };
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'unknown error', isIOS: isIOSWebKit() };
  }
  componentDidCatch(error: Error, info: unknown) {
    console.error('App error boundary caught error:', error, info);
    logRuntimeError('App error boundary caught error', error);
    // بعد نشر جديد على Vercel، الملف ممكن يرجع 404 لحظة التبديل، والـ 404 ده بيتخزن في كاش
    // المتصفح سنة (هيدر immutable على /assets). recoverFromStaleChunkOnce بيطلب الملفات اللي
    // فشلت من غير كاش وبعدين يحدّث الصفحة مرة واحدة. لو فشلت تاني في نفس الدقيقة تظهر شاشة
    // الاسترجاع بدل ما الدايرة تفضل تلف على طول.
    if (isStaleChunkError(error)) {
      this.setState({ recovering: true });
      void recoverFromStaleChunkOnce('app', error)
        .then((attempted) => {
          if (!attempted) this.setState({ recovering: false });
        })
        .catch(() => this.setState({ recovering: false }));
    }
  }
  render() {
    if (this.state.recovering) {
      return (
        <main className="grid min-h-screen place-items-center dawaa-app-bg p-5" dir="rtl">
          <div className="text-center">
            <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-teal-400 border-t-transparent" />
            <p className="dawaa-muted text-sm font-bold">جاري تحديث التطبيق لأحدث نسخة…</p>
          </div>
        </main>
      );
    }
    if (this.state.hasError) return <AppRecoveryScreen reason="app_error_boundary" />;
    return this.props.children;
  }
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={routeSuspense(<Login />, 'تسجيل الدخول')} />
      <Route
        path="/youssef"
        element={
          <ProtectedRoute>
            <YoussefRoute />
          </ProtectedRoute>
        }
      />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <ExecutiveDashboardRoute />
          </ProtectedRoute>
        }
      />
      <Route path="/executive-2027" element={<CompatibilityRedirect to="/" />} />
      <Route
        path="/customer-service-dashboard"
        element={
          <ProtectedRoute>
            {routeSuspense(<CustomerServiceManagerDashboard />, 'لوحة مديرة خدمة العملاء')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/doctor-dashboard"
        element={
          <ProtectedRoute>{routeSuspense(<DoctorDashboard />, 'لوحة الدكتور')}</ProtectedRoute>
        }
      />
      <Route
        path="/branch-comparison"
        element={
          <ProtectedRoute>{routeSuspense(<BranchComparison />, 'مقارنة الفروع')}</ProtectedRoute>
        }
      />
      <Route
        path="/branch-inspection"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="متابعة ومرور الفروع"
                reason="آخر مرور اتسجل فيها كان 16/8/2026 (7 مرات كلهم)."
              />,
              'مرور مدير الفروع'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/evaluation-rules"
        element={
          <ProtectedRoute>{routeSuspense(<EvaluationRules2027 />, 'قواعد التقييم')}</ProtectedRoute>
        }
      />
      <Route
        path="/weekly-reviews"
        element={<ProtectedRoute>{routeSuspense(<WeeklyReviews />, 'المراجعات الأسبوعية')}</ProtectedRoute>}
      />
      <Route
        path="/customer-service-report"
        element={<ProtectedRoute>{routeSuspense(<CustomerServiceReport />, 'تقرير خدمة العملاء')}</ProtectedRoute>}
      />
      <Route
        path="/customer-service-lead"
        element={<ProtectedRoute>{routeSuspense(<CustomerServiceLead />, 'شغل خدمة العملاء')}</ProtectedRoute>}
      />
      <Route
        path="/customer-service-tasks"
        element={<ProtectedRoute>{routeSuspense(<CustomerServiceTasks />, 'مهام خدمة العملاء اليومية')}</ProtectedRoute>}
      />
      <Route
        path="/held-invoices"
        element={<ProtectedRoute>{routeSuspense(<HeldInvoices />, 'الفواتير المعلقة')}</ProtectedRoute>}
      />
      <Route
        path="/evaluation-lab"
        element={<ProtectedRoute>{routeSuspense(<EvaluationLab />, 'مختبر التقييم')}</ProtectedRoute>}
      />
      <Route
        path="/point-appeals"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="اعتراضات النقاط"
                reason="متسجلش فيها ولا اعتراض. النقاط الأسبوعية اتبدلت بالتقييم الشهري."
              />,
              'اعتراضات النقاط'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/performance-pillars"
        element={
          <ProtectedRoute>
            {routeSuspense(<DoctorPerformancePillars />, 'الدرجة المركّبة للأداء')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/doctor-quality-summary"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="ملخص أداء الدكاترة"
                reason="محدش فتحها في آخر أسبوع. جودة المحادثات بتتراجع من المراجعات الأسبوعية وتقييم المحادثات، والتقييم الرسمي في التقييم الشهري."
              />,
              'ملخص أداء الدكاترة'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/weekly-evaluation/:type"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="تقييم المديرين وفريق خدمة العملاء"
                reason="اتسجل فيها تقييمين بس من ساعة ما اتعملت، آخرهم في أغسطس. تقييم مديري الفروع بقى في المختبر، وتقييم الفريق في التقييم الشهري."
              />,
              'التقييم الأسبوعي'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/daily-manager-checklist"
        element={
          <ProtectedRoute>
            {routeSuspense(<DailyManagerChecklist />, 'المهام اليومية')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/customer-monthly-performance"
        element={
          <ProtectedRoute>
            {routeSuspense(<CustomerMonthlyPerformance />, 'أداء العملاء الشهري')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/quarterly-incentives"
        element={
          <ProtectedRoute>
            {routeSuspense(<QuarterlyIncentives2027 />, 'نظام وقواعد الحافز')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/operations-center"
        element={
          <ProtectedRoute>
            {routeSuspense(<OperationsCenter2027 />, 'مركز العمليات')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/data-health"
        element={
          <ProtectedRoute>{routeSuspense(<DataHealthCenter />, 'صحة البيانات')}</ProtectedRoute>
        }
      />
      <Route
        path="/customers"
        element={<ProtectedRoute>{routeSuspense(<Customers />, 'العملاء')}</ProtectedRoute>}
      />
      <Route
        path="/customers/:id"
        element={<ProtectedRoute>{routeSuspense(<Customer360 />, 'ملف العميل')}</ProtectedRoute>}
      />
      <Route
        path="/customer-360"
        element={<ProtectedRoute>{routeSuspense(<Customer360 />, 'ملف العميل')}</ProtectedRoute>}
      />
      <Route
        path="/customer-import"
        element={
          <ProtectedRoute>{routeSuspense(<CustomerImport />, 'استيراد العملاء')}</ProtectedRoute>
        }
      />
      <Route
        path="/customer-service"
        element={
          <ProtectedRoute>{routeSuspense(<CustomerService />, 'خدمة العملاء')}</ProtectedRoute>
        }
      />
      <Route path="/customer-service-classic" element={<CompatibilityRedirect to="/customer-service" />} />
      <Route path="/whatsapp-followup-requests" element={<CompatibilityRedirect to="/customer-service" />} />
      <Route path="/whatsapp-folder-watcher" element={<CompatibilityRedirect to="/whatsapp-smart-folder-watcher" />} />
      <Route path="/whatsapp-doctor-performance" element={<CompatibilityRedirect to="/whatsapp-analytics" />} />
      <Route path="/whatsapp-customer-history" element={<CompatibilityRedirect to="/customers" />} />
      <Route path="/whatsapp-lost-opportunities" element={<CompatibilityRedirect to="/whatsapp-analytics" />} />
      <Route path="/whatsapp-branch-comparison" element={<CompatibilityRedirect to="/whatsapp-analytics" />} />
      <Route
        path="/review-pages"
        element={
          <ProtectedRoute>
            <GeneralManagerRoute>{routeSuspense(<OwnerReviewPages />, 'صفحات للمراجعة')}</GeneralManagerRoute>
          </ProtectedRoute>
        }
      />
      <Route
        path="/review-pages/:slug"
        element={
          <ProtectedRoute>
            <GeneralManagerRoute>{routeSuspense(<OwnerReviewPages />, 'صفحات للمراجعة')}</GeneralManagerRoute>
          </ProtectedRoute>
        }
      />
      <Route
        path="/customer-requests"
        element={
          <ProtectedRoute>{routeSuspense(<CustomerRequests />, 'طلبات العملاء')}</ProtectedRoute>
        }
      />
      <Route
        path="/customer-incubation"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="حضانة العملاء"
                reason="آخر حالة اتسجلت فيها كانت في يونيو. الحضانة دلوقتي جوه مهام خدمة العملاء."
              />,
              'احتضان العملاء'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/customer-data-review"
        element={
          <ProtectedRoute>
            {routeSuspense(<CustomerDataReview />, 'مراجعة بيانات العملاء')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/crm"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="طلبات CRM"
                reason="متسجلش فيها ولا طلب. طلبات العملاء بتتسجل وتتابع من صفحة طلبات العملاء."
              />,
              'CRM'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/customer-cashback"
        element={
          <ProtectedRoute>{routeSuspense(<CustomerCashback />, 'كاش باك العملاء')}</ProtectedRoute>
        }
      />
      <Route
        path="/customer-service-credit"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="كريديت خدمة العملاء"
                reason="متسجلتش فيها ولا حركة كريديت. المسابقة والكريديت جوه مهام خدمة العملاء."
              />,
              'رصيد خدمة العملاء'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/customer-points-ledger"
        element={
          <ProtectedRoute>
            {routeSuspense(<CustomerPointsLedger />, 'سجل نقاط العملاء')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/welcome-messages"
        element={
          <ProtectedRoute>{routeSuspense(<WelcomeMessages />, 'رسائل الترحيب')}</ProtectedRoute>
        }
      />
      <Route
        path="/customer-welcome"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="ترحيب العملاء"
                reason="دي كانت نسخة قديمة من مهام الترحيب ومكانتش ظاهرة في أي منيو. العملاء الجدد ورسالة الترحيب بقوا في الشيت اليومي جوه مهام خدمة العملاء."
              />,
              'ترحيب العملاء'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/customer-coding"
        element={
          <ProtectedRoute>{routeSuspense(<CustomerCoding />, 'تكويد العملاء')}</ProtectedRoute>
        }
      />
      <Route
        path="/quick-replies"
        element={
          <ProtectedRoute>{routeSuspense(<QuickReplies />, 'الردود السريعة')}</ProtectedRoute>
        }
      />
      <Route
        path="/my-daily-checklist"
        element={
          <ProtectedRoute>
            {routeSuspense(<StaffDailyChecklist />, 'التشيك ليست اليومي')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/assistant-operational-log"
        element={
          <ProtectedRoute>
            {routeSuspense(<AssistantOperationalLog />, 'تسجيل عمليات المشتريات وخدمة العملاء')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/assistant-operational-bonus"
        element={
          <ProtectedRoute>
            {routeSuspense(<AssistantOperationalBonus />, 'مكافأة تميز مفاجئة')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/pharmacy-zone-tasks"
        element={
          <ProtectedRoute>
            {routeSuspense(<PharmacyZoneTasks />, 'الرص والجرد اليومي')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchase-invoice-accuracy"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="دقة إدخال فواتير المشتريات"
                reason="كانت بتراجع دقة إدخال فواتير Base44، والمزامنة دي اتقفلت."
              />,
              'دقة إدخال فواتير المشتريات'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchase-invoice-entry"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="إدخال فاتورة مشتريات"
                reason="مفيش ولا فاتورة اتسجلت منها. المشتريات بقت من شيت الإكسل في صفحة مراجعة المشتريات."
              />,
              'تسجيل فاتورة مشتريات'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchase-invoice-review"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="مراجعة فواتير المشتريات"
                reason="ولا فاتورة اتراجعت منها خالص. المراجعة بقت في صفحة مراجعة المشتريات."
              />,
              'مراجعة فواتير المشتريات'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchase-returns"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="مرتجعات المشتريات"
                reason="متسجلش فيها ولا مرتجع. المشتريات بتتراجع من صفحة مراجعة المشتريات."
              />,
              'مرتجعات المشتريات'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/inventory-stock"
        element={<ProtectedRoute>{routeSuspense(<InventoryStock />, 'رصيد المخازن')}</ProtectedRoute>}
      />
      <Route
        path="/stock-liberation"
        element={<ProtectedRoute>{routeSuspense(<StockLiberation />, 'تحرير المخزون')}</ProtectedRoute>}
      />
      <Route
        path="/uncoded-invoices"
        element={
          <ProtectedRoute>
            {routeSuspense(<UncodedInvoicesAnalysis />, 'الفواتير اللي مش متكودة')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/procurement"
        element={
          <ProtectedRoute>
            {routeSuspense(<ProcurementWorkspace />, 'متابعة المشتريات والموردين')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchase-review"
        element={
          <ProtectedRoute>
            {routeSuspense(<PurchaseReview />, 'مراجعة المشتريات')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchase-problems"
        element={
          <ProtectedRoute>
            {routeSuspense(<PurchaseProblems />, 'مشاكل المشتريات والتحويلات')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchase-cycle-report"
        element={
          <ProtectedRoute>
            {routeSuspense(<PurchaseCycleReport />, 'تقرير دورة المشتريات')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/supplier-accounts"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="حسابات الموردين"
                reason="متسجلش فيها ولا دفعة لمورد. المستحقات بتظهر في صفحة مراجعة المشتريات."
              />,
              'حسابات الموردين'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchase-order-log"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage title="سجل الطلبيات" reason="متسجلش فيها ولا طلبية." />,
              'سجل الطلبيات'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/dr-wael-fingerprints"
        element={<ProtectedRoute>{routeSuspense(<DrWaelFingerprints />, 'بصمات د وائل')}</ProtectedRoute>}
      />
      <Route
        path="/consolidated-reports"
        element={<ProtectedRoute>{routeSuspense(<ConsolidatedReports />, 'التقارير المجمعة')}</ProtectedRoute>}
      />
      <Route
        path="/dr-wael-shokry-reports"
        element={<ProtectedRoute>{routeSuspense(<ConsolidatedReports scope="shokry" />, 'تقارير شكري')}</ProtectedRoute>}
      />
      <Route
        path="/branch-shift"
        element={<ProtectedRoute>{routeSuspense(<BranchShift />, 'تسليم الشيفت')}</ProtectedRoute>}
      />
      <Route
        path="/shift-handovers"
        element={
          <ProtectedRoute>
            {routeSuspense(<ShiftHandovers />, 'تسليم الشيفتات')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/branch-checklist-review"
        element={
          <ProtectedRoute>
            {routeSuspense(<BranchChecklistReview />, 'مراجعة التشيك ليست')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/doctor-competition"
        element={
          <ProtectedRoute>{routeSuspense(<DoctorCompetition />, 'مسابقة الدكاترة')}</ProtectedRoute>
        }
      />
      <Route
        path="/team"
        element={<ProtectedRoute>{routeSuspense(<Team />, 'الفريق')}</ProtectedRoute>}
      />
      <Route
        path="/schedule"
        element={<ProtectedRoute>{routeSuspense(<Schedule />, 'الجدول')}</ProtectedRoute>}
      />
      <Route
        path="/points"
        element={<ProtectedRoute>{routeSuspense(<Points />, 'النقاط')}</ProtectedRoute>}
      />
      <Route
        path="/delivery"
        element={<ProtectedRoute>{routeSuspense(<Delivery />, 'الدليفري')}</ProtectedRoute>}
      />
      <Route
        path="/analytics"
        element={<ProtectedRoute>{routeSuspense(<Analytics />, 'التحليلات')}</ProtectedRoute>}
      />
      <Route path="/internal-codes" element={<ProtectedRoute permission="view_sales_reports">{routeSuspense(<InternalCodesSales />, 'الأكواد الداخلية')}</ProtectedRoute>} />
      <Route
        path="/invoices"
        element={<ProtectedRoute>{routeSuspense(<Invoices />, 'الفواتير')}</ProtectedRoute>}
      />
      <Route
        path="/activity-log"
        element={<ProtectedRoute>{routeSuspense(<ActivityLog />, 'سجل الأنشطة')}</ProtectedRoute>}
      />
      <Route
        path="/reviews"
        element={<ProtectedRoute>{routeSuspense(<Reviews />, 'التقييمات')}</ProtectedRoute>}
      />
      <Route
        path="/whatsapp-smart-folder-watcher"
        element={<ProtectedRoute permission="view_reviews">{routeSuspense(<WhatsAppSmartFolderWatcher />, 'التقاط وتحليل محادثات واتساب')}</ProtectedRoute>}
      />
      <Route
        path="/sales-intelligence/qa"
        element={<ProtectedRoute permission="view_reviews">{routeSuspense(<SalesIntelligenceQA />, 'مراجعة حالات ذكاء المبيعات')}</ProtectedRoute>}
      />
      <Route
        path="/sales-intelligence/qa/:caseId"
        element={<ProtectedRoute permission="view_reviews">{routeSuspense(<SalesIntelligenceQACaseDetail />, 'تفاصيل الحالة')}</ProtectedRoute>}
      />
      <Route
        path="/shift-performance"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="تقييم أداء الشيفتات"
                reason="متسجلش فيها ولا تقييم شيفت."
              />,
              'تقييم الشيفت'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/staff-monthly-evaluation"
        element={
          <ProtectedRoute>
            {routeSuspense(<StaffMonthlyEvaluation />, 'التقييم الشهري')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/monthly-incentive-report"
        element={
          <ProtectedRoute>
            {routeSuspense(<MonthlyIncentiveReport />, 'ملخص الحوافز الشهري')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/shift-notes"
        element={<ProtectedRoute>{routeSuspense(<ShiftNotes />, 'ملاحظات الشيفت')}</ProtectedRoute>}
      />
      <Route
        path="/staff/:id"
        element={<ProtectedRoute>{routeSuspense(<StaffDetail />, 'تفاصيل الموظف')}</ProtectedRoute>}
      />
      <Route
        path="/time-off"
        element={<ProtectedRoute>{routeSuspense(<TimeOff />, 'الأذونات')}</ProtectedRoute>}
      />
      <Route
        path="/my-attendance"
        element={<ProtectedRoute>{routeSuspense(<MyAttendance />, 'حضوري')}</ProtectedRoute>}
      />
      <Route
        path="/stagnant-medicines"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="الأدوية الرواكد"
                reason="جدول الرواكد فاضي، ومتسجلش فيه ولا صنف. الرواكد والإكسبير بقوا في صفحة تحرير المخزون من شيت المخزن."
              />,
              'الرواكد'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/incentive-medicines"
        element={<ProtectedRoute>{routeSuspense(<IncentiveMedicines />, 'اللستة')}</ProtectedRoute>}
      />
      <Route
        path="/staff-accounts"
        element={
          <ProtectedRoute>{routeSuspense(<StaffAccounts />, 'حسابات الموظفين')}</ProtectedRoute>
        }
      />
      <Route
        path="/staff-duplicate-audit"
        element={
          <ProtectedRoute>
            {routeSuspense(<StaffDuplicateAudit />, 'مراجعة التكرار')}
          </ProtectedRoute>
        }
      />
      {/* Payroll has one page: «بصمات د وائل». Old links land on its salaries tab. */}
      <Route path="/staff-payroll" element={<Navigate to="/dr-wael-fingerprints?tab=salaries" replace />} />
      <Route
        path="/incentive-governance"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="اعتماد الحوافز"
                reason="متفتحتش فيها ولا دورة حوافز. الحوافز بتتراجع من التقييم الشهري والرواتب."
              />,
              'اعتماد الحوافز'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/penalty-incentive"
        element={
          <ProtectedRoute>
            {routeSuspense(<PenaltyIncentiveManagement />, 'الجزاءات والمكافآت')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/staff-dashboard"
        element={
          <ProtectedRoute>{routeSuspense(<StaffDashboard />, 'لوحة الموظف')}</ProtectedRoute>
        }
      />
      <Route
        path="/roles-permissions"
        element={
          <ProtectedRoute>
            {routeSuspense(<RolesPermissions />, 'الأدوار والصلاحيات')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/shelf-organization"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="تنظيم ورص الأرفف"
                reason="آخر مهمة اتسجلت فيها كانت 4/6/2026. الرص اليومي في صفحة الرص والجرد اليومي."
              />,
              'تنظيم الأرفف'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/inventory-counts"
        element={<ProtectedRoute>{routeSuspense(<InventoryCounts />, 'الجرد')}</ProtectedRoute>}
      />
      <Route
        path="/shortages"
        element={<ProtectedRoute>{routeSuspense(<Shortages />, 'النواقص')}</ProtectedRoute>}
      />
      <Route
        path="/supplies"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="متابعة المستلزمات"
                reason="آخر صنف اتسجل فيها كان 6/6/2026 (صنف واحد بس)."
              />,
              'المستلزمات'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/purchases"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="المشتريات"
                reason="كانت بتعرض فواتير مشتريات DawaaWael اللي جاية من Base44، والمزامنة دي اتقفلت. المشتريات بقت من شيت الإكسل في صفحة مراجعة المشتريات."
              />,
              'المشتريات'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/accessories"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage title="متابعة الإكسسوارات" reason="متسجلش فيها ولا صنف." />,
              'الإكسسوارات'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/offers"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage title="العروض" reason="متسجلش فيها ولا عرض من ساعة ما اتعملت." />,
              'العروض'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/stories"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <CampaignStories />,
              'الاستوريز'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/training"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage title="التدريب" reason="متسجلش فيها ولا موديول تدريب." />,
              'التدريب'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/whatsapp-analytics"
        element={
          <ProtectedRoute>{routeSuspense(<WhatsappAnalytics />, 'تحليلات واتساب')}</ProtectedRoute>
        }
      />
      <Route
        path="/medicine-expiry"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="متابعة صلاحية الأدوية"
                reason="كانت بتقرا من نفس جدول الرواكد الفاضي. الإكسبير بقى في صفحة تحرير المخزون من شيت المخزن."
              />,
              'الصلاحية'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/attendance-report"
        element={<ProtectedRoute>{routeSuspense(<AttendanceReport />, 'مركز الحضور')}</ProtectedRoute>}
      />
      <Route
        path="/loyalty-tiers"
        element={<ProtectedRoute>{routeSuspense(<LoyaltyTiers />, 'درجات الولاء')}</ProtectedRoute>}
      />
      <Route
        path="/daily-command"
        element={<ProtectedRoute>{routeSuspense(<DailyCommand />, 'الأمر اليومي')}</ProtectedRoute>}
      />
      <Route
        path="/daily-target"
        element={<ProtectedRoute>{routeSuspense(<DailyTarget />, 'الهدف اليومي')}</ProtectedRoute>}
      />
      <Route
        path="/today-brief"
        element={<ProtectedRoute>{routeSuspense(<RetiredSurfacePage title="ملخص اليوم" reason="كانت تعتمد على دالة get_today_command_summary غير الموجودة في قاعدة البيانات. استخدم لوحة القيادة أو مركز المهام والتنبيهات." />, 'ملخص اليوم')}</ProtectedRoute>}
      />
      <Route
        path="/refill-reminders"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="متابعة إعادة صرف الدواء"
                reason="كانت بتقرا من جدول customer_medication_cycles اللي مش موجود في قاعدة البيانات، فمكانتش بتعرض أي حاجة."
              />,
              'تذكير إعادة الشراء'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/customer-health/:id"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="البطاقة الصحية للعميل"
                reason="كانت بتقرا من جدول customer_health_profiles اللي مش موجود في قاعدة البيانات. ملف العميل الكامل في صفحة العملاء."
              />,
              'الملف الصحي'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/expiry-discounts"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="عروض الأدوية قريبة الانتهاء"
                reason="متسجلش فيها ولا صنف. الرواكد والإكسبير بيتتابعوا من صفحة تحرير المخزون."
              />,
              'خصومات الصلاحية'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/employee-kpi"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="مؤشرات الموظفين"
                reason="محدش فتحها في آخر أسبوع، وكانت بتحسب ملخص تقيل على قاعدة البيانات. مؤشرات الموظف في التقييم الشهري وملف الموظف."
              />,
              'مؤشرات الموظف'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/hr-workforce"
        element={
          <ProtectedRoute>
            {routeSuspense(<HRWorkforceCenter />, 'مركز الموارد البشرية')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/hr-staff-milestones"
        element={<ProtectedRoute>{routeSuspense(<HRStaffMilestones />, 'مهام ملف الموظف')}</ProtectedRoute>}
      />
      <Route
        path="/hr-data-quality"
        element={
          <ProtectedRoute>
            {routeSuspense(<HRDataQuality />, 'جودة بيانات الموارد البشرية')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/hr-reports"
        element={
          <ProtectedRoute>
            {routeSuspense(<HRReportsHub />, 'تقارير الموارد البشرية')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/hr-settings"
        element={
          <ProtectedRoute>
            {routeSuspense(<HRSettings />, 'إعدادات الموارد البشرية')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/employee-operating-system"
        element={
          <ProtectedRoute>
            {routeSuspense(<EmployeeOperatingSystem />, 'نظام تشغيل الموظف')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/supplier-performance"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="أداء الموردين"
                reason="كانت بتقرا من جدول purchases اللي مش موجود في قاعدة البيانات، فمكانتش بتعرض أي حاجة."
              />,
              'أداء الموردين'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedRoute>{routeSuspense(<ReportsCenter />, 'مركز التقارير')}</ProtectedRoute>
        }
      />
      <Route
        path="/monthly-report-360"
        element={
          <ProtectedRoute>
            {routeSuspense(<MonthlyPerformanceReport360 />, 'تقرير الأداء الشهري 360°')}
          </ProtectedRoute>
        }
      />
      <Route
        path="/stock-alerts"
        element={
          <ProtectedRoute>
            {routeSuspense(
              <RetiredSurfacePage
                title="تنبيهات المخزون"
                reason="كانت بتقرا من جدول stock_reorder_alerts اللي مش موجود في قاعدة البيانات. الرصيد والنواقص في صفحة رصيد المخازن."
              />,
              'تنبيهات المخزون'
            )}
          </ProtectedRoute>
        }
      />
      <Route
        path="/returns"
        element={<ProtectedRoute>{routeSuspense(<RetiredSurfacePage title="المرتجعات" reason="كانت تعتمد على جدول return_orders غير الموجود في قاعدة البيانات، فلم يكن أي مرتجع يُحفظ. مرتجعات الموردين متاحة من صفحة مرتجعات المشتريات." />, 'المرتجعات')}</ProtectedRoute>}
      />
      <Route
        path="/diagnostics"
        element={<ProtectedRoute>{routeSuspense(<Diagnostics />, 'التشخيص')}</ProtectedRoute>}
      />
      <Route path="*" element={routeSuspense(<NotFound />, 'الصفحة')} />
    </Routes>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <PWABanner />
          <AppHealthBanner />
          <DeploymentWatcher />
          <AppRoutes />
          <Toaster richColors position="top-center" />
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
