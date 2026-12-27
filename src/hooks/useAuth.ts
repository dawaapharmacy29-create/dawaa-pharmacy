/* eslint-disable no-empty */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { clearCorruptStoredUser, logRuntimeError } from '@/lib/appRecovery';
import {
  clearStaffSessionToken,
  revokeStoredStaffSession,
  setStaffSessionToken,
  STAFF_SESSION_STORAGE_KEY,
  verifyStoredStaffSession,
  type StaffSessionStatus,
} from '@/lib/auth/staffSession';
import type { User } from '@/types';
import {
  authorizationCacheScopeKey,
  hasAuthorizationScopeChanged,
} from '@/lib/auth/authorizationCacheScope';
import {
  ALL_PERMISSION_KEYS,
  getDefaultPermissionsForRole,
  isAdminRole,
  isBranchManagerRole,
  mergePermissions,
  normalizeRole,
  hasPermission as coreHasPermission,
  isPrivilegedRole,
} from '@/lib/core/permissionSystem';

export { normalizeRole, isAdminRole, isBranchManagerRole };
export const mergePermissionMaps = mergePermissions;
export const userHasPermission = (
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  permission?: string
) => coreHasPermission(sanitizeUser(user as User | null), permission || '');

interface StaffAccountLoginRow {
  id: string;
  staff_id?: string | null;
  username: string;
  name: string;
  staff_name?: string | null;
  role: unknown;
  branch: unknown;
  phone: string | null;
  active: boolean;
  can_login?: boolean | null;
  permissions?: unknown;
  session_token?: string | null;
}

const STORAGE_KEY = 'dawaa_auth_user_v2';
const AUTH_SCOPE_RELOAD_GUARD_KEY = 'dawaa_auth_scope_reload_guard_v1';
const AUTH_SCOPE_RELOAD_GUARD_MS = 60 * 1000;
const listeners = new Set<() => void>();
const ACCOUNT_REFRESH_TTL_MS = 5 * 60 * 1000;
const ACCOUNT_REFRESH_TIMEOUT_MS = 3500;
// The server session slides 12h on each refresh; renew well inside that window.
const STAFF_SESSION_RENEW_INTERVAL_MS = 30 * 60 * 1000;
const STAFF_SESSION_VISIBLE_RECHECK_MS = 5 * 60 * 1000;
let lastAccountRefreshAt = 0;
let accountRefreshPromise: Promise<User | null> | null = null;

const DOCTOR_WORKSPACE_PERMISSIONS = [
  'view_doctor_dashboard',
  'view_own_performance',
  'view_customers',
  'view_customer_details',
  'view_customer_360',
  'view_customer_service',
  'view_customer_requests',
  'manage_customer_requests',
  'create_followup',
  'whatsapp_customer',
  'view_schedule',
  'create_leave_request',
  'record_attendance',
  'view_points',
  'view_reviews',
  'view_medicines',
  'view_stagnant_medicines',
  'view_incentive_medicines',
  'view_expiry_tracker',
];

function safeText(value: unknown, fallback = ''): string {
  if (value == null) return fallback;
  if (typeof value === 'string') return value.trim() || fallback;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const preferred =
      record.key ?? record.role ?? record.name ?? record.label ?? record.labelAr ?? record.value;
    if (preferred != null) return safeText(preferred, fallback);
  }
  return fallback;
}

function isPlaceholderName(value: unknown) {
  const normalized = safeText(value).toLowerCase();
  return (
    !normalized ||
    ['غير محدد', 'غير معروف', 'user', 'unknown', 'undefined', 'null'].includes(normalized)
  );
}

function normalizePermissionInput(extra: unknown): Record<string, boolean> {
  if (!extra) return {};
  if (Array.isArray(extra)) return Object.fromEntries(extra.map((key) => [String(key), true]));
  if (typeof extra === 'string') {
    return Object.fromEntries(
      extra
        .split(',')
        .map((key) => key.trim())
        .filter(Boolean)
        .map((key) => [key, true])
    );
  }
  if (typeof extra === 'object') {
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(extra as Record<string, unknown>)) {
      result[key] = value === true || value === 'true' || value === 1;
    }
    return result;
  }
  return {};
}

