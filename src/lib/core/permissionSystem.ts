/**
 * permissionSystem.ts — المصدر الوحيد لنظام الصلاحيات
 * Single Source of Truth for all roles, permissions, and access control.
 *
 * ⚠️ لا تُعرِّف صلاحيات في أي ملف آخر — كل شيء هنا.
 *
 * هيكل المفاتيح: snake_case فقط (مثال: view_dashboard)
 * لا يوجد dot-notation أو page.x.view — استخدم المفتاح المباشر.
 */

// ─────────────────────────────────────────────────────────────
// ROLES — 14 دور بالتسلسل الهرمي (1 = أعلى صلاحية)
// ─────────────────────────────────────────────────────────────
export type RoleKey =
  | 'general_manager'
  | 'executive_manager'
  | 'branches_manager'
  | 'procurement_manager'
  | 'branch_manager'
  | 'customer_service_manager'
  | 'shift_supervisor_morning'
  | 'shift_supervisor_evening'
  | 'pharmacist'
  | 'inventory_assistant'
  | 'customer_service'
  | 'assistant'
  | 'cleaning_supervisor'
  | 'delivery';

export interface RoleDefinition {
  key: RoleKey;
  labelAr: string;
  level: number;           // 1 = highest, 14 = lowest
  scope: DataScope;
  description: string;
}

export type DataScope = 'all_branches' | 'branch_only' | 'assigned_only' | 'own_only';

export const ROLES: RoleDefinition[] = [
  { key: 'general_manager',          labelAr: 'مدير عام',                level: 1,  scope: 'all_branches',  description: 'صلاحيات كاملة لكل الفروع والنظام' },
  { key: 'executive_manager',        labelAr: 'مدير تنفيذي',              level: 2,  scope: 'all_branches',  description: 'صلاحيات تنفيذية واسعة بدون إدارة الحسابات' },
  { key: 'branches_manager',         labelAr: 'مدير الفروع',             level: 3,  scope: 'all_branches',  description: 'إدارة كل الفروع والتقارير الكاملة' },
  { key: 'procurement_manager',      labelAr: 'مدير المشتريات',          level: 4,  scope: 'all_branches',  description: 'إدارة المخزون والمستلزمات والمشتريات' },
  { key: 'branch_manager',           labelAr: 'مدير فرع',                level: 5,  scope: 'branch_only',   description: 'إدارة شاملة لفرع واحد' },
  { key: 'customer_service_manager', labelAr: 'مدير خدمة العملاء',       level: 6,  scope: 'branch_only',   description: 'إدارة خدمة العملاء والمتابعات' },
  { key: 'shift_supervisor_morning', labelAr: 'مشرف شيفت صباحي',         level: 7,  scope: 'branch_only',   description: 'إشراف الشيفت الصباحي' },
  { key: 'shift_supervisor_evening', labelAr: 'مشرف شيفت مسائي',         level: 7,  scope: 'branch_only',   description: 'إشراف الشيفت المسائي' },
  { key: 'pharmacist',               labelAr: 'صيدلاني',                 level: 8,  scope: 'branch_only',   description: 'صلاحيات الصيدلاني ولوحة الأداء' },
  { key: 'inventory_assistant',      labelAr: 'مساعد مخزون',             level: 9,  scope: 'branch_only',   description: 'إدارة المخزون والأدوية' },
  { key: 'customer_service',         labelAr: 'خدمة عملاء',              level: 10, scope: 'branch_only',   description: 'متابعة العملاء وخدمتهم' },
  { key: 'assistant',                labelAr: 'مساعد',                   level: 11, scope: 'branch_only',   description: 'صلاحيات أساسية للمساعد' },
  { key: 'cleaning_supervisor',      labelAr: 'مشرف نظافة',              level: 12, scope: 'own_only',      description: 'صلاحيات محدودة للنظافة' },
  { key: 'delivery',                 labelAr: 'توصيل',                   level: 13, scope: 'assigned_only', description: 'طلبات التوصيل المُسندة فقط' },
];

export const ROLE_MAP: Record<string, RoleKey> = {
  // English keys
  general_manager: 'general_manager',
  executive_manager: 'executive_manager',
  branches_manager: 'branches_manager',
  procurement_manager: 'procurement_manager',
  branch_manager: 'branch_manager',
  customer_service_manager: 'customer_service_manager',
  shift_supervisor_morning: 'shift_supervisor_morning',
  shift_supervisor_evening: 'shift_supervisor_evening',
  pharmacist: 'pharmacist',
  inventory_assistant: 'inventory_assistant',
  customer_service: 'customer_service',
  assistant: 'assistant',
  cleaning_supervisor: 'cleaning_supervisor',
  delivery: 'delivery',
  // Arabic names → role key
  'مدير عام': 'general_manager',
  'أدمن': 'general_manager',
  admin: 'general_manager',
  'مدير تنفيذي': 'executive_manager',
  'مدير الفروع': 'branches_manager',
  'مدير فروع': 'branches_manager',
  'مدير المشتريات': 'procurement_manager',
  'مدير فرع': 'branch_manager',
  'مدير خدمة العملاء': 'customer_service_manager',
  'مشرف شيفت صباحي': 'shift_supervisor_morning',
  'مسئول شيفت صباحي': 'shift_supervisor_morning',
  'مسئولة شيفت صباحي': 'shift_supervisor_morning',
  'مسؤول شيفت صباحي': 'shift_supervisor_morning',
  'مسؤولة شيفت صباحي': 'shift_supervisor_morning',
  'مشرف شيفت مسائي': 'shift_supervisor_evening',
  'مسئول شيفت مسائي': 'shift_supervisor_evening',
  'مسئولة شيفت مسائي': 'shift_supervisor_evening',
  'مسؤول شيفت مسائي': 'shift_supervisor_evening',
  'مسؤولة شيفت مسائي': 'shift_supervisor_evening',
  'صيدلاني': 'pharmacist',
  'صيدلي': 'pharmacist',
  'دكتور': 'pharmacist',
  'د/': 'pharmacist',
  'مساعد مخزون': 'inventory_assistant',
  'خدمة عملاء': 'customer_service',
  'موظف خدمة عملاء': 'customer_service',
  'موظف خدمة العملاء': 'customer_service',
  'مساعد': 'assistant',
  'مساعد صيدلي': 'assistant',
  'مساعد صيدلاني': 'assistant',
  'مساعدة صيدلي': 'assistant',
  'مساعدة صيدلانية': 'assistant',
  'مشرف نظافة': 'cleaning_supervisor',
  'مسؤول نظافة': 'cleaning_supervisor',
  'مسئول نظافة': 'cleaning_supervisor',
  'مسؤولة نظافة': 'cleaning_supervisor',
  'مسؤولة النظافة': 'cleaning_supervisor',
  'مسئولة النظافة': 'cleaning_supervisor',
  'توصيل': 'delivery',
  'دليفري': 'delivery',
  'مندوب توصيل': 'delivery',
  'مندوب': 'delivery',
};

