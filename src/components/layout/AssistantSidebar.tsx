import type { ElementType } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Calendar,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  HeadphonesIcon,
  LayoutDashboard,
  LogOut,
  PackageSearch,
  Star,
  Receipt,
  UserPlus,
  Users,
  X,
  ChevronLeft,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { branchShiftAccountBranch, canAccessAccountRoute } from '@/lib/core/permissionSystem';
import { LOGO_URL } from '@/lib/constants';
import { cn } from '@/lib/utils';

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}

type AssistantNavItem = {
  path: string;
  label: string;
  icon: ElementType;
  permission?: string;
  excludeStaffIds?: readonly string[];
  onlyStaffIds?: readonly string[];
  // يختفي من القايمة لمن معاه الصلاحية دي (الصفحة نفسها لسه شغالة من جوه صفحتها الأصلية).
  hiddenWithPermission?: string;
};

type AssistantNavGroup = {
  title: string;
  items: AssistantNavItem[];
};

// فريق دواء ألفا (هاجر، نور، هبه حماده): مسؤوليتهم موسّعة عبر الفرعين ومش جزء منها
// دورة الرص/الجرد المحصورة على د/شيماء ويوسف عصام، فمفيش داعي يشوفوا الرابط ده أصلاً.
const TEAM_DAWAA_ALPHA_STAFF_IDS = [
  'e3640642-5c60-4815-8001-1bb93193668f', // هاجر
  '82b9c2a1-6139-4b07-9937-ef80a6e926d8', // نور
  'dea91886-1ae8-4766-a166-9952866a5024', // هبه حماده
] as const;