type SupabaseRpcResult<T> = { data: T | null; error: { message?: string } | null };

const EXPLICIT_OVERRIDABLE_PERMISSIONS = new Set([
  'view_procurement_workspace',
  'manage_procurement_operations',
  'customer_welcome_messages_view',
  'customer_welcome_messages_create',
  'customer_welcome_messages_update',
  // شيت مهام خدمة العملاء اليومية: بيتفتح لأي حساب من صلاحيات الحسابات من غير ما نغيّر دوره.
  'customer_service_daily_tasks',
  'customer_service_daily_tasks_manage',
  // مراجعة فواتير المبيعات على الكاميرا: بتتفتح لمسئولة خدمة العملاء وهي صيدلانية (د علياء).
  'evaluation_camera_reviews',
  // فريق دواء (هاجر/نور/هبة حماده) — صلاحيات خدمة العملاء/طلبات العملاء/
  // المشتريات المتفق عليها صراحة مع صاحب الصيدلية. من غير الإدراج هنا،
  // capPermissionsToRole كانت بتشيل أي صلاحية مخصصة مش جزء من الحد الأدنى
  // الافتراضي لدور "assistant"، حتى لو staff_accounts.permissions فيها
  // true فعليًا — وده اللي كان بيمنعهم يشوفوا أي حاجة غير رسائل الترحيب.
  'view_customer_service',
  'view_customers',
  'view_customer_details',
  'view_customer_requests',
  'manage_customer_requests',
  'view_reviews',
  'add_reviews',
  'whatsapp_customer',
  'view_purchases',
  'manage_purchases',
  'create_followup',
  'edit_followup',
  'close_followup',
  'assign_followup',
  'view_customer_incubation',
  'manage_customer_incubation',
  'create_customer',
  'edit_customer',
  'delete_customer',
  'export_customers',
  'import_customers',
  'view_customer_360',
  'view_invoices',
  'view_invoice_import',
  'import_sales_invoices',
  'view_analytics',
  'view_cashback',
  'view_points',
]);

function capPermissionsToRole(role: unknown, extra?: unknown): Record<string, boolean> {
  const roleKey = normalizeRole(safeText(role, 'assistant'));
  if (roleKey === 'general_manager')
    return Object.fromEntries(ALL_PERMISSION_KEYS.map((key) => [key, true]));
  const roleDefaults = getDefaultPermissionsForRole(roleKey);
  const explicit = normalizePermissionInput(extra);
  const capped: Record<string, boolean> = { ...roleDefaults };
  for (const [key, value] of Object.entries(explicit)) {
    if (!(key in roleDefaults) && !EXPLICIT_OVERRIDABLE_PERMISSIONS.has(key)) continue;
    capped[key] = value === true;
  }
  if (roleKey === 'shift_supervisor_morning' || roleKey === 'shift_supervisor_evening') {
    for (const key of DOCTOR_WORKSPACE_PERMISSIONS) {
      if (!(key in explicit) || explicit[key] !== false) capped[key] = true;
    }
  }
  return capped;
}

function sanitizeUser(user: User | null): User | null {
  if (!user) return null;
  const role = normalizeRole(safeText(user.role, 'assistant'));
  const username = safeText(user.username);
  const cleanName = isPlaceholderName(user.name) ? username || 'حساب موظف' : safeText(user.name);
  return {
    ...user,
    id: safeText(user.id),
    staffId: user.staffId ? safeText(user.staffId) : undefined,
    name: cleanName,
    username: username || cleanName,
    role,
    branch: safeText(user.branch, 'all'),
    phone: user.phone ? safeText(user.phone) : undefined,
    active: user.active !== false,
    permissions: capPermissionsToRole(role, user.permissions || {}),
  };
}

function readStoredUser(): User | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? sanitizeUser(JSON.parse(stored) as User) : null;
  } catch (error) {
    console.warn('[Dawaa auth] corrupt stored user removed', error);
    clearCorruptStoredUser();
    return null;
  }
}

let currentUser: User | null = readStoredUser();
// A restored profile is verified once before protected content is trusted. After that, TTL refreshes
// are stale-while-revalidate: they run in the background and must not flash the full auth loader on
// every protected-route mount. A real identity/role/branch/permission change still forces the cache-safe reload below.
let initialAccountRefreshComplete = currentUser == null;