export function normalizeRole(role?: unknown): RoleKey {
  if (role == null) return 'assistant';
  let raw = '';
  if (typeof role === 'string') raw = role;
  else if (typeof role === 'number' || typeof role === 'boolean') raw = String(role);
  else if (typeof role === 'object') {
    const record = role as Record<string, unknown>;
    raw = String(record.key ?? record.role ?? record.name ?? record.label ?? record.labelAr ?? record.value ?? '');
  }
  const trimmed = raw.trim();
  if (!trimmed) return 'assistant';
  return ROLE_MAP[trimmed] || ROLE_MAP[trimmed.toLowerCase()] || 'assistant';
}

export function getRoleDefinition(role?: string | null): RoleDefinition {
  const key = normalizeRole(role);
  return ROLES.find((r) => r.key === key) || ROLES[ROLES.length - 1];
}

export function getRoleLabel(role?: string | null): string {
  return getRoleDefinition(role).labelAr;
}

export function getRoleLevel(role?: string | null): number {
  return getRoleDefinition(role).level;
}

export function isAdminRole(role?: string | null): boolean {
  return normalizeRole(role) === 'general_manager';
}

export function isPrivilegedRole(role?: string | null): boolean {
  return getRoleLevel(role) <= 4; // general_manager, executive_manager, branches_manager, procurement_manager
}

// Mirrors dawaa_can_manage_branch_targets in the database. Branch targets drive the branch
// manager's own evaluation and incentives, so they are set by top management only.
export function canManageBranchTargets(role: unknown, checkPermission: (permission: string) => boolean): boolean {
  return ['general_manager', 'executive_manager', 'branches_manager'].includes(normalizeRole(role))
    || checkPermission('manage_settings');
}

// Mirrors dawaa_can_manage_staff_accounts_strict: account edits are top management only, so the
// buttons are not offered to roles whose writes the database would reject.
export function canManageStaffAccounts(role: unknown, checkPermission: (permission: string) => boolean): boolean {
  return ['general_manager', 'executive_manager', 'branches_manager'].includes(normalizeRole(role))
    || checkPermission('manage_staff_accounts');
}

export function isBranchManagerRole(role?: string | null): boolean {
  const level = getRoleLevel(role);
  return level >= 3 && level <= 7; // branches_manager down to shift_supervisors
}

export function getUserDataScope(role?: string | null): DataScope {
  return getRoleDefinition(role).scope;
}

export function canSeeAllBranches(role?: string | null): boolean {
  return getUserDataScope(role) === 'all_branches';
}

// ─────────────────────────────────────────────────────────────
// PERMISSION KEYS — المفاتيح الرسمية (snake_case فقط)
// ─────────────────────────────────────────────────────────────
export interface PermissionCategory {
  key: string;
  label: string;
  permissions: PermissionDef[];
}

export interface PermissionDef {
  key: string;
  label: string;
  description?: string;
  sensitive?: boolean;  // يحتاج تأكيد إضافي عند المنح
}