// فريق خدمة العملاء (صاحب الصيدلية 2026-12-10): ٤ بس: الشيت، مراجعة الصبح (ملفات الصبح والجروبات والمشتريات
// والتحويلات خطوات جوه صفحة واحدة)، نتيجتي (فيها المسابقة والنقاط)، وجدولي. طلبات العملاء وتقييم المحادثات وتكويد عميل
// مااتسجلش فيهم حاجة من 26/11، فاتشالوا من قايمتهم بس والصفحات مفتوحة بالرابط.
// (2026-11-24): القايمة بتبدأ بشيت مهام اليوم، والصفحات القديمة الكبيرة
// (سجل المشتريات وخدمة العملاء، مركز خدمة العملاء، قاعدة العملاء، قايمة المشتريات) مستخبية عنهم من القايمة بس؛
// الصفحات نفسها لسه شغالة ومفتوحة لهم من الروابط.
export const ASSISTANT_GROUPS: AssistantNavGroup[] = [
  {
    title: 'المشتريات والمخزون',
    items: [
      { path: '/procurement', label: 'متابعة المشتريات والموردين', icon: PackageSearch, permission: 'view_procurement_workspace', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
    ],
  },
  {
    title: 'خدمة العملاء',
    items: [
      { path: '/customer-service-tasks', label: 'شيت مهام اليوم', icon: FileSpreadsheet, permission: 'customer_service_daily_tasks' },
      { path: '/customer-service-tasks?tab=files', label: 'مراجعة الصبح', icon: Receipt, permission: 'customer_service_daily_tasks', onlyStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
      { path: '/customer-service-tasks?tab=results', label: 'نتيجتي', icon: Star, permission: 'customer_service_daily_tasks', onlyStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
      { path: '/customer-service', label: 'خدمة العملاء', icon: HeadphonesIcon, permission: 'view_customer_service', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
      // شيت مهام اليوم بقى هو قايمة المتابعة لمن معاه، فالاختصار ده بيستخبى عنده عشان القايمة تفضل قصيرة.
      { path: '/customer-service?quickFollowup=1', label: 'المتابعات', icon: ClipboardCheck, permission: 'view_customer_service', hiddenWithPermission: 'customer_service_daily_tasks' },
      { path: '/customer-requests', label: 'طلبات العملاء', icon: PackageSearch, permission: 'view_customer_requests', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
      { path: '/customers', label: 'قاعدة العملاء', icon: Users, permission: 'view_customers', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
      { path: '/customer-coding', label: 'تكويد عميل', icon: UserPlus, permission: 'view_customer_service', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
    ],
  },
  {
    title: 'مساحة العمل',
    items: [
      { path: '/assistant-operational-log', label: 'تسجيل المشتريات وخدمة العملاء', icon: LayoutDashboard, permission: 'view_dashboard', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
      // فريق خدمة العملاء: التشيك ليست بتاعتهم بقت أول صفحة الشيت (MorningChecklist).
      { path: '/my-daily-checklist', label: 'التشيك ليست اليومي', icon: ClipboardCheck, permission: 'view_dashboard', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
      { path: '/pharmacy-zone-tasks', label: 'الرص والجرد اليومي', icon: ClipboardList, permission: 'view_dashboard', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
      { path: '/schedule', label: 'جدولي', icon: Calendar, permission: 'view_schedule' },
    ],
  },
  // «المشتريات» و«تسجيل فاتورة مشتريات» اتشالوا من القايمة 9/12/2026: المشتريات بقت من ملفات ePlus اللي بتترفع
  // الصبح (مراجعة المشتريات ومراجعة الصبح)، ومزامنة دواء وائل وقفت. الصفحات موجودة لسه بالرابط.
  {
    title: 'حسابي',
    items: [
      { path: '/points', label: 'النقاط والحافز', icon: Star, permission: 'view_points', excludeStaffIds: TEAM_DAWAA_ALPHA_STAFF_IDS },
    ],
  },
];

// رابطين لنفس الصفحة (الشيت والمسابقة، أو خدمة العملاء والمتابعات): اللي من غير query بينوّر بس لما
// مفيش رابط تاني في القايمة ماسك الـ query الحالية، عشان مايبقوش الاتنين منوّرين مع بعض.
export function pathIsActive(itemPath: string, pathname: string, search: string, siblings: readonly string[] = []) {
  const [base, query] = itemPath.split('?');
  if (pathname !== base && !pathname.startsWith(`${base}/`)) return false;
  if (!query) return !siblings.some((other) => other !== itemPath && other.includes('?') && pathIsActive(other, pathname, search));
  const expected = new URLSearchParams(query);
  const actual = new URLSearchParams(search);
  for (const [key, value] of expected.entries()) {
    if (actual.get(key) !== value) return false;
  }
  return true;
}

export function assistantGroupsFor(
  checkPermission: (permission: string) => boolean,
  staffId: string,
  accountId?: string,
) {
  return ASSISTANT_GROUPS
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          canAccessAccountRoute(item.path.split('?')[0], accountId) &&
          (!item.permission || checkPermission(item.permission)) &&
          (!item.hiddenWithPermission || !checkPermission(item.hiddenWithPermission)) &&
          (!item.excludeStaffIds || !item.excludeStaffIds.includes(staffId)) &&
          (!item.onlyStaffIds || item.onlyStaffIds.includes(staffId))
      ),
    }))
    .filter((group) => group.items.length > 0);
}

export default function AssistantSidebar({ collapsed, onToggle, mobileOpen, onMobileClose }: SidebarProps) {
  const { user, logout, checkPermission } = useAuth();
  const branchAccount = branchShiftAccountBranch(user?.id);
  const navigate = useNavigate();
  const currentStaffId = user?.staffId || user?.id || '';

  const location = useLocation();
  const groups = assistantGroupsFor(checkPermission, currentStaffId, user?.id);
  const allPaths = groups.flatMap((group) => group.items.map((item) => item.path));

  const content = (
    <div className="flex h-full flex-col">
      <div className={cn('dawaa-sidebar-divider flex items-center gap-3 border-b p-4', collapsed && 'justify-center')}>
        <div className="logo-tile flex h-10 w-10 items-center justify-center rounded-xl">
          <img src={LOGO_URL} alt="Dawaa Pharmacy 2027" className="h-8 w-8 object-contain" />
        </div>
        {!collapsed ? (
          <div className="min-w-0">
            <div className="dawaa-sidebar-title text-sm font-bold">Dawaa Pharmacy 2027</div>
            <div className="dawaa-sidebar-brand truncate text-xs">{branchAccount ? 'حساب تسليم الشيفت' : 'مساحة المساعد التشغيلية'}</div>
          </div>
        ) : null}
        <button onClick={onToggle} className="dawaa-sidebar-muted mr-auto hidden rounded-lg p-1.5 lg:flex">
          <ChevronLeft className={collapsed ? 'rotate-180' : ''} />
        </button>
      </div>

      <div className="dawaa-sidebar-divider border-b p-3">
        <div className="dawaa-sidebar-user-card rounded-xl p-2.5 text-xs">
          <div className="dawaa-sidebar-title font-semibold">{user?.name}</div>
          {!collapsed ? <div className="dawaa-sidebar-muted">{branchAccount ? user?.branch : `مساعد · ${user?.branch}`}</div> : null}
        </div>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto p-3">
        {groups.map((group) => (
          <div key={group.title} className="space-y-1">
            {!collapsed ? <div className="dawaa-sidebar-group px-3 py-2 text-xs font-black">{group.title}</div> : null}
            {group.items.map((item) => (
              <NavLink
                key={`${item.path}-${item.label}`}
                to={item.path}
                onClick={onMobileClose}
                className={() =>
                  cn(
                    'nav-item',
                    pathIsActive(item.path, location.pathname, location.search, allPaths)
                      ? 'nav-item-active'
                      : 'nav-item-inactive',
                    collapsed && 'justify-center px-2'
                  )
                }
              >
                <item.icon size={18} />
                {!collapsed ? <span>{item.label}</span> : null}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="dawaa-sidebar-divider border-t p-3">
        <button
          onClick={() => {
            logout();
            navigate('/login');
          }}
          className="nav-item nav-item-inactive dawaa-sidebar-logout w-full"
        >
          <LogOut size={18} />
          {!collapsed ? 'تسجيل الخروج' : null}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className={cn('dawaa-sidebar hidden flex-shrink-0 flex-col border-l lg:flex', collapsed ? 'w-16' : 'w-72')}>
        {content}
      </aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="dawaa-mobile-backdrop fixed inset-0" onClick={onMobileClose} />
          <aside className="dawaa-sidebar relative mr-auto flex h-full w-72 flex-col border-l">
            <button onClick={onMobileClose} className="dawaa-sidebar-muted absolute left-4 top-4 z-10"><X /></button>
            {content}
          </aside>
        </div>
      ) : null}
    </>
  );
}
