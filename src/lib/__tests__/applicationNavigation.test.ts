import { leadPagesStarted } from '@/lib/customerServiceTasks/leadStart';
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import {
  BRANCH_MANAGER_GROUPS,
  CS_LEAD_GROUPS,
  GROUPS,
  PHARMACIST_GROUPS,
  activeItem,
  isNavItemVisible,
  menuGroupsFor,
  type NavGroup,
} from '@/components/layout/SidebarBase';
import { ASSISTANT_GROUPS, assistantGroupsFor, pathIsActive } from '@/components/layout/AssistantSidebar';
import { ROLES, canAccessAccountRoute, hasPermission, singleAccountRoute } from '@/lib/core/permissionSystem';
import { normalizeArabic, searchNavItems } from '@/lib/navigation/navSearch';

const root = resolve(__dirname, '../../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
const appSource = read('src/App.tsx');
const appRoutes = new Set([...appSource.matchAll(/path="([^"]+)"/g)].map((match) => match[1]));

const basePath = (path: string) => path.split('?')[0];

describe('review pages', () => {
  it('guards both review routes for the general manager alone', () => {
    for (const path of ['/review-pages', '/review-pages/:slug']) {
      const route = appSource.slice(appSource.indexOf(`path="${path}"`)).split('/>\n      <Route')[0];
      expect(route).toContain('<GeneralManagerRoute>');
    }
    expect(appSource).toContain("normalizeRole(user?.role) !== 'general_manager'");
  });

  it('lists every restored page exactly once', () => {
    const source = read('src/pages/OwnerReviewPages.tsx');
    const imports = [...source.matchAll(/import\('@\/pages\/([A-Za-z0-9]+)'\)/g)].map((match) => match[1]);
    expect(imports).toHaveLength(7);
    expect(new Set(imports).size).toBe(7);
    for (const name of imports) expect(existsSync(resolve(root, `src/pages/${name}.tsx`))).toBe(true);
  });
});

function routeExists(path: string) {
  const base = basePath(path);
  if (appRoutes.has(base)) return true;
  return [...appRoutes].some((route) => {
    if (!route.includes(':')) return false;
    const pattern = new RegExp(`^${route.replace(/:[^/]+/g, '[^/]+')}$`);
    return pattern.test(base);
  });
}

function visibleGroups(role: string): NavGroup[] {
  const user = { role, permissions: {} };
  const checkPermission = (permission: string) => hasPermission(user, permission);
  const privileged = ['general_manager', 'executive_manager', 'branches_manager'].includes(role);
  const pharmacistView =
    ['pharmacist', 'shift_supervisor_morning', 'shift_supervisor_evening'].includes(role) &&
    !checkPermission('view_executive_dashboard');
  const menu = menuGroupsFor(role, pharmacistView);
  return [...menu.main, ...menu.more]
    .filter((group) => group.title !== 'التوصيل')
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        isNavItemVisible(item, { rawRole: role, role, privileged, checkPermission })
      ),
    }))
    .filter((group) => group.items.length > 0);
}

const LEGACY_WHATSAPP_ROUTES = [
  '/whatsapp-folder-watcher',
  '/whatsapp-followup-requests',
  '/whatsapp-doctor-performance',
  '/whatsapp-customer-history',
  '/whatsapp-lost-opportunities',
  '/whatsapp-branch-comparison',
];