export const PERMISSION_CATEGORIES: PermissionCategory[] = [
  {
    key: 'dashboard',
    label: 'لوحة التحكم',
    permissions: [
      { key: 'view_dashboard',            label: 'مشاهدة لوحة التحكم' },
      { key: 'view_dashboard_stats',      label: 'إحصائيات لوحة التحكم' },
      { key: 'view_executive_dashboard',  label: 'لوحة التحكم التنفيذية' },
      { key: 'view_branch_dashboard',     label: 'مشاهدة لوحة الفرع التنفيذية' },
      { key: 'view_alerts',               label: 'مشاهدة التنبيهات' },
      { key: 'manage_alerts',             label: 'إدارة التنبيهات', sensitive: true },
    ],
  },
  {
    key: 'shift_performance',
    label: 'تقييم الشيفتات',
    permissions: [
      { key: 'view_shift_performance',    label: 'مشاهدة تقييم الشيفتات' },
      { key: 'create_shift_evaluation',   label: 'إنشاء تقييم شيفت' },
      { key: 'edit_shift_evaluation',     label: 'تعديل تقييم شيفت' },
      { key: 'delete_shift_evaluation',   label: 'حذف تقييم شيفت', sensitive: true },
      { key: 'approve_shift_evaluation',  label: 'اعتماد تقييم شيفت', sensitive: true },
    ],
  },
  {
    key: 'doctor',
    label: 'لوحة الصيدلاني',
    permissions: [
      { key: 'view_doctor_dashboard',           label: 'لوحة الصيدلاني' },
      { key: 'view_own_performance',             label: 'مشاهدة أداءه الشخصي' },
      { key: 'view_all_doctors_performance',     label: 'مشاهدة أداء كل الصيادلة' },
      { key: 'view_branch_comparison',           label: 'مقارنة الفروع' },
    ],
  },
  {
    key: 'customers',
    label: 'العملاء',
    permissions: [
      { key: 'view_customers',            label: 'مشاهدة العملاء' },
      { key: 'view_customer_details',     label: 'تفاصيل العميل' },
      { key: 'create_customer',           label: 'إضافة عميل' },
      { key: 'edit_customer',             label: 'تعديل بيانات العميل' },
      { key: 'delete_customer',           label: 'حذف عميل', sensitive: true },
      { key: 'export_customers',          label: 'تصدير العملاء' },
      { key: 'import_customers',          label: 'استيراد العملاء', sensitive: true },
      { key: 'view_customer_360',         label: 'ملف العميل الكامل 360°' },
    ],
  },
  {
    key: 'customer_service',
    label: 'خدمة العملاء والمتابعات',
    permissions: [
      { key: 'view_customer_service',     label: 'خدمة العملاء' },
      { key: 'create_followup',           label: 'إنشاء متابعة' },
      { key: 'edit_followup',             label: 'تعديل متابعة' },
      { key: 'close_followup',            label: 'إغلاق متابعة' },
      { key: 'assign_followup',           label: 'إسناد متابعة لموظف', sensitive: true },
      { key: 'whatsapp_customer',         label: 'واتساب مع العميل' },
      { key: 'customer_welcome_messages_view', label: 'مشاهدة الرسائل الترحيبية' },
      { key: 'customer_welcome_messages_create', label: 'تسجيل رسالة ترحيبية' },
      { key: 'customer_welcome_messages_update', label: 'تحديث حالة رسالة ترحيبية', sensitive: true },
      { key: 'customer_service_daily_tasks', label: 'مهام خدمة العملاء اليومية (الشيت)' },
      { key: 'customer_service_daily_tasks_manage', label: 'إدارة مهام خدمة العملاء اليومية والفريق', sensitive: true },
      { key: 'view_customer_requests',    label: 'طلبات العملاء' },
      { key: 'manage_customer_requests',  label: 'إدارة طلبات العملاء' },
      { key: 'view_customer_incubation',  label: 'حضانة العملاء' },
      { key: 'manage_customer_incubation',label: 'إدارة حضانة العملاء', sensitive: true },
      { key: 'view_crm',                  label: 'مركز CRM' },
    ],
  },
  {
    key: 'loyalty',
    label: 'الولاء والكاشباك',
    permissions: [
      { key: 'view_cashback',             label: 'مشاهدة الكاشباك' },
      { key: 'manage_cashback',           label: 'إدارة الكاشباك', sensitive: true },
      { key: 'view_loyalty_tiers',        label: 'مستويات الولاء' },
      { key: 'manage_loyalty_tiers',      label: 'إدارة مستويات الولاء', sensitive: true },
    ],
  },
  {
    key: 'team',
    label: 'الفريق والموظفون',
    permissions: [
      { key: 'view_team',                 label: 'مشاهدة الفريق' },
      { key: 'view_staff_details',        label: 'تفاصيل الموظف الكاملة' },
      { key: 'employee_operating_system_view', label: 'مشاهدة مهام الفريق اليومية' },
      { key: 'employee_operating_system_manage', label: 'إدارة مهام الفريق اليومية', sensitive: true },
      { key: 'create_team_member',        label: 'إضافة موظف', sensitive: true },
      { key: 'edit_team_member',          label: 'تعديل بيانات موظف', sensitive: true },
      { key: 'disable_team_member',       label: 'تعطيل حساب موظف', sensitive: true },
    ],
  },
  {
    key: 'schedule',
    label: 'الجداول والحضور',
    permissions: [
        { key: 'view_schedule',             label: 'الجدول الأسبوعي' },
      { key: 'manage_schedule',           label: 'إدارة الجدول', sensitive: true },
      { key: 'view_attendance_leaves',    label: 'الحضور والإجازات' },
      { key: 'create_leave_request',      label: 'طلب إجازة / إذن' },
      { key: 'record_attendance',         label: 'تسجيل الحضور' },
      { key: 'approve_leave_request',     label: 'اعتماد الإجازات', sensitive: true },
      { key: 'manage_time_off',           label: 'إدارة الإذونات والإجازات', sensitive: true },
    ],
  },
  {
    key: 'points',
    label: 'النقاط والمكافآت',
    permissions: [
      { key: 'view_points',               label: 'مشاهدة النقاط' },
      { key: 'manage_points',             label: 'إضافة نقاط' },
      { key: 'approve_points',            label: 'اعتماد النقاط', sensitive: true },
      { key: 'create_reward',             label: 'إضافة مكافأة' },
      { key: 'create_deduction',          label: 'إضافة خصم', sensitive: true },
      { key: 'edit_points_transaction',   label: 'تعديل معاملة نقاط', sensitive: true },
      { key: 'export_points_report',      label: 'تصدير تقرير النقاط' },
      { key: 'view_salary_calculator',    label: 'حاسبة الراتب' },
      { key: 'manage_payroll',            label: 'إدارة كشوف الرواتب', sensitive: true },
    ],
  },
  {
    key: 'reviews',
    label: 'تقييم المحادثات',
    permissions: [
      { key: 'view_reviews',              label: 'مشاهدة التقييمات' },
      { key: 'add_reviews',               label: 'إضافة تقييم' },
      { key: 'edit_reviews',              label: 'تعديل تقييم', sensitive: true },
      { key: 'delete_reviews',            label: 'حذف تقييم', sensitive: true },
      { key: 'approve_reviews',           label: 'اعتماد التقييمات', sensitive: true },
      { key: 'manage_whatsapp_capture',   label: 'التقاط محادثات واتساب ومراجعة حالات ذكاء المبيعات', sensitive: true },
    ],
  },
  {
    key: 'medicines',
    label: 'الأدوية والمخزون',
    permissions: [
      { key: 'view_medicines',            label: 'الأدوية' },
      { key: 'manage_medicines',          label: 'إدارة الأدوية', sensitive: true },
      { key: 'view_stagnant_medicines',   label: 'الأدوية الراكدة' },
      { key: 'manage_stagnant_medicines', label: 'إدارة الأدوية الراكدة' },
      { key: 'view_incentive_medicines',  label: 'أدوية الحوافز' },
      { key: 'manage_incentive_medicines',label: 'إدارة أدوية الحوافز', sensitive: true },
      { key: 'view_inventory',            label: 'المخزون' },
      { key: 'manage_inventory',          label: 'إدارة المخزون', sensitive: true },
      { key: 'view_shortages',            label: 'النواقص' },
      { key: 'manage_shortages',          label: 'إدارة النواقص' },
      { key: 'view_expiry_tracker',       label: 'تتبع انتهاء الصلاحية' },
    ],
  },
  {
    key: 'delivery',
    label: 'التوصيل',
    permissions: [
      { key: 'view_delivery',             label: 'مشاهدة التوصيل' },
      { key: 'manage_delivery',           label: 'إدارة التوصيل' },
      { key: 'view_delivery_reports',     label: 'تقارير التوصيل' },
      { key: 'approve_delivery_deduction',label: 'اعتماد خصم التوصيل', sensitive: true },
    ],
  },
  {
    key: 'analytics',
    label: 'التحليلات والتقارير',
    permissions: [
      { key: 'view_analytics',            label: 'التحليلات' },
      { key: 'view_analytics_sales',      label: 'تحليلات المبيعات' },
      { key: 'view_sales_reports',        label: 'تقارير المبيعات' },
      { key: 'export_sales_reports',      label: 'تصدير تقارير المبيعات' },
      { key: 'view_invoices',             label: 'الفواتير' },
      { key: 'view_invoice_import',       label: 'واجهة استيراد الفواتير' },
      { key: 'import_sales_invoices',     label: 'استيراد فواتير المبيعات', sensitive: true },
    ],
  },
  {
    key: 'operations',
    label: 'العمليات التشغيلية',
    permissions: [
      { key: 'view_operations',           label: 'العمليات' },
      { key: 'manage_operations',         label: 'إدارة العمليات', sensitive: true },
      { key: 'view_supplies',             label: 'المستلزمات' },
      { key: 'manage_supplies',           label: 'إدارة المستلزمات' },
      { key: 'view_procurement_workspace', label: 'متابعة المشتريات وحساب الموردين', sensitive: true },
      { key: 'manage_procurement_operations', label: 'تسجيل التوريد والاستلام ومتابعة الطلبات والإكسبير', sensitive: true },
      { key: 'view_purchases',            label: 'المشتريات' },
      { key: 'manage_purchases',          label: 'إدارة المشتريات', sensitive: true },
      { key: 'view_branch_inspection',    label: 'تفتيش الفرع' },
      { key: 'manage_branch_inspection',  label: 'إدارة تفتيش الفرع' },
    ],
  },
  {
    key: 'incentives',
    label: 'الحوافز والمكافآت الدورية',
    permissions: [
      { key: 'view_incentives',             label: 'الحوافز' },
      { key: 'manage_incentives',           label: 'إدارة الحوافز', sensitive: true },
      { key: 'view_quarterly_incentives',   label: 'الحوافز الربع سنوية' },
      { key: 'manage_quarterly_incentives', label: 'إدارة الحوافز الربع سنوية', sensitive: true },
      { key: 'view_penalty_management',     label: 'إدارة الجزاءات' },
      { key: 'manage_penalty_management',   label: 'إدارة الجزاءات والمكافآت', sensitive: true },
    ],
  },
  {
    key: 'activity',
    label: 'سجل الأنشطة',
    permissions: [
      { key: 'view_activity_log',         label: 'سجل الأنشطة' },
      { key: 'view_activity_logs',        label: 'كل سجلات الأنشطة' },
      { key: 'export_activity_logs',      label: 'تصدير سجل الأنشطة' },
      { key: 'view_diagnostics',          label: 'تشخيص النظام', sensitive: true },
      { key: 'manage_evaluation_rules',   label: 'إدارة قواعد التقييم والحوافز', sensitive: true },
    ],
  },
  {
    key: 'accounts',
    label: 'الحسابات والصلاحيات',
    permissions: [
      { key: 'view_staff_accounts',       label: 'مشاهدة الحسابات' },
      { key: 'manage_staff_accounts',     label: 'إدارة حسابات الموظفين', sensitive: true },
      { key: 'view_roles_permissions',    label: 'مشاهدة الأدوار والصلاحيات' },
      { key: 'manage_permissions',        label: 'تعديل الصلاحيات', sensitive: true },
      { key: 'manage_roles',              label: 'إدارة الأدوار', sensitive: true },
    ],
  },
  {
    key: 'settings',
    label: 'الإعدادات والنظام',
    permissions: [
      { key: 'view_settings',             label: 'الإعدادات' },
      { key: 'manage_settings',           label: 'تعديل الإعدادات', sensitive: true },
      { key: 'view_data_health',          label: 'صحة البيانات' },
      { key: 'manage_data_health',        label: 'إدارة صحة البيانات', sensitive: true },
    ],
  },
];

