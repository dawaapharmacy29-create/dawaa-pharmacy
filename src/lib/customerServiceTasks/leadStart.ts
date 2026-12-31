import { cairoToday } from '@/lib/attendance/period';

/** أول يوم شغل على صفحات مسئولة خدمة العملاء الجديدة (قرار صاحب الصيدلية 2026-12-31). */
export const LEAD_PAGES_FROM = '2027-01-02';
export const LEAD_PAGES_PATH = '/customer-service-lead';

export function leadPagesStarted(today = cairoToday()): boolean {
  return today >= LEAD_PAGES_FROM;
}