function setCurrentUser(user: User | null) {
  const previousUser = currentUser;
  currentUser = sanitizeUser(user);
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      if (currentUser) localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
      else {
        localStorage.removeItem(STORAGE_KEY);
        clearStaffSessionToken();
      }
    } catch (e) {
      console.debug('Failed to update localStorage:', e);
    }
  }
  listeners.forEach((listener) => listener());
  if (hasAuthorizationScopeChanged(previousUser, currentUser)) discardPreviousAccountMemory(currentUser);
}

/**
 * Module-level read caches (sales bundles, branch comparison windows, evaluation headers, …) are keyed by the
 * subject being viewed, not by the viewer. Logout, expiry, idle timeout or a logout in another tab keep the SPA
 * alive, so a different account in the same tab could be served the previous account's cached data (another
 * branch's figures). A full navigation drops all in-memory state once the identity changes.
 */
function discardPreviousAccountMemory(nextUser: User | null) {
  if (typeof window === 'undefined') return;
  if (!nextUser) {
    window.setTimeout(() => window.location.replace('/login'), 0);
    return;
  }

  // One hard reload is enough to drop viewer-scoped module caches. If the browser restores stale
  // auth storage or another bootstrap edge case reports the same scope again, do not enter a reload loop.
  const scopeKey = authorizationCacheScopeKey(nextUser) || nextUser.id;
  try {
    const raw = window.sessionStorage.getItem(AUTH_SCOPE_RELOAD_GUARD_KEY);
    if (raw) {
      const previous = JSON.parse(raw) as { scopeKey?: string; at?: number };
      if (
        previous.scopeKey === scopeKey &&
        Number.isFinite(previous.at) &&
        Date.now() - Number(previous.at) < AUTH_SCOPE_RELOAD_GUARD_MS
      ) {
        return;
      }
    }
    window.sessionStorage.setItem(
      AUTH_SCOPE_RELOAD_GUARD_KEY,
      JSON.stringify({ scopeKey, at: Date.now() })
    );
  } catch {
    // If sessionStorage is unavailable, preserve the existing secure one-reload behavior.
  }

  window.setTimeout(() => window.location.reload(), 0);
}

function logAuthActivity(user: User, action: string, details: string) {
  if (!isSupabaseConfigured) return;
  supabase
    .from('activity_log')
    .insert({
      user_id: user.id,
      user_name: user.name,
      action,
      module: 'system',
      details,
      branch: user.branch,
    })
    .then(() => {});
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs);
    promise
      .then(resolve)
      .catch(reject)
      .finally(() => window.clearTimeout(timeoutId));
  });
}

function requestPermissions(accountId: string): Promise<SupabaseRpcResult<unknown>> {
  return withTimeout<SupabaseRpcResult<unknown>>(
    supabase.rpc('get_user_permissions', { p_user_id: accountId }),
    2500,
    'get_user_permissions'
  );
}

async function loadEffectivePermissions(
  accountId: string,
  role: unknown,
  fallback?: unknown,
  /** The same read already started for this account (see resolveCurrentStaffAccount). */
  prefetched?: Promise<SupabaseRpcResult<unknown>> | null
): Promise<Record<string, boolean>> {
  const roleKey = normalizeRole(safeText(role, 'assistant'));
  let effectivePermissions = capPermissionsToRole(roleKey, fallback || {});
  try {
    const { data: permsData, error: permsError } = await (prefetched || requestPermissions(accountId));
    if (!permsError && permsData) {
      effectivePermissions = capPermissionsToRole(roleKey, permsData as Record<string, boolean>);
    }
  } catch (error) {
    if (import.meta.env.DEV) console.warn('[Dawaa auth] permission refresh skipped', error);
  }
  return effectivePermissions;
}

function checkStaffSession(): Promise<StaffSessionStatus> {
  return withTimeout(
    verifyStoredStaffSession(),
    ACCOUNT_REFRESH_TIMEOUT_MS,
    'refresh_staff_login_session_v1'
  ).catch((): StaffSessionStatus => 'unavailable');
}