// All permission keys as a flat list (for iteration / validation)
export const ALL_PERMISSION_KEYS: string[] = PERMISSION_CATEGORIES.flatMap(
  (cat) => cat.permissions.map((p) => p.key)
);

// All permission definitions as a flat map
export const PERMISSION_MAP: Record<string, PermissionDef> = Object.fromEntries(
  PERMISSION_CATEGORIES.flatMap((cat) => cat.permissions.map((p) => [p.key, p]))
);

// ─────────────────────────────────────────────────────────────
// ROLE PERMISSION PRESETS — ما يحق لكل دور
// ─────────────────────────────────────────────────────────────
// "*" = كل الصلاحيات
const ALL: string[] = ['*'];

const MANAGER_BASE = [
  'view_dashboard',
  'view_dashboard_stats',
  'view_executive_dashboard',
  'view_diagnostics',
  'manage_evaluation_rules',
  'view_alerts',
  'manage_alerts',
  'view_shift_performance',
  'create_shift_evaluation',
  'edit_shift_evaluation',
  'approve_shift_evaluation',
  'view_doctor_dashboard',
  'view_own_performance',
  'view_all_doctors_performance',
  'view_branch_comparison',
  'view_customers',
  'view_customer_details',
  'create_customer',
  'edit_customer',
  'export_customers',
  'import_customers',
  'view_customer_360',
  'view_customer_service',
  'create_followup',
  'edit_followup',
  'close_followup',
  'assign_followup',
  'whatsapp_customer',
  'customer_welcome_messages_view',
  'customer_welcome_messages_create',
  'customer_welcome_messages_update',
  'view_customer_requests',
  'manage_customer_requests',
  'view_customer_incubation',
  'manage_customer_incubation',
  'view_crm',
  'view_cashback',
  'manage_cashback',
  'view_loyalty_tiers',
  'manage_loyalty_tiers',
  'view_team',
  'view_staff_details',
  'employee_operating_system_view',
  'employee_operating_system_manage',
  'view_schedule',
  'manage_schedule',
  'view_attendance_leaves',
  'approve_leave_request',
  'manage_time_off',
  'view_points',
  'manage_points',
  'approve_points',
  'create_reward',
  'create_deduction',
  'edit_points_transaction',
  'export_points_report',
  'view_salary_calculator',
  'manage_payroll',
  'view_reviews',
  'add_reviews',
  'edit_reviews',
  'delete_reviews',
  'approve_reviews',
  'view_medicines',
  'manage_medicines',
  'view_stagnant_medicines',
  'manage_stagnant_medicines',
  'view_incentive_medicines',
  'manage_incentive_medicines',
  'view_inventory',
  'manage_inventory',
  'view_shortages',
  'manage_shortages',
  'view_expiry_tracker',
  'view_delivery',
  'manage_delivery',
  'view_delivery_reports',
  'approve_delivery_deduction',
  'view_analytics',
  'view_analytics_sales',
  'view_sales_reports',
  'export_sales_reports',
  'view_invoices',
  'view_invoice_import',
  'import_sales_invoices',
  'view_operations',
  'manage_operations',
  'view_supplies',
  'manage_supplies',
  'view_purchases',
  'manage_purchases',
  'view_branch_inspection',
  'manage_branch_inspection',
  'view_incentives',
  'manage_incentives',
  'view_quarterly_incentives',
  'manage_quarterly_incentives',
  'view_penalty_management',
  'manage_penalty_management',
  'view_activity_log',
  'view_activity_logs',
  'export_activity_logs',
  'view_staff_accounts',
  'view_roles_permissions',
  'view_settings',
  'view_data_health',
  'manage_data_health',
  'create_team_member',
  'edit_team_member',
  'disable_team_member',
];

const BRANCH_MANAGER_BASE = [
  'view_dashboard',
  'view_dashboard_stats',
  'view_alerts',
  'view_shift_performance',
  'create_shift_evaluation',
  'edit_shift_evaluation',
  'approve_shift_evaluation',
  'view_doctor_dashboard',
  'view_own_performance',
  'view_all_doctors_performance',
  'view_customers',
  'view_customer_details',
  'create_customer',
  'edit_customer',
  'export_customers',
  'view_customer_360',
  'view_customer_service',
  'create_followup',
  'edit_followup',
  'close_followup',
  'assign_followup',
  'whatsapp_customer',
  'customer_welcome_messages_view',
  'customer_welcome_messages_create',
  'customer_welcome_messages_update',
  'view_customer_requests',
  'manage_customer_requests',
  'view_customer_incubation',
  'manage_customer_incubation',
  'view_crm',
  'view_cashback',
  'view_loyalty_tiers',
  'view_team',
  'view_staff_details',
  'employee_operating_system_view',
  'employee_operating_system_manage',
  'create_team_member',
  'edit_team_member',
  'view_schedule',
  'manage_schedule',
  'view_attendance_leaves',
  'record_attendance',
  'create_leave_request',
  'approve_leave_request',
  'manage_time_off',
  'view_points',
  'manage_points',
  'approve_points',
  'create_reward',
  'create_deduction',
  'export_points_report',
  'view_salary_calculator',
  'manage_payroll',
  'view_reviews',
  'add_reviews',
  'edit_reviews',
  'approve_reviews',
  'view_medicines',
  'manage_medicines',
  'view_stagnant_medicines',
  'manage_stagnant_medicines',
  'view_incentive_medicines',
  'view_inventory',
  'manage_inventory',
  'view_shortages',
  'manage_shortages',
  'view_expiry_tracker',
  'view_delivery',
  'view_delivery_reports',
  'view_analytics',
  'view_analytics_sales',
  'view_sales_reports',
  'export_sales_reports',
  'view_invoices',
  'view_operations',
  'view_supplies',
  'view_incentives',
  'view_quarterly_incentives',
  'view_penalty_management',
  'view_settings',
  'manage_whatsapp_capture',
];

