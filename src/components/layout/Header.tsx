import { ArrowRight, Bell, Menu, Sun, Moon, Volume2, VolumeX, CheckCheck, ExternalLink, Settings2, Fingerprint } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { backTarget, homePath } from '@/lib/navigation/homePath';
import { useTheme } from '@/hooks/useTheme';
import { getCurrentCycle, getRemainingDays } from '@/lib/pharmacy-cycle';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { isSupabaseConfigured } from '@/lib/supabase';
import { NOTIFICATIONS_ENABLED, type AppNotification } from '@/lib/notificationService';
import { saveNotificationSettings, useNotifications } from '@/hooks/useNotifications';
import {
  notificationActionLabel,
  notificationPriorityLabel,
  notificationTypeLabel,
} from '@/lib/notifications/notificationDomain';
import { selectHeaderNotifications } from '@/lib/notifications/headerNotificationSelection';
import {
  DesktopNotificationRuntime,
  DesktopNotificationSettingsPanel,
} from '@/components/notifications/DesktopNotificationController';

interface HeaderProps {
  onMobileMenuOpen: () => void;
  title: string;
  singlePage?: boolean;
}

const SOUND_KEY = 'dawaa_notif_sound';

let sharedAudioContext: AudioContext | null = null;
function ensureAudioUnlocked() {
  if (sharedAudioContext) {
    if (sharedAudioContext.state === 'suspended') void sharedAudioContext.resume();
    return;
  }
  try {
    sharedAudioContext = new AudioContext();
  } catch {
    // Browser audio unavailable.
  }
}
if (typeof window !== 'undefined') {
  const unlock = () => {
    ensureAudioUnlocked();
    window.removeEventListener('click', unlock);
    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('click', unlock, { once: true });
  window.addEventListener('touchstart', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}

const notificationTone: Record<string, string> = {
  reward: 'dawaa-badge--success',
  deduction: 'dawaa-badge--danger',
  task: 'dawaa-badge--info',
  employee_task: 'dawaa-badge--info',
  staff_task: 'dawaa-badge--info',
  cleaning_task: 'dawaa-badge--info',
  branch_manager_task: 'dawaa-badge--info',
  followup: 'dawaa-badge--info',
  customer_followup: 'dawaa-badge--info',
  conversation_review: 'dawaa-badge--info',
  customer_alert: 'dawaa-badge--warning',
  vip_customer_health: 'dawaa-badge--warning',
  vip_customer_health_digest: 'dawaa-badge--warning',
  delivery: 'dawaa-badge--info',
  attendance: 'dawaa-badge--success',
  sync_health: 'dawaa-badge--warning',
  sync_health_alert: 'dawaa-badge--danger',
  system: 'dawaa-badge--info',
};

function playNotificationBeep() {
  const mode = localStorage.getItem(SOUND_KEY) || 'soft';
  if (mode === 'off') return;
  try {
    ensureAudioUnlocked();
    const ctx = sharedAudioContext;
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.frequency.value = mode === 'distinct' ? 880 : 520;
    gain.gain.value = 0.08;
    oscillator.start();
    setTimeout(() => oscillator.stop(), mode === 'distinct' ? 220 : 140);
  } catch {
    // Browser audio may be blocked until user interaction.
  }
}

function formatNotificationDate(value: string | number | null | undefined) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return 'غير متاح';
  return date.toLocaleString('ar-EG', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isUrgent(item: AppNotification) {
  return /urgent|critical|high|عاجل|حرج|خطر|مرتفع/i.test(String(item.priority || item.type || ''));
}

function isNotificationUnread(item: AppNotification) {
  return (
    !item.read &&
    !item.is_read &&
    !['read', 'completed', 'dismissed', 'closed'].includes(String(item.status || '').trim().toLowerCase())
  );
}

export default function Header({ onMobileMenuOpen, title, singlePage = false }: HeaderProps) {
  const showNotifications = NOTIFICATIONS_ENABLED && !singlePage;
  const navigate = useNavigate();
  const location = useLocation();
  // react-router بيحط رقم الصفحة في history.state.idx؛ صفر يعني الصفحة دي أول حاجة اتفتحت.
  const historyIndex = (window.history.state as { idx?: number } | null)?.idx;
  const back = backTarget(historyIndex, location.pathname, homePath());
  const { theme, setTheme } = useTheme();
  const [showNotifs, setShowNotifs] = useState(false);
  const [showNotifSettings, setShowNotifSettings] = useState(false);
  const [soundMode, setSoundMode] = useState<'off' | 'soft' | 'distinct'>(
    () => (localStorage.getItem(SOUND_KEY) as 'off' | 'soft' | 'distinct') || 'soft'
  );
  const cycle = getCurrentCycle();
  const remaining = getRemainingDays();
  const previousVisibleIds = useRef<Set<string> | null>(null);

  const {
    notifications,
    loading: notificationsLoading,
    available: notificationsAvailable,
    settings: notificationSettings,
    markAsRead,
    refreshNotifications,
    handleNotificationClick,
  } = useNotifications();

  const decisionNotifications = useMemo(
    () => selectHeaderNotifications(notifications, 500),
    [notifications]
  );
  const visibleNotifications = useMemo(
    () => decisionNotifications.slice(0, 10),
    [decisionNotifications]
  );
  const visibleUnreadCount = decisionNotifications.length;
  const urgentVisibleCount = useMemo(
    () => decisionNotifications.filter(isUrgent).length,
    [decisionNotifications]
  );

  useEffect(() => {
    const currentIds = new Set(visibleNotifications.map((item) => String(item.id)));
    if (previousVisibleIds.current === null) {
      previousVisibleIds.current = currentIds;
      return;
    }

    const hasNewDecisionSignal = visibleNotifications.some(
      (item) => !previousVisibleIds.current?.has(String(item.id))
    );
    if (hasNewDecisionSignal) playNotificationBeep();
    previousVisibleIds.current = currentIds;
  }, [visibleNotifications]);

  const clearVisibleNotifications = async () => {
    // Only clear the compact decision tray. Historical rows remain in the full center,
    // and unrelated unread notifications are not silently marked as read.
    for (const item of visibleNotifications) {
      await markAsRead(item.id);
    }
  };

  const openNotification = (item: AppNotification) => {
    setShowNotifs(false);
    handleNotificationClick(item);
  };

  const setSound = (mode: 'off' | 'soft' | 'distinct') => {
    localStorage.setItem(SOUND_KEY, mode);
    setSoundMode(mode);
    saveNotificationSettings({ ...notificationSettings, sound: mode });
  };

  return (
    <header className="dawaa-header sticky top-0 z-[220] flex h-14 items-center gap-3 border-b px-4 backdrop-blur" dir="rtl">
      {showNotifications && <DesktopNotificationRuntime notifications={notifications} onOpen={openNotification} /> }
      <button type="button" onClick={onMobileMenuOpen} className="dawaa-header-icon-button rounded-lg p-2 transition lg:hidden">
        <Menu size={20} />
      </button>
      {!singlePage && back !== null ? (
        <button
          type="button"
          onClick={() => (back === -1 ? navigate(-1) : navigate(back))}
          className="dawaa-header-icon-button inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-black transition"
          title={back === -1 ? 'ارجع للصفحة اللي قبلها' : 'ارجع للرئيسية'}
          aria-label="رجوع"
        >
          <ArrowRight size={16} />
          <span>رجوع</span>
        </button>
      ) : null}
      <h1 className="dawaa-header-title flex-1 truncate text-base font-black">{title}</h1>

      {!singlePage && (
        <button type="button" onClick={() => navigate('/attendance-report')} className="dawaa-button dawaa-button--primary px-3 py-2 text-xs font-black" title="تسجيل حضور / انصراف">
          <Fingerprint size={16} />
          <span className="hidden sm:inline">تسجيل حضور</span>
        </button>
      )}

      {!isSupabaseConfigured && (
        <div className="dawaa-status-warning hidden items-center gap-2 rounded-xl border px-3 py-1.5 sm:flex">
          <span className="h-2 w-2 rounded-full bg-current" />
          <span className="text-xs font-bold">قاعدة البيانات غير مفعلة</span>
        </div>
      )}

      {!singlePage && (
        <div className="dawaa-header-cycle hidden items-center gap-2 rounded-xl px-3 py-1.5 md:flex">
          <span className="h-2 w-2 rounded-full bg-current" />
          <span className="text-xs font-black">{cycle.shortLabel}</span>
          <span className="dawaa-header-muted text-xs">({remaining} يوم)</span>
        </div>
      )}

      <div className="theme-switcher flex items-center gap-1 rounded-xl border p-1">
        <button type="button" onClick={() => setTheme('light')} className={cn('theme-option', theme === 'light' && 'theme-option-active')} title="الوضع الفاتح" aria-pressed={theme === 'light'}>
          <Sun size={15} /><span className="hidden sm:inline">فاتح</span>
        </button>
        <button type="button" onClick={() => setTheme('dark')} className={cn('theme-option', theme === 'dark' && 'theme-option-active')} title="الوضع الغامق" aria-pressed={theme === 'dark'}>
          <Moon size={15} /><span className="hidden sm:inline">غامق</span>
        </button>
      </div>

      {showNotifications && <div className="relative">
        <button type="button" onClick={() => setShowNotifs((value) => !value)} className="dawaa-header-icon-button relative rounded-lg p-2 transition" aria-label="الإشعارات المهمة">
          <Bell size={18} />
          {visibleUnreadCount > 0 && (
            <span className="dawaa-header-unread-count absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border px-1 text-[10px] font-black">
              {visibleUnreadCount > 99 ? '99+' : visibleUnreadCount}
            </span>
          )}
        </button>

        {showNotifs && (
          <div className="dawaa-header-popover absolute left-0 top-12 z-50 w-80 overflow-hidden rounded-2xl sm:w-96">
            <div className="dawaa-header-popover-divider flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
              <div>
                <div className="dawaa-header-title text-sm font-black">الإشعارات المهمة الآن</div>
                <div className="dawaa-header-muted text-xs font-semibold">
                  {visibleUnreadCount} تحتاج انتباه{urgentVisibleCount > 0 ? ` · ${urgentVisibleCount} عاجل` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="dawaa-header-toggle-group flex items-center gap-1 rounded-lg p-0.5">
                  <button type="button" className={cn('dawaa-header-toggle rounded-md p-1.5', soundMode === 'off' && 'is-active')} title="بدون صوت" onClick={() => setSound('off')}><VolumeX size={14} /></button>
                  <button type="button" className={cn('dawaa-header-toggle rounded-md p-1.5', soundMode === 'soft' && 'is-active')} title="تنبيه خفيف" onClick={() => setSound('soft')}><Volume2 size={14} className="opacity-70" /></button>
                  <button type="button" className={cn('dawaa-header-toggle rounded-md p-1.5', soundMode === 'distinct' && 'is-active')} title="نغمة أوضح" onClick={() => { setSound('distinct'); playNotificationBeep(); }}><Volume2 size={14} /></button>
                </div>
                {visibleUnreadCount > 0 && <button type="button" onClick={() => void clearVisibleNotifications()} className="dawaa-header-brand inline-flex items-center gap-1 text-xs font-black"><CheckCheck size={14} /> قراءة الظاهر</button>}
                <button type="button" onClick={() => setShowNotifSettings((value) => !value)} className="dawaa-header-icon-button rounded-lg border p-1.5" title="إعدادات الإشعارات"><Settings2 size={14} /></button>
              </div>
            </div>
            {showNotifSettings ? (
              <NotificationSettingsPanel settings={notificationSettings} onChange={saveNotificationSettings} />
            ) : (
              <div className="max-h-96 overflow-y-auto">
                {!notificationsAvailable && (
                  <div className="dawaa-status-warning m-3 flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs font-bold">
                    <span>تعذر تحديث الإشعارات الآن؛ المعروض هو آخر تحديث ناجح.</span>
                    <button type="button" onClick={() => void refreshNotifications(true)} className="dawaa-button shrink-0 px-2 py-1 text-[10px] font-black">إعادة المحاولة</button>
                  </div>
                )}
                {notificationsLoading && visibleNotifications.length === 0 ? (
                  <div className="dawaa-header-muted py-8 text-center text-sm font-bold">جاري تحميل الإشعارات...</div>
                ) : visibleNotifications.length === 0 ? (
                  <div className="dawaa-header-muted py-8 text-center text-sm font-bold">لا توجد إشعارات مهمة جديدة الآن</div>
                ) : visibleNotifications.map((item) => (
                  <button key={item.id} type="button" onClick={() => void openNotification(item)} className={cn('dawaa-header-notification-row w-full border-b px-4 py-3 text-right transition last:border-0', isNotificationUnread(item) && 'is-unread')}>
                    <div className="flex items-start gap-2.5">
                      <span className={cn('dawaa-badge mt-0.5 shrink-0 px-2 py-0.5 text-xs font-black', isUrgent(item) ? 'dawaa-badge--danger' : notificationTone[String(item.type)] || notificationTone.system)}>
                        {notificationPriorityLabel(item.priority || item.type)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="dawaa-header-title flex items-center gap-1 text-xs font-black">
                          <span className="truncate">{item.title}</span>
                          <ExternalLink size={12} className="dawaa-header-muted shrink-0" />
                        </div>
                        <div className="dawaa-header-muted mt-1 flex items-center justify-between gap-2 text-[10px]">
                          <span>{notificationTypeLabel(item.type)}</span>
                          <span>{formatNotificationDate(item.created_at)}</span>
                        </div>
                        {item.status ? <div className="dawaa-header-muted mt-1 text-[10px] font-bold">الحالة: {notificationActionLabel(item.action_status || item.status)}</div> : null}
                        <div className="dawaa-header-muted mt-1 line-clamp-3 text-xs leading-relaxed">{item.body || item.message}</div>
                      </div>
                      {isNotificationUnread(item) && <span className="dawaa-header-unread-dot mt-1 h-2 w-2 shrink-0 rounded-full" />}
                    </div>
                  </button>
                ))}
              </div>
            )}
            <div className="dawaa-header-muted border-t px-4 py-2 text-center text-[10px] font-semibold">المقروء يختفي من هنا فقط ويظل محفوظًا في مركز الإشعارات والمهام.</div>
            <button type="button" onClick={() => { setShowNotifs(false); navigate('/operations-center'); }} className="dawaa-header-footer-action w-full border-t px-4 py-3 text-center text-xs font-black">فتح مركز الإشعارات والمهام الكامل</button>
          </div>
        )}
      </div>}

      {showNotifications && showNotifs && <div className="fixed inset-0 z-40" onClick={() => setShowNotifs(false)} aria-hidden />}
    </header>
  );
}

function NotificationSettingsPanel({ settings, onChange }: { settings: ReturnType<typeof useNotifications>['settings']; onChange: typeof saveNotificationSettings }) {
  const options: Array<[keyof typeof settings, string]> = [
    ['customerService', 'إشعارات خدمة العملاء'],
    ['inventory', 'إشعارات المخزون والصلاحية'],
    ['reviews', 'إشعارات التقييمات'],
    ['attendance', 'إشعارات الحضور والشيفت'],
    ['targets', 'إشعارات الأهداف والمبيعات'],
    ['highPriorityOnly', 'إظهار عالية الأهمية فقط'],
  ];
  return <div className="max-h-96 space-y-2 overflow-y-auto p-4">
    <div className="dawaa-header-title mb-3 text-xs font-black">إعدادات الإشعارات</div>
    {options.map(([key, label]) => <label key={key} className="dawaa-header-settings-row flex items-center justify-between gap-3 rounded-xl border p-2 text-xs font-bold"><span>{label}</span><input type="checkbox" checked={Boolean(settings[key])} onChange={(event) => onChange({ ...settings, [key]: event.target.checked })} /></label>)}
    <DesktopNotificationSettingsPanel />
    <label className="dawaa-header-title block text-xs font-bold">مدة الاحتفاظ
      <select value={settings.retentionDays} onChange={(event) => onChange({ ...settings, retentionDays: Number(event.target.value) })} className="dawaa-input mt-1 w-full">
        <option value={7}>7 أيام</option><option value={30}>30 يومًا</option><option value={90}>90 يومًا</option>
      </select>
    </label>
  </div>;
}