describe('customer service lead menu (د علياء)', () => {
  const lead = { role: 'pharmacist', permissions: {} };
  const extra = new Set(['customer_service_daily_tasks_manage', 'evaluation_camera_reviews', 'add_reviews']);
  const checkPermission = (key: string) => extra.has(key) || hasPermission(lead, key);
  const visible = (started = false) =>
    menuGroupsFor('pharmacist', true, true, started)
      .main.map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          isNavItemVisible(item, { rawRole: 'pharmacist', role: 'pharmacist', privileged: false, checkPermission })
        ),
      }))
      .filter((group) => group.items.length);

  it('shows the same three sections as her page and the camera, then the branch days', () => {
    // Owner 2026-12-10 «بذكاء مش كمية»: today, customers, team (its pages in a second row on the page), camera.
    expect(visible().map((group) => group.title)).toEqual(['خدمة العملاء', 'أيام الفرع']);
    expect(visible()[0].items.map((item) => item.path)).toEqual([
      '/customer-service-tasks?tab=lead',
      '/customer-service-tasks?tab=customers',
      '/customer-service-tasks?tab=reports',
      '/youssef',
      '/reviews',
      '/weekly-reviews',
    ]);
  });

  it('shows the camera review and hides the doctor incentive pages', () => {
    const paths = visible().flatMap((group) => group.items.map((item) => item.path));
    expect(paths).toContain('/weekly-reviews');
    expect(paths).toContain('/customer-service-tasks?tab=reports');
    expect(paths).not.toContain('/customers');
    // Simple menu (owner 2026-12-06): the rest opens from «صفحات تانية» on her board.
    for (const hidden of ['/customer-service-tasks?tab=incubation', '/customer-service-tasks?tab=conversations', '/customer-service-report'])
      expect(paths).not.toContain(hidden);
    for (const hidden of ['/stagnant-medicines', '/incentive-medicines', '/points', '/monthly-report-360'])
      expect(paths).not.toContain(hidden);
  });

  it('opens on her new page from 2 January, with the reviews and the camera inside it', () => {
    expect(leadPagesStarted('2027-01-01')).toBe(false);
    expect(leadPagesStarted('2027-01-02')).toBe(true);
    expect(visible(true).map((group) => group.title)).toEqual(['خدمة العملاء', 'أيام الفرع']);
    expect(visible(true)[0].items.map((item) => item.path)).toEqual([
      '/customer-service-lead',
      '/customer-service-tasks?tab=customers',
      '/customer-service-tasks?tab=reports',
      '/youssef',
    ]);
  });

  it('other pharmacists keep the doctor menu without customer service', () => {
    const paths = menuGroupsFor('pharmacist', true).main.flatMap((group) => group.items.map((item) => item.path));
    // 2026-12-09: the stagnant medicines page was retired (its table never held a row).
    expect(paths).toContain('/incentive-medicines');
    expect(paths.some((path) => path.startsWith('/customer-service-tasks'))).toBe(false);
  });
});