const CS_MANAGER_BASE = [
  'view_dashboard',
  'view_branch_dashboard',
  'view_customers',
  'view_customer_details',
  'create_customer',
  'edit_customer',
  'view_customer_360',
  'view_customer_service',
  'create_followup',
  'edit_followup',
  'close_followup',
  'assign_followup',
  'whatsapp_customer',
  'customer_welcome_messages_view',
  'customer_welcome_messages_create',
  'customer_welcome_messages_update',
  'view_customer_requests',
  'manage_customer_requests',
  'view_customer_incubation',
  'manage_customer_incubation',
  'view_crm',
  'view_cashback',
  'manage_cashback',
  'view_loyalty_tiers',
  'manage_loyalty_tiers',
  'view_team',
  'view_staff_details',
  'employee_operating_system_view',
  'employee_operating_system_manage',
  'view_reviews',
  'add_reviews',
  'edit_reviews',
  'approve_reviews',
  'view_points',
  'view_salary_calculator',
  'view_analytics',
  'view_analytics_sales',
  'view_activity_log',
  'view_schedule',
  'view_shift_performance',
  'create_leave_request',
  'record_attendance',
  'manage_whatsapp_capture',
];

const SHIFT_SUPERVISOR_BASE = [
  'view_dashboard',
  'view_shift_performance',
  'create_shift_evaluation',
  'edit_shift_evaluation',
  'view_customers',
  'view_customer_details',
  'view_customer_360',
  'view_customer_service',
  'view_customer_requests',
  'manage_customer_requests',
  'create_followup',
  'edit_followup',
  'whatsapp_customer',
  'view_team',
  'view_schedule',
  'view_attendance_leaves',
  'create_leave_request',
  'record_attendance',
  'view_points',
  'create_reward',
  'create_deduction',
  'view_reviews',
  'add_reviews',
  'view_medicines',
  'view_stagnant_medicines',
  'view_delivery',
  'view_activity_log',
];

const PHARMACIST_BASE = [
  'view_dashboard',
  'view_doctor_dashboard',
  'view_own_performance',
  'view_customers',
  'view_customer_details',
  'view_customer_service',
  'view_customer_requests',
  'manage_customer_requests',
  'create_followup',
  'whatsapp_customer',
  'view_customer_360',
  'view_schedule',
  'create_leave_request',
  'record_attendance',
  'view_points',
  'view_reviews',
  'view_analytics_sales',
  'view_medicines',
  'view_stagnant_medicines',
  'view_incentive_medicines',
  'view_expiry_tracker',
];

const CUSTOMER_SERVICE_BASE = [
  'view_dashboard',
  'view_customers',
  'view_customer_details',
  'create_customer',
  'edit_customer',
  'view_customer_360',
  'view_customer_service',
  'create_followup',
  'edit_followup',
  'close_followup',
  'whatsapp_customer',
  'customer_welcome_messages_view',
  'customer_welcome_messages_create',
  'view_customer_requests',
  'view_customer_incubation',
  'view_crm',
  'view_cashback',
  'view_loyalty_tiers',
  'view_reviews',
  'add_reviews',
  'view_points',
  'view_activity_log',
  'create_leave_request',
  'record_attendance',
  'manage_whatsapp_capture',
];

const DELIVERY_BASE = ['view_dashboard', 'view_delivery', 'create_leave_request', 'record_attendance'];

const ASSISTANT_BASE = ['view_dashboard', 'create_leave_request', 'record_attendance', 'view_schedule', 'view_points'];

// مدير المشتريات: نطاق تشغيلي بحت (مخزون/موردين/مشتريات/نواقص/مستلزمات وتقاريرها)،
// وليس نسخة من صلاحيات مدير الفروع الشاملة. لا يشمل بيانات العملاء أو التقييمات
// أو النقاط أو الرواتب أو إدارة الفريق — دي خارج نطاق دوره.
const PROCUREMENT_MANAGER_BASE = [
  'view_dashboard',
  'view_dashboard_stats',
  'view_inventory',
  'manage_inventory',
  'view_shortages',
  'manage_shortages',
  'view_supplies',
  'manage_supplies',
  'view_purchases',
  'manage_purchases',
  'view_medicines',
  'manage_medicines',
  'view_expiry_tracker',
  'view_stagnant_medicines',
  'view_operations',
  'manage_operations',
  'view_analytics',
  'view_data_health',
];

// مركز المهام والتنبيهات (/operations-center) مساحة ذاتية لكل موظف، فـ view_operations
// تُمنح لكل الأدوار هنا في المصدر الوحيد للصلاحيات. صفحات التشغيل الإدارية الأخرى تبقى خلف
// صلاحياتها المتخصصة (manage_operations / view_inventory) في ROUTE_PERMISSION_MAP.
function withSelfServiceOperations(permissions: string[]): string[] {
  return permissions.includes('*') || permissions.includes('view_operations')
    ? permissions
    : [...permissions, 'view_operations'];
}

const BASE_ROLE_PERMISSION_PRESETS: Record<RoleKey, string[]> = {
  general_manager: ALL,
  executive_manager: MANAGER_BASE,
  branches_manager: ALL,
  procurement_manager: PROCUREMENT_MANAGER_BASE,
  branch_manager: BRANCH_MANAGER_BASE,
  customer_service_manager: CS_MANAGER_BASE,
  shift_supervisor_morning: SHIFT_SUPERVISOR_BASE,
  shift_supervisor_evening: SHIFT_SUPERVISOR_BASE,
  pharmacist: PHARMACIST_BASE,
  inventory_assistant: [
    'view_dashboard',
    'view_medicines',
    'manage_medicines',
    'view_inventory',
    'manage_inventory',
    'view_shortages',
    'manage_shortages',
    'view_expiry_tracker',
    'view_purchases',
    'view_activity_log',
    'create_leave_request',
    'record_attendance',
  ],
  customer_service: CUSTOMER_SERVICE_BASE,
  assistant: ASSISTANT_BASE,
  cleaning_supervisor: ['view_dashboard', 'view_operations', 'record_attendance', 'create_leave_request'],
  delivery: DELIVERY_BASE,
};

function buildRolePermissionPresets(): Record<RoleKey, string[]> {
  return Object.fromEntries(
    Object.entries(BASE_ROLE_PERMISSION_PRESETS).map(([role, permissions]) => [role, withSelfServiceOperations(permissions)])
  ) as Record<RoleKey, string[]>;
}

// Pure so bundles that never read role presets (the server refresh API) tree-shake them away.
export const ROLE_PERMISSION_PRESETS: Record<RoleKey, string[]> = /* @__PURE__ */ buildRolePermissionPresets();

export function getDefaultPermissionsForRole(role?: string | null): Record<string, boolean> {
  const key = normalizeRole(role);
  const preset = ROLE_PERMISSION_PRESETS[key] || ASSISTANT_BASE;
  if (preset.includes('*')) return Object.fromEntries(ALL_PERMISSION_KEYS.map((p) => [p, true]));
  return Object.fromEntries(preset.map((p) => [p, true]));
}