async function resolveCurrentStaffAccount(user: User): Promise<User | null> {
  if (!isSupabaseConfigured) return sanitizeUser(user);

  const identifiers = Array.from(
    new Set([user.id, user.staffId, user.username].map((value) => safeText(value)).filter(Boolean))
  );
  const resolveAccount = (identifier: string) =>
    withTimeout<SupabaseRpcResult<unknown>>(
      supabase.rpc('resolve_staff_account_safe', { p_identifier: identifier }),
      ACCOUNT_REFRESH_TIMEOUT_MS,
      'resolve_staff_account_safe'
    );
  // On opening the app these three reads ran one after another (~2 s before any page could load). The
  // session check only extends the same token, so the account and its permissions are read alongside it;
  // their answers are dropped when the session turns out to be over.
  const storedId = safeText(user.id);
  const firstLookup = identifiers.length ? resolveAccount(identifiers[0]) : null;
  const storedPermissions = storedId ? requestPermissions(storedId) : null;
  // Already-settled copies so an unused or failed early read never surfaces as an unhandled rejection.
  firstLookup?.catch(() => undefined);
  storedPermissions?.catch(() => undefined);

  // The database identifies the caller only by the verified session token, so a stored profile
  // without a live server session is signed out instead of silently losing every permission.
  if ((await checkStaffSession()) === 'invalid') return null;

  for (const [index, identifier] of identifiers.slice(0, 2).entries()) {
    try {
      const { data, error } = await (index === 0 && firstLookup ? firstLookup : resolveAccount(identifier));
      if (error) continue;
      const rows = Array.isArray(data) ? data : data ? [data] : [];
      const row =
        rows.find((item: StaffAccountLoginRow) => safeText(item.id) === safeText(user.id)) ||
        rows[0];
      if (!row) continue;
      if (row.active === false || row.can_login === false) return null;
      const role = normalizeRole(safeText(row.role, user.role));
      const resolvedName = isPlaceholderName(row.name)
        ? safeText(row.staff_name, safeText(row.username, user.name))
        : safeText(row.name);
      const accountId = safeText(row.id, user.id);
      const effectivePermissions = await loadEffectivePermissions(
        accountId,
        role,
        row.permissions || user.permissions || {},
        accountId === storedId ? storedPermissions : null
      );
      return sanitizeUser({
        ...user,
        id: accountId,
        staffId: safeText(row.staff_id, user.staffId),
        username: safeText(row.username, user.username),
        name: resolvedName,
        role,
        rawRole: safeText(row.role) || user.rawRole,
        branch: safeText(row.branch, user.branch),
        active: row.active !== false,
        permissions: effectivePermissions,
      } as User);
    } catch (error) {
      if (import.meta.env.DEV) console.warn('[Dawaa auth] account refresh skipped', error);
      break;
    }
  }

  return sanitizeUser(user);
}

function refreshCurrentStaffAccount(user: User): Promise<User | null> {
  const now = Date.now();
  if (now - lastAccountRefreshAt < ACCOUNT_REFRESH_TTL_MS)
    return Promise.resolve(sanitizeUser(user));
  if (accountRefreshPromise) return accountRefreshPromise;

  accountRefreshPromise = resolveCurrentStaffAccount(user)
    .then((resolvedUser) => {
      lastAccountRefreshAt = Date.now();
      return resolvedUser;
    })
    .finally(() => {
      accountRefreshPromise = null;
    });

  return accountRefreshPromise;
}