describe('application navigation consolidation', () => {
  const allNavPaths = [...GROUPS, ...PHARMACIST_GROUPS, ...CS_LEAD_GROUPS].flatMap((group) =>
    group.items.map((item) => item.path)
  );

  it('every nav entry points to a registered route', () => {
    const missing = allNavPaths.filter((path) => !routeExists(path));
    expect(missing).toEqual([]);
  });

  it('no role sees the same page twice in its sidebar', () => {
    for (const { key } of ROLES) {
      const paths = visibleGroups(key).flatMap((group) => group.items.map((item) => item.path));
      const duplicates = paths.filter((path, index) => paths.indexOf(path) !== index);
      expect(duplicates).toEqual([]);
    }
  });

  it('the attendance center is one nav entry; its tabs live inside the page', () => {
    const attendance = allNavPaths.filter((path) => basePath(path) === '/attendance-report');
    expect(attendance).toEqual(['/attendance-report']);
    expect(read('src/pages/AttendanceReport.tsx')).toMatch(/const TAB_ALIASES/);
  });

  it('the quick follow-up modal is an action, not a nav entry', () => {
    expect(allNavPaths.filter((path) => path.includes('quickFollowup'))).toEqual([]);
  });

  it('retired WhatsApp addresses forward to the page that replaced them, out of the menu', () => {
    for (const route of LEGACY_WHATSAPP_ROUTES) {
      expect(appSource).toMatch(new RegExp(`path="${route}" element=\\{<CompatibilityRedirect to="/`));
      expect(allNavPaths.map(basePath).includes(route)).toBe(false);
    }
  });

  it('keeps the canonical WhatsApp workflow in one ordered group', () => {
    const group = GROUPS.find((item) => item.title === 'واتساب وذكاء المبيعات');
    expect(group?.items.map((item) => item.path)).toEqual([
      '/whatsapp-smart-folder-watcher',
      '/sales-intelligence/qa',
      '/reviews',
      '/whatsapp-analytics',
    ]);
  });

  it('a tab-less item stays active on its in-page tabs unless a sibling owns the tab', () => {
    expect(activeItem('/attendance-report', '/attendance-report', '?tab=resolution', ['/attendance-report'])).toBe(true);
    const doctorNav = ['/doctor-dashboard', '/doctor-dashboard?tab=followups'];
    expect(activeItem('/doctor-dashboard', '/doctor-dashboard', '?tab=followups', doctorNav)).toBe(false);
    expect(activeItem('/doctor-dashboard?tab=followups', '/doctor-dashboard', '?tab=followups', doctorNav)).toBe(true);
    expect(activeItem('/doctor-dashboard', '/doctor-dashboard', '?tab=payroll', doctorNav)).toBe(true);
    expect(activeItem('/', '/customers', '', ['/'])).toBe(false);
  });

  it('retired alias paths forward to their canonical route', () => {
    expect(appSource).toMatch(/path="\/executive-2027" element=\{<CompatibilityRedirect to="\/" \/>\}/);
    expect(appSource).toMatch(
      /path="\/customer-service-classic" element=\{<CompatibilityRedirect to="\/customer-service" \/>\}/
    );
  });

  it('routes with no provisioned backend render a retired notice, never a failing fetch (APP-024)', () => {
    for (const route of ['/returns', '/today-brief']) {
      const start = appSource.indexOf(`path="${route}"`);
      const block = appSource.slice(start, appSource.indexOf('/>', appSource.indexOf('<RetiredSurfacePage', start)));
      expect(block).toMatch(/<RetiredSurfacePage/);
      expect(allNavPaths.map(basePath).includes(route)).toBe(false);
    }
    const appAndPages = [appSource, read('src/components/system/RetiredSurfacePage.tsx')].join('\n');
    expect(appAndPages).not.toMatch(/from\('return_orders'\)|rpc\('get_today_command_summary'/);
  });
});

describe('short menu per role', () => {
  const count = (groups: { items: unknown[] }[]) => groups.reduce((sum, group) => sum + group.items.length, 0);
  const paths = (role: string) => visibleGroups(role).flatMap((group) => group.items.map((item) => item.path));
  const assistantPaths = (permissions: string[], staffId = 'someone') =>
    assistantGroupsFor((permission) => permissions.includes(permission), staffId).flatMap((group) =>
      group.items.map((item) => item.path)
    );
  const everyPermission = [
    ...new Set(ASSISTANT_GROUPS.flatMap((group) => group.items.map((item) => item.permission as string))),
  ];
  const ALPHA = '82b9c2a1-6139-4b07-9937-ef80a6e926d8';

  it('keeps every role to a short list of pages', () => {
    expect(count(visibleGroups('pharmacist'))).toBeLessThanOrEqual(9);
    expect(count(visibleGroups('branch_manager'))).toBeLessThanOrEqual(9);
    expect(assistantPaths(everyPermission).length).toBeLessThanOrEqual(12);
  });

  it('swaps the follow-ups shortcut for the daily task sheet, not adds to it', () => {
    const withSheet = assistantPaths(everyPermission);
    expect(withSheet).toContain('/customer-service-tasks');
    expect(withSheet).not.toContain('/customer-service?quickFollowup=1');
    const withoutSheet = assistantPaths(everyPermission.filter((p) => p !== 'customer_service_daily_tasks'));
    expect(withoutSheet).toContain('/customer-service?quickFollowup=1');
    expect(withoutSheet).not.toContain('/customer-service-tasks');
  });

  it('builds the manager menu from the main one, with every page found', () => {
    const items = BRANCH_MANAGER_GROUPS.flatMap((group) => group.items);
    const main = GROUPS.flatMap((group) => group.items);
    // 2026-12-09: the stagnant and expiry pages were retired (the stagnant table never held a row).
    expect(items).toHaveLength(7);
    for (const item of items) expect(main).toContain(item);
  });

  it('opens top management on a short menu and loses no page behind it', () => {
    const paths = (groups: NavGroup[]) => groups.flatMap((group) => group.items.map((item) => item.path));
    for (const role of ['general_manager', 'executive_manager', 'branches_manager']) {
      const menu = menuGroupsFor(role, false);
      expect(new Set(paths(menu.main)).size).toBeLessThanOrEqual(27);
      expect(new Set([...paths(menu.main), ...paths(menu.more)])).toEqual(new Set(paths(GROUPS)));
      expect(paths(menu.main).filter((path) => paths(menu.more).includes(path))).toEqual([]);
      const titles = [...menu.main, ...menu.more].map((group) => group.title);
      expect(new Set(titles).size).toBe(titles.length);
    }
  });

  it('puts the daily pages first for top management, the only group open on arrival', () => {
    for (const role of ['general_manager', 'executive_manager', 'branches_manager']) {
      const menu = menuGroupsFor(role, false);
      expect(menu.main[0].title).toBe('يومي');
      expect(menu.open).toEqual(['يومي']);
      const daily = menu.main[0].items.map((item) => item.path);
      for (const path of ['/', '/invoices', '/customer-service-tasks', '/customer-requests', '/doctor-competition']) expect(daily).toContain(path);
      for (const path of ['/inventory-stock', '/stock-liberation', '/purchase-review']) expect(daily).toContain(path);
      // Owner 2026-11-27: the whole daily round in one group (stock file, stock liberation, purchases included).
      expect(new Set(daily).size).toBeLessThanOrEqual(12);
    }
    expect(menuGroupsFor('pharmacist', false).open).toBeUndefined();
  });

  it('keeps the pages a role has no other way to reach', () => {
    // 2026-12-09: the appeals page was retired (no appeal ever filed), so no menu carries it any more.
    expect(paths('pharmacist')).not.toContain('/point-appeals');
    expect(paths('pharmacist')).toContain('/monthly-report-360');
    // Owner 2026-11-14: the weekly points pages left the branch manager's menu (the monthly evaluation replaced them).
    expect(paths('branch_manager')).not.toContain('/point-appeals');
    expect(paths('branch_manager')).toContain('/monthly-report-360');
  });

  it('keeps the hidden pages as routes, so a link or a saved URL still opens', () => {
    for (const path of ['/quick-replies', '/welcome-messages', '/doctor-competition', '/customer-points-ledger', '/staff-payroll']) {
      expect(routeExists(path)).toBe(true);
    }
  });

  it('keeps the reviews and invoice accuracy pages off the assistant menus (open by link)', () => {
    // تقييم المحادثات مااتسجلش فيه حاجة من 26/11 (2026-12-10): برّه القايمة، والصفحة مفتوحة للفريق بالرابط.
    expect(assistantPaths(everyPermission)).not.toContain('/reviews');
    expect(assistantPaths(everyPermission)).not.toContain('/purchase-invoice-accuracy');
    expect(assistantPaths(everyPermission, ALPHA)).not.toContain('/reviews');
    expect(routeExists('/reviews')).toBe(true);
    // أخطاء تسجيل الفواتير بقت في مراجعة الصبح وتروح للمدير العام، فالصفحة دي برّه قايمتهم كمان.
    expect(assistantPaths(everyPermission, ALPHA)).not.toContain('/purchase-invoice-accuracy');
    expect(routeExists('/purchase-invoice-accuracy')).toBe(true);
    expect(assistantPaths(everyPermission, ALPHA)).not.toContain('/pharmacy-zone-tasks');
  });

  it('opens the customer service team on the daily sheet, with the old big pages off their menu', () => {
    const alpha = assistantPaths(everyPermission, ALPHA);
    expect(alpha[0]).toBe('/customer-service-tasks');
    for (const path of ['/assistant-operational-log', '/customer-service', '/customers']) {
      expect(alpha).not.toContain(path);
      expect(assistantPaths(everyPermission)).toContain(path);
      expect(routeExists(path)).toBe(true);
    }
    // The Base44-era purchases pages left every assistant's menu; purchases come from the ePlus files now.
    for (const path of ['/purchases', '/purchase-invoice-entry']) {
      expect(alpha).not.toContain(path);
      expect(assistantPaths(everyPermission)).not.toContain(path);
      expect(routeExists(path)).toBe(true);
    }
    // أربعة بس (2026-12-10): الشيت، مراجعة الصبح، نتيجتي، جدولي.
    expect(alpha).toEqual([
      '/customer-service-tasks',
      '/customer-service-tasks?tab=files',
      '/customer-service-tasks?tab=results',
      '/schedule',
    ]);
    expect(assistantPaths(everyPermission)).not.toContain('/customer-service-tasks?tab=results');
    // التشيك ليست بتاعتهم في أول الشيت نفسه.
    expect(alpha).not.toContain('/my-daily-checklist');
    expect(read('src/pages/CustomerServiceTasks.tsx')).toMatch(/<MorningChecklist/);
    expect(assistantPaths(everyPermission)).not.toContain('/customer-service-tasks?tab=competition');
    expect(read('src/pages/CustomerServiceTasks.tsx')).toMatch(/searchParams\.get\('tab'\)/);
    expect(alpha.length).toBeLessThanOrEqual(10);
  });

  it('lights up only the matching link when two links open the same page', () => {
    const siblings = ['/customer-service-tasks', '/customer-service-tasks?tab=competition'];
    expect(pathIsActive(siblings[0], '/customer-service-tasks', '', siblings)).toBe(true);
    expect(pathIsActive(siblings[1], '/customer-service-tasks', '', siblings)).toBe(false);
    expect(pathIsActive(siblings[0], '/customer-service-tasks', '?tab=competition', siblings)).toBe(false);
    expect(pathIsActive(siblings[1], '/customer-service-tasks', '?tab=competition', siblings)).toBe(true);
    expect(pathIsActive('/customers', '/customers/42', '', ['/customers'])).toBe(true);
  });

  it('lets the customer service team actually open every page on their menu', () => {
    const layout = read('src/components/layout/LayoutRuntime.tsx');
    const allowedBlock = layout.slice(layout.indexOf('TEAM_DAWAA_ASSISTANT_ALLOWED_PATHS = new Set(['));
    const allowed = [...new Set([...allowedBlock.slice(0, allowedBlock.indexOf(']);')).matchAll(/'([^']+)'/g)].map((m) => m[1]))];
    for (const path of assistantPaths(everyPermission, ALPHA)) expect(allowed).toContain(basePath(path));
  });

  it('limits only the assigned purchasing account to its one authorized workspace', () => {
    const account = '3ce8b0bd-6bc2-4d33-948d-9bb55933e650';
    const menu = (id: string, enabled = true) =>
      assistantGroupsFor((key) => enabled || key !== 'view_procurement_workspace', 'same-staff', id)
        .flatMap((group) => group.items.map((item) => item.path));
    expect(menu(account)).toEqual(['/procurement']);
    expect(menu(account, false)).toEqual([]);
    expect(singleAccountRoute(account)).toBe('/procurement');
    expect(canAccessAccountRoute('/procurement', account)).toBe(true);
    for (const path of ['/', '/points', '/schedule', '/my-daily-checklist', '/assistant-operational-log',
      '/pharmacy-zone-tasks', '/attendance-report', '/purchase-review', '/customer-requests']) {
      expect(canAccessAccountRoute(path, account)).toBe(false);
    }
    expect(singleAccountRoute('another-account')).toBe(null);
    expect(menu('another-account')).toContain('/schedule');
    expect(menu('another-account')).toContain('/points');
    expect(menu('another-account')).toContain('/procurement');
  });

  it('gives every assistant their own schedule and points', () => {
    const own = assistantGroupsFor((permission) => hasPermission('assistant', permission), 'someone').flatMap((group) =>
      group.items.map((item) => item.path)
    );
    expect(own).toContain('/schedule');
    expect(own).toContain('/points');
    expect(own).toHaveLength(5);
    expect(read('src/pages/Points.tsx')).toMatch(/isDoctorRole(user) || normalizeRole(user?.role) === 'assistant'/);
  });

  it('still narrows the short menu by the account permissions', () => {
    expect(assistantPaths(['view_dashboard'])).not.toContain('/purchases');
    expect(assistantPaths(['view_dashboard'])).not.toContain('/points');
    expect(assistantPaths(['view_dashboard'])).toContain('/my-daily-checklist');
  });
});

describe('sidebar page search', () => {
  const icon = () => null;
  const groups = [
    { title: 'يومي', items: [{ path: '/invoices', label: 'فواتير المبيعات', icon }, { path: '/customer-requests', label: 'طلبات العملاء', icon }] },
    { title: 'العملاء', items: [{ path: '/customer-requests', label: 'طلبات العملاء', icon }, { path: '/customers', label: 'العملاء', icon }] },
    { title: 'التقييم والمسابقة', items: [{ path: '/evaluation-lab', label: 'التقييم الشهري', icon }] },
  ];
  it('normalizes the way Arabic is typed quickly', () => {
    expect(normalizeArabic('الإدارة')).toBe('الاداره');
    expect(normalizeArabic('مُسابقـة ٢٠٢٦')).toBe('مسابقه 2026');
  });
  it('finds a page by part of its name, its group, or loose spelling, once', () => {
    expect(searchNavItems(groups, 'طلبات').map((hit) => hit.item.path)).toEqual(['/customer-requests']);
    expect(searchNavItems(groups, 'فاتوره').length).toBe(0);
    expect(searchNavItems(groups, 'فواتير').map((hit) => hit.item.path)).toEqual(['/invoices']);
    expect(searchNavItems(groups, 'المسابقة').map((hit) => hit.item.path)).toEqual(['/evaluation-lab']);
    expect(searchNavItems(groups, 'تقييم شهري').map((hit) => hit.item.path)).toEqual(['/evaluation-lab']);
    expect(searchNavItems(groups, '   ')).toEqual([]);
  });
  it('ranks a name that starts with the word above one that only contains it', () => {
    expect(searchNavItems(groups, 'العملاء').map((hit) => hit.item.path)).toEqual(['/customers', '/customer-requests']);
  });
});

describe('customer service team data scope', () => {
  // فريق خدمة العملاء شغله على الفرعين (canViewAllBranches = true)، بس ده للعملاء مش لبيانات زمايلهم.
  it('shows an assistant their own points only, without the all-staff exports', () => {
    const points = read('src/pages/Points.tsx');
    const choices = points.slice(points.indexOf('const staffChoices = useMemo('));
    expect(choices.indexOf("normalizeRole(user?.role) === 'assistant'")).toBeLessThan(choices.indexOf('if (canViewAllBranches(user)) return choices;'));
    expect(points).toMatch(/seesOwnPointsOnly \? null : \(/);
  });

  it('keeps the whole customer base off the team, by menu and by link', () => {
    const layout = read('src/components/layout/LayoutRuntime.tsx');
    const allowedBlock = layout.slice(layout.indexOf('TEAM_DAWAA_ASSISTANT_ALLOWED_PATHS = new Set(['));
    expect(allowedBlock.slice(0, allowedBlock.indexOf(']);'))).not.toContain("'/customers'");
  });

  it('leaves the doctors report and branch analysis to management on the reviews page', () => {
    const layout = read('src/components/layout/LayoutRuntime.tsx');
    const hub = layout.slice(layout.indexOf('const showReviewsHub ='), layout.indexOf('const isScopedAssistant'));
    expect(hub).toContain("normalizeRole(user?.role) !== 'assistant'");
  });

  it('shows an assistant their own schedule and none of the management tools', () => {
    const schedule = read('src/pages/Schedule.tsx');
    expect(schedule).toContain("const ownScheduleOnly = normalizeRole(user?.role) === 'assistant';");
    expect(schedule).toContain('const managerView = canViewAllBranches(user) && !ownScheduleOnly;');
    expect(schedule).toContain('(!ownScheduleOnly || String(e.id) === ownStaffId)');
    expect(schedule).toMatch(/ownScheduleOnly \? null : \(\s*<>\s*<WorkforceScheduleCoverage/);
  });
});

describe('customer service team allowed pages', () => {
  const layout = read('src/components/layout/LayoutRuntime.tsx');
  const block = layout.slice(layout.indexOf('TEAM_DAWAA_ASSISTANT_ALLOWED_PATHS = new Set(['));
  const allowed = [...block.slice(0, block.indexOf(']);')).matchAll(/'([^']+)'/g)].map((m) => m[1]);

  it('opens only the competition and customer service pages, plus their own day', () => {
    // 2026-12-09: invoice entry was retired too; purchases come from the Excel upload on /purchase-review.
    for (const path of ['/purchase-invoice-entry', '/purchase-invoice-accuracy', '/customers', '/customer-service', '/purchases', '/pharmacy-zone-tasks', '/customer-monthly-performance', '/customer-cashback']) {
      expect(allowed).not.toContain(path);
    }
    for (const path of ['/customer-service-tasks', '/customer-requests', '/points', '/schedule']) {
      expect(allowed).toContain(path);
    }
  });

  it('recognises the team by account role, not only by display name', () => {
    const scoped = layout.slice(layout.indexOf('const isScopedAssistant ='), layout.indexOf('const assistantPathAllowed'));
    expect(scoped).toContain('TEAM_DAWAA_ALPHA_ROLE');
    expect(scoped).toContain('user?.rawRole');
  });

  it('hides the requests page shortcuts an account cannot open', () => {
    const requests = read('src/pages/CustomerRequestsV2.tsx');
    expect(requests).toContain("checkPermission('view_customers') ? <Link to=\"/customers\"");
  });
});