export function mergePermissions(
  ...maps: Array<Record<string, boolean> | null | undefined>
): Record<string, boolean> {
  const merged: Record<string, boolean> = {};
  for (const map of maps) {
    if (!map) continue;
    for (const [key, value] of Object.entries(map)) {
      merged[key] = value === true;
    }
  }
  return merged;
}

/**
 * التحقق من صلاحية محددة لمستخدم (يأخذ دوره + صلاحياته المخصصة)
 */
export function hasPermission(
  roleOrUser:
    | string
    | { role?: string | null; permissions?: Record<string, boolean> | null }
    | null
    | undefined,
  permission: string
): boolean {
  if (!permission) return true;

  let role: string | null | undefined;
  let customPermissions: Record<string, boolean> | null | undefined;

  if (typeof roleOrUser === 'string') {
    role = roleOrUser;
  } else {
    role = roleOrUser?.role;
    customPermissions = roleOrUser?.permissions;
  }

  // مدير عام لديه كل الصلاحيات
  if (normalizeRole(role) === 'general_manager') return true;

  // الصلاحيات الافتراضية للدور
  const roleDefaults = getDefaultPermissionsForRole(role);
  // الصلاحيات المدمجة (الافتراضية + المخصصة)
  const merged = mergePermissions(roleDefaults, customPermissions);

  if (merged['*'] === true || merged[permission] === true) return true;

  // Backward-compat: check legacy aliases
  return LEGACY_ALIASES[permission]?.some((alias) => merged[alias] === true) ?? false;
}

/**
 * يُعيد true إذا كان المستخدم يملك أي صلاحية من القائمة
 */
export function hasAnyPermission(
  user: { role?: string | null; permissions?: Record<string, boolean> | null } | null | undefined,
  permissions: string[]
): boolean {
  return permissions.some((p) => hasPermission(user, p));
}

/**
 * يُعيد true إذا كان المستخدم يملك كل الصلاحيات في القائمة
 */
export function hasAllPermissions(
  user: { role?: string | null; permissions?: Record<string, boolean> | null } | null | undefined,
  permissions: string[]
): boolean {
  return permissions.every((p) => hasPermission(user, p));
}