async function loginWithStaffAccount(username: string, password: string): Promise<User | null> {
  if (!isSupabaseConfigured) return null;

  const attemptLogin = async (): Promise<{ data: unknown; networkFailure: boolean }> => {
    try {
      const result = await withTimeout<SupabaseRpcResult<unknown>>(
        supabase.rpc('staff_account_login_v2', { p_username: username, p_password: password }),
        15000,
        'staff_account_login_v2'
      );
      if (result.error) {
        console.warn('[Dawaa auth] login failed reason', result.error.message || result.error);
        return { data: null, networkFailure: false };
      }
      return { data: result.data, networkFailure: false };
    } catch (error) {
      console.warn('[Dawaa auth] login failed reason', error);
      return { data: null, networkFailure: true };
    }
  };

  let outcome = await attemptLogin();
  if (outcome.networkFailure) {
    await new Promise((resolve) => window.setTimeout(resolve, 500));
    outcome = await attemptLogin();
  }

  if (outcome.networkFailure && !outcome.data) {
    logRuntimeError(
      'auth login rpc failed',
      new Error('staff_account_login_v2 timed out after retry')
    );
  }

  const data = outcome.data;
  const row = Array.isArray(data)
    ? (data[0] as StaffAccountLoginRow | undefined)
    : (data as StaffAccountLoginRow | null);
  if (!row?.id || row.active === false || row.can_login === false) return null;

  const sessionToken = safeText(row.session_token);
  if (!sessionToken) {
    console.warn('[Dawaa auth] staff login succeeded without a server session token');
    return null;
  }
  setStaffSessionToken(sessionToken);

  void withTimeout(
    supabase.rpc('set_current_user_context', { p_user_id: row.id }),
    2000,
    'set_current_user_context'
  ).catch(() => {});

  const roleKey = normalizeRole(safeText(row.role, 'assistant'));
  const effectivePermissions = await loadEffectivePermissions(
    safeText(row.id),
    roleKey,
    row.permissions || {}
  );

  const resolvedName = isPlaceholderName(row.name)
    ? safeText(row.staff_name, safeText(row.username, 'حساب موظف'))
    : safeText(row.name);
  return sanitizeUser({
    id: safeText(row.id),
    staffId: row.staff_id || undefined,
    name: resolvedName,
    username: safeText(row.username, resolvedName),
    role: roleKey,
    rawRole: safeText(row.role) || undefined,
    branch: safeText(row.branch, 'all'),
    phone: row.phone || undefined,
    active: row.active,
    permissions: effectivePermissions,
  } as User);
}

// ─── App-wide session lifecycle (single owner) ───────────────────────────────
const IDLE_SIGN_OUT_MS = 12 * 60 * 60 * 1000;
let sessionLifecycleOwners = 0;
let sessionLifecycleUserId: string | null = null;
let sessionLifecycleCleanup: (() => void) | null = null;

function installSessionLifecycle(): () => void {
  let cancelled = false;
  const cleanups: Array<() => void> = [];

  if (isSupabaseConfigured) {
    let lastCheckAt = Date.now();
    const renew = () => {
      lastCheckAt = Date.now();
      void checkStaffSession().then((status) => {
        if (!cancelled && status === 'invalid') setCurrentUser(null);
      });
    };
    // A tab returning from sleep re-checks before its next requests rely on a possibly expired session.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckAt >= STAFF_SESSION_VISIBLE_RECHECK_MS) renew();
    };
    // Logout in another tab removes the shared token; this tab must not keep running without an identity.
    const onStorage = (event: StorageEvent) => {
      if ((event.key === STAFF_SESSION_STORAGE_KEY || event.key === STORAGE_KEY) && !event.newValue) setCurrentUser(null);
    };
    const intervalId = window.setInterval(renew, STAFF_SESSION_RENEW_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('storage', onStorage);
    cleanups.push(() => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('storage', onStorage);
    });
  }

  let idleTimerId: number | undefined;
  const resetIdle = () => {
    if (idleTimerId) window.clearTimeout(idleTimerId);
    idleTimerId = window.setTimeout(() => setCurrentUser(null), IDLE_SIGN_OUT_MS);
  };
  const activityEvents: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
  activityEvents.forEach((eventName) => window.addEventListener(eventName, resetIdle, { passive: true }));
  resetIdle();
  cleanups.push(() => {
    if (idleTimerId) window.clearTimeout(idleTimerId);
    activityEvents.forEach((eventName) => window.removeEventListener(eventName, resetIdle));
  });

  return () => {
    cancelled = true;
    cleanups.forEach((cleanup) => cleanup());
  };
}