// ─────────────────────────────────────────────────────────────
// LEGACY ALIASES — للتوافق مع الكود القديم فقط
// ─────────────────────────────────────────────────────────────
const LEGACY_ALIASES: Record<string, string[]> = {
  // Current page permissions → canonical snake_case permissions
  'page.dashboard.view': ['view_dashboard'],
  'page.customers.view': ['view_customers', 'view_customer_service'],
  'page.customer_service.view': ['view_customer_service', 'create_followup', 'edit_followup'],
  'page.customer_service.manage': ['view_customer_service', 'create_followup', 'edit_followup', 'assign_followup'],
  'page.customer_data_review.view': ['view_customer_service', 'edit_customer'],
  'page.crm.view': ['view_crm', 'view_customer_service'],
  'page.incubation.view': ['view_customer_incubation', 'view_customer_service'],
  'page.customer_cashback.view': ['view_cashback', 'view_loyalty_tiers'],
  'page.reviews.view': ['view_reviews'],
  'view_conversation_evaluations': ['view_reviews'],
  'view_conversation_reviews': ['view_reviews'],
  'evaluate_conversations': ['view_reviews'],
  'manage_conversation_evaluations': ['edit_reviews', 'approve_reviews', 'delete_reviews'],
  'page.team.view': ['view_team'],
  'page.schedule.view': ['view_schedule'],
  'page.time_off.view': ['view_attendance_leaves'],
  'page.shift_notes.view': ['view_shift_performance', 'view_schedule'],
  'page.staff_accounts.view': ['view_staff_accounts'],
  'page.analytics.view': ['view_analytics', 'view_analytics_sales'],
  'page.points.view': ['view_points'],
  'page.invoices.view': ['view_invoices', 'view_invoice_import'],
  'page.delivery.view': ['view_delivery'],
  'page.activity_log.view': ['view_activity_log', 'view_activity_logs'],
  'page.stagnant_medicines.view': ['view_stagnant_medicines', 'view_medicines'],
  'page.incentive_medicines.view': ['view_incentive_medicines', 'view_medicines'],
  'page.branch_cleaning.view': ['view_operations', 'view_branch_inspection'],
  'staff_accounts.action.permissions': ['manage_permissions', 'view_roles_permissions'],
  'customers.action.import': ['import_customers'],
  'customer_service.section.daily_followups': ['view_customer_service', 'create_followup'],
  'customer_service.section.whatsapp_templates': ['view_customer_service', 'whatsapp_customer'],

  // Old view_ names that may still exist
  view_customer_service: ['view_customer_service'],
  manage_followups: ['create_followup', 'edit_followup', 'close_followup'],
  manage_user_permissions: ['manage_permissions'],
  view_points_rewards: ['view_points'],
  view_attendance_leaves: ['view_attendance_leaves', 'view_leaves', 'manage_leaves', 'attendance_leaves'],
  view_leaves: ['view_attendance_leaves'],
  manage_leaves: ['manage_time_off', 'approve_leave_request'],
  attendance_leaves: ['view_attendance_leaves'],
  view_analytics_sales: ['view_analytics_sales'],
  add_conversation_review: ['add_reviews'],
  manage_permissions: ['manage_permissions'],
};
export const ROUTE_PERMISSION_MAP: Record<string, string | string[]> = {
  '/': 'view_dashboard',
  '/customer-service-dashboard': ['view_branch_dashboard', 'view_executive_dashboard'],
  '/data-health': 'view_data_health',
  '/operations-center': 'view_operations',
  '/quarterly-incentives': 'view_quarterly_incentives',
  '/customers': 'view_customers',
  '/customer-360': 'view_customer_360',
  '/customers/import': ['view_customer_360', 'import_customers'],
  '/customer-service': 'view_customer_service',
  '/customer-requests': 'view_customer_requests',
  '/customer-data-review': 'view_customer_details',
  '/crm': 'view_crm',
  '/incubation': 'view_customer_incubation',
  '/customer-welcome': 'customer_welcome_messages_view',
  '/customer-coding': 'view_customer_service',
  '/customer-service-tasks': ['customer_service_daily_tasks', 'customer_service_daily_tasks_manage'],
  '/held-invoices': 'customer_service_daily_tasks_manage',
  '/customer-service-report': 'customer_service_daily_tasks_manage',
  '/customer-service-lead': 'customer_service_daily_tasks_manage',
  '/quick-replies': 'whatsapp_customer',
  '/doctor-competition': 'view_doctor_dashboard',
  '/customer-cashback': 'view_cashback',
  '/loyalty-tiers': 'view_loyalty_tiers',
  '/refill-reminders': 'view_customers',
  '/customer-health': 'view_customer_details',
  '/reviews': 'view_reviews',
  '/whatsapp-analytics': 'view_reviews',
  // WhatsApp capture and sales-intelligence QA tools (owner decision 2026-10-28): branch manager,
  // customer service, branches manager and general manager. Every change is audited in the database.
  '/whatsapp-smart-folder-watcher': 'manage_whatsapp_capture',
  '/sales-intelligence/qa': 'manage_whatsapp_capture',
  '/whatsapp-folder-watcher': 'manage_whatsapp_capture',
  '/whatsapp-followup-requests': 'view_reviews',
  '/whatsapp-doctor-performance': 'view_reviews',
  '/whatsapp-customer-history': 'view_reviews',
  '/whatsapp-lost-opportunities': 'view_reviews',
  '/whatsapp-branch-comparison': 'view_reviews',
  // Also role-guarded in App.tsx: the general manager alone.
  '/review-pages': 'view_executive_dashboard',
  // المدير العام، ومسئولة خدمة العملاء بصفحة تانية خالص (YoussefRoute في App.tsx).
  '/youssef': ['view_executive_dashboard', 'customer_service_daily_tasks_manage'],
  '/team': 'view_team',
  '/staff': 'view_team',
  '/staff/:id': 'view_staff_details',
  '/schedule': 'view_schedule',
  '/time-off': ['view_attendance_leaves'],
  '/my-attendance': 'record_attendance',
  '/hr-workforce': 'view_attendance_leaves',
  '/hr-staff-milestones': 'view_attendance_leaves',
  '/hr-data-quality': 'view_attendance_leaves',
  '/hr-settings': 'view_attendance_leaves',
  '/attendance-report': ['view_attendance_leaves', 'record_attendance'],
  '/hr-reports': 'view_attendance_leaves',
  '/attendance': ['view_attendance_leaves', 'record_attendance'],
  '/shift-notes': 'view_schedule',
  '/shift-performance': 'view_shift_performance',
  '/doctor-dashboard': 'view_doctor_dashboard',
  '/staff-dashboard': 'view_team',
  '/employee-kpi': 'view_team',
  '/employee-operating-system': 'employee_operating_system_view',
  '/staff-accounts': 'view_staff_accounts',
  '/staff-duplicate-audit': 'view_staff_accounts',
  '/roles-permissions': 'view_roles_permissions',
  '/analytics': 'view_analytics',
  '/analytics-sales': 'view_analytics',
  '/reports': 'view_sales_reports',
  '/monthly-report-360': ['view_sales_reports', 'view_doctor_dashboard'],
  '/supplier-performance': 'view_purchases',
  '/purchases': 'view_purchases',
  '/purchase-returns': 'view_purchases',
  '/purchase-cycle-report': 'view_purchases',
  '/procurement': 'view_procurement_workspace',
  '/purchase-review': 'view_purchases',
  '/purchase-problems': 'view_purchases',
  '/uncoded-invoices': 'view_sales_reports',
  '/inventory-stock': 'view_purchases',
  '/stock-liberation': 'view_purchases',
  '/supplier-accounts': 'view_purchases',
  '/purchase-order-log': 'view_purchases',
  '/shift-handovers': ['view_purchases', 'manage_schedule'],
  '/staff-payroll': 'manage_payroll',
  '/incentive-governance': 'manage_incentives',
  '/payroll': 'view_salary_calculator',
  '/invoices': ['view_invoices', 'view_invoice_import'],
  '/internal-codes': 'view_sales_reports',
  '/returns': 'view_invoices',
  '/points': 'view_points',
  '/penalty-incentive': 'view_penalty_management',
  '/delivery': 'view_delivery',
  '/branch-comparison': 'view_branch_comparison',
  '/branch-inspection': 'view_branch_inspection',
  '/shortages': 'view_shortages',
  '/stagnant-medicines': 'view_stagnant_medicines',
  '/incentive-medicines': 'view_incentive_medicines',
  '/medicine-expiry': 'view_expiry_tracker',
  '/expiry-discounts': 'view_expiry_tracker',
  '/stock-alerts': 'view_inventory',
  '/shelf-organization': 'view_inventory',
  '/inventory-counts': 'view_inventory',
  '/supplies': 'view_supplies',
  '/accessories': ['view_inventory', 'manage_operations'],
  '/offers': 'manage_operations',
  '/stories': 'manage_operations',
  '/training': 'manage_operations',
  '/daily-command': 'view_dashboard',
  '/consolidated-reports': 'view_dashboard',
  '/daily-target': 'view_dashboard',
  '/today-brief': 'view_dashboard',
  '/activity-log': 'view_activity_log',
  '/customer-import': 'import_customers',
  '/customer-incubation': 'view_customer_incubation',
  '/customer-points-ledger': 'view_points',
  '/customer-service-credit': 'view_customer_service',
  '/welcome-messages': 'customer_welcome_messages_view',
  '/diagnostics': 'view_diagnostics',
  '/evaluation-rules': 'manage_evaluation_rules',
  '/evaluation-lab': 'manage_evaluation_rules',
  // مراجعة فواتير الكاميرا: الإدارة، أو مسئولة خدمة العملاء بمفتاح الكاميرا بس (من غير قواعد التقييم).
  '/weekly-reviews': ['manage_evaluation_rules', 'evaluation_camera_reviews'],
  // صفحات كانت من غير أي فحص صلاحية لأنها مش موجودة في الخريطة أصلًا —
  // ده كان بيخلي أي حساب مسجّل دخول (بما فيهم الدكاترة) يقدر يفتحها لو عرف الرابط،
  // مع إنها صفحات إدارية بحتة أو مراجعة مجمّعة لأداء كل الدكاترة.
  '/branch-checklist-review': 'view_team',
  '/customer-monthly-performance': 'view_analytics',
  '/daily-manager-checklist': 'view_team',
  '/doctor-quality-summary': 'view_team',
  '/monthly-incentive-report': 'view_team',
  '/performance-pillars': 'view_team',
  '/staff-monthly-evaluation': 'view_team',
  '/weekly-evaluation': 'view_team',
  // صفحات ذاتية (أي حد يقدر يستخدمها لنفسه) — بس لازم تفضل مربوطة بتسجيل دخول
  // وصلاحية أساسية موجودة عند كل الأدوار عشان الفحص يفضل واحد ومتسق في كل مكان.
  '/my-daily-checklist': 'view_dashboard',
  '/assistant-operational-log': 'view_dashboard',
  '/assistant-operational-bonus': 'manage_incentives',
  '/pharmacy-zone-tasks': 'view_dashboard',
  '/purchase-invoice-accuracy': 'view_dashboard',
  '/purchase-invoice-entry': 'view_dashboard',
  '/purchase-invoice-review': 'view_team',
  '/point-appeals': 'view_points',
};

// Where a role lands when it opens "/" without access to the executive dashboard. Every target
// must be a route the role is allowed to open (covered by applicationPermissions.test.ts).
const ROLE_LANDING_PATHS: Partial<Record<RoleKey, string>> = {
  delivery: '/delivery',
  cleaning_supervisor: '/my-daily-checklist',
  inventory_assistant: '/inventory-counts',
  customer_service: '/customer-service',
  customer_service_manager: '/customer-service-dashboard',
  procurement_manager: '/purchase-review',
};

export function getRoleLandingPath(role: unknown): string | null {
  return ROLE_LANDING_PATHS[normalizeRole(role)] ?? null;
}

export function getRoutePermissions(pathname: string): string[] | undefined {
  const exact = ROUTE_PERMISSION_MAP[pathname];
  if (exact) return Array.isArray(exact) ? exact : [exact];
  if (pathname.startsWith('/staff/')) return ['view_staff_details'];
  // كانت /customers/:id و /customer-health/:id بدون أي فحص صلاحية (مطابقة الاستثناء
  // فقط، ولا يوجد مسار ثابت /customer-health أصلًا) — أي حساب مسجّل دخول كان يقدر
  // يفتح ملف أي عميل كامل مباشرة لو عرف الرابط، بغض النظر عن دوره.
  if (pathname.startsWith('/customers/')) return ['view_customer_360'];
  if (pathname.startsWith('/customer-health/')) return ['view_customer_details'];
  if (pathname.startsWith('/weekly-evaluation/')) return ['view_team'];
  if (pathname.startsWith('/sales-intelligence/qa/')) return ['manage_whatsapp_capture'];
  return undefined;
}

// HR navigation and direct URL access share one role boundary. Database RPCs
// still enforce their own staff/branch authorization.
const HR_CENTER_ROLES = ['general_manager', 'executive_manager', 'branches_manager', 'branch_manager'];
const HR_SETTINGS_ROLES = ['general_manager', 'executive_manager', 'branches_manager'];
const HR_ROUTE_ROLES: Record<string, string[]> = {
  '/hr-workforce': HR_CENTER_ROLES,
  '/hr-staff-milestones': HR_CENTER_ROLES,
  '/hr-data-quality': HR_CENTER_ROLES,
  '/hr-settings': HR_SETTINGS_ROLES,
};

export function canAccessHRRoute(pathname: string, role: unknown): boolean {
  const allowed = HR_ROUTE_ROLES[pathname];
  return !allowed || allowed.includes(normalizeRole(role));
}

// «بصمات د وائل» opens for two staff accounts only: the general manager (د/ معاذ) and Dr. Wael. Mirrors
// dr_wael_fingerprints_viewers_v1; the database refuses every other account whatever this says.
export const DR_WAEL_FINGERPRINTS_PATH = '/dr-wael-fingerprints';
// «تقارير شكري»: the consolidated reports limited to فرع شكري (get_dr_wael_shokry_report_v1), same two accounts.
export const DR_WAEL_SHOKRY_REPORTS_PATH = '/dr-wael-shokry-reports';
const DR_WAEL_ACCOUNT = 'e1454077-98eb-4f54-8fa8-2e4094991435';
// «تسليم الشيفت»: one shared account per branch, plus the general manager. Mirrors branch_shift_scope_v1
// (migration 20261231100000); the database gives each shared account its own branch whatever the page asks for.
export const BRANCH_SHIFT_PATH = '/branch-shift';
const BRANCH_SHIFT_ACCOUNTS: Record<string, string> = {
  'b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a01': 'فرع شكري',
  'b5a1f0c2-1d7e-4c3a-9a51-5b0c7e2d1a02': 'فرع الشامي',
};
export const BRANCH_SHIFT_ROLE = 'branch_shift';
export function branchShiftAccountBranch(accountId: unknown): string | null {
  return BRANCH_SHIFT_ACCOUNTS[String(accountId || '').trim().toLowerCase()] ?? null;
}
const ACCOUNT_ROUTE_ACCOUNTS: Record<string, string[]> = {
  [BRANCH_SHIFT_PATH]: ['748fad73-5aab-4e61-bfd6-8be299af8aa9', ...Object.keys(BRANCH_SHIFT_ACCOUNTS)],
  [DR_WAEL_FINGERPRINTS_PATH]: ['748fad73-5aab-4e61-bfd6-8be299af8aa9', DR_WAEL_ACCOUNT],
  [DR_WAEL_SHOKRY_REPORTS_PATH]: ['748fad73-5aab-4e61-bfd6-8be299af8aa9', DR_WAEL_ACCOUNT],
};
// Accounts kept out of a route their role would open. Mirrors accountant_report_vault_only_v1: Dr. Wael reads
// the accountant book of فرع شكري only, so the full «التقارير المجمعة» is closed to him.
const ACCOUNT_ROUTE_EXCLUDED: Record<string, string[]> = {
  '/consolidated-reports': [DR_WAEL_ACCOUNT],
};

// Accounts that open only the listed routes, whatever their role grants. Dr. Wael works three pages: the
// dashboard locked to فرع شكري, «بصمات د وائل» and «تقارير شكري».
const ACCOUNT_ROUTE_ONLY: Record<string, string[]> = {
  '3ce8b0bd-6bc2-4d33-948d-9bb55933e650': ['/procurement'],
  ...Object.fromEntries(Object.keys(BRANCH_SHIFT_ACCOUNTS).map((id) => [id, [BRANCH_SHIFT_PATH]])),
  [DR_WAEL_ACCOUNT]: ['/', DR_WAEL_FINGERPRINTS_PATH, DR_WAEL_SHOKRY_REPORTS_PATH],
};
// The dashboard branch an account is locked to, ignoring its staff account's own branch.
const ACCOUNT_DASHBOARD_BRANCH: Record<string, string> = {
  [DR_WAEL_ACCOUNT]: 'فرع شكري',
};

export function accountDashboardBranch(accountId: unknown): string | null {
  return ACCOUNT_DASHBOARD_BRANCH[String(accountId || '').trim().toLowerCase()] ?? null;
}

function accountRoutes(accountId: unknown) {
  return ACCOUNT_ROUTE_ONLY[String(accountId || '').trim().toLowerCase()];
}

// A sole destination is also the landing page for root visits and old bookmarks.
// It never grants the permission required by the destination.
export function singleAccountRoute(accountId: unknown): string | null {
  const routes = accountRoutes(accountId);
  return routes?.length === 1 ? routes[0] : null;
}

export function canAccessAccountRoute(pathname: string, accountId: unknown): boolean {
  const account = String(accountId || '').trim().toLowerCase();
  const only = accountRoutes(account);
  if (only && !only.includes(pathname)) return false;
  if (ACCOUNT_ROUTE_EXCLUDED[pathname]?.includes(account)) return false;
  const allowed = ACCOUNT_ROUTE_ACCOUNTS[pathname];
  return !allowed || allowed.includes(account);
}

// Matches dawaa_can_manage_biometric_mapping_v1 in the database. The legacy
// "admin" alias normalizes to general_manager for navigation, but that raw
// database role is not granted biometric operations.
export function canManageBiometricOperations(role: unknown): boolean {
  return ['general_manager', 'executive_manager', 'branches_manager'].includes(String(role || ''));
}

// Mirrors dawaa_whatsapp_deletion_actor_v1: soft delete/restore of WhatsApp cases and
// conversations belongs to the raw general_manager (or legacy admin) staff role only. The
// database is the authority; this only decides whether the buttons are shown.
export function canManageWhatsAppDeletions(role: unknown): boolean {
  return ['general_manager', 'admin'].includes(String(role || '').trim().toLowerCase());
}