export function acquireSessionLifecycle(userId: string): () => void {
  sessionLifecycleOwners += 1;
  if (sessionLifecycleUserId !== userId || !sessionLifecycleCleanup) {
    sessionLifecycleCleanup?.();
    sessionLifecycleCleanup = installSessionLifecycle();
    sessionLifecycleUserId = userId;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    sessionLifecycleOwners = Math.max(0, sessionLifecycleOwners - 1);
    if (sessionLifecycleOwners === 0) {
      sessionLifecycleCleanup?.();
      sessionLifecycleCleanup = null;
      sessionLifecycleUserId = null;
    }
  };
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(currentUser);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const listener = () => setUser(currentUser);
    listeners.add(listener);
    setUser(currentUser);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    let cancelled = false;

    const refreshIsDue = Date.now() - lastAccountRefreshAt >= ACCOUNT_REFRESH_TTL_MS;
    const shouldBlockForRefresh = !initialAccountRefreshComplete && refreshIsDue;
    setLoading(shouldBlockForRefresh);

    void refreshCurrentStaffAccount(currentUser)
      .then((freshUser) => {
        if (cancelled) return;
        if (!freshUser) setCurrentUser(null);
        else if (
          freshUser.id !== currentUser?.id ||
          freshUser.role !== currentUser?.role ||
          freshUser.branch !== currentUser?.branch ||
          freshUser.name !== currentUser?.name ||
          JSON.stringify(freshUser.permissions || {}) !==
            JSON.stringify(currentUser?.permissions || {})
        ) {
          setCurrentUser(freshUser);
        }
      })
      .finally(() => {
        initialAccountRefreshComplete = true;
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Session renewal and idle sign-out are app-wide: one owner installs them for the signed-in
  // user no matter how many components call useAuth().
  useEffect(() => {
    if (!user) return;
    return acquireSessionLifecycle(String(user.id ?? ''));
  }, [user?.id]);

  const login = useCallback(async (username: string, password: string): Promise<boolean> => {
    const accountUser = await loginWithStaffAccount(username, password);
    if (accountUser) {
      lastAccountRefreshAt = Date.now();
      initialAccountRefreshComplete = true;
      try {
        window.sessionStorage.removeItem(AUTH_SCOPE_RELOAD_GUARD_KEY);
      } catch {}
      setCurrentUser(accountUser);
      logAuthActivity(accountUser, 'login', 'success');
      return true;
    }
    return false;
  }, []);

  const logout = useCallback(async () => {
    if (currentUser) logAuthActivity(currentUser, 'logout', 'success');
    await revokeStoredStaffSession();
    setCurrentUser(null);
    lastAccountRefreshAt = 0;
    initialAccountRefreshComplete = true;
    try {
      window.sessionStorage.removeItem(AUTH_SCOPE_RELOAD_GUARD_KEY);
    } catch {}
    try {
      await withTimeout(
        supabase.rpc('set_current_user_context', { p_user_id: null }),
        2000,
        'clear_current_user_context'
      );
    } catch {}
  }, []);

  const safeUser = useMemo(
    () => sanitizeUser(user),
    [
      user?.id,
      user?.role,
      user?.branch,
      user?.name,
      user?.username,
      user?.active,
      user?.phone,
      user?.staffId,
      JSON.stringify(user?.permissions || {}),
    ]
  );
  const roleKey = normalizeRole(safeText(safeUser?.role, 'assistant'));
  const isAdmin = isAdminRole(roleKey);
  const isBranchManager = isBranchManagerRole(roleKey);
  const canManage = isPrivilegedRole(roleKey) || isBranchManager;
  const checkPermission = useCallback(
    (permission?: string): boolean => {
      try {
        return coreHasPermission(safeUser, permission || '');
      } catch (error) {
        logRuntimeError('auth checkPermission failed', error);
        return false;
      }
    },
    [safeUser]
  );
  const hasPermission = useCallback(
    async (permission?: string): Promise<boolean> => {
      try {
        return !permission || coreHasPermission(safeUser, permission);
      } catch (error) {
        logRuntimeError('auth hasPermission failed', error);
        return false;
      }
    },
    [safeUser]
  );
  return {
    user: safeUser,
    loading,
    login,
    logout,
    isAdmin,
    isBranchManager,
    canManage,
    checkPermission,
    hasPermission,
  };
}

export function getSafeCurrentUserId(): string | null {
  if (!currentUser) return null;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(currentUser.id) ? currentUser.id : null;
}

export function getCurrentUserProfile() {
  if (!currentUser) throw new Error('Login required');
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(currentUser.id))
    return { ...currentUser, id: '00000000-0000-0000-0000-000000000000' };
  return sanitizeUser(currentUser) || currentUser;
}
