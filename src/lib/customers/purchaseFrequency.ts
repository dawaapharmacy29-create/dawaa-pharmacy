type PurchaseStatusInput = {
  currentMonthCount: number;
  previousMonthCount: number;
  /** YYYY-MM-DD dates of the customer's latest invoices, covering last month. */
  invoiceDates: Array<string | null | undefined>;
  today?: Date;
};

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * Compares this month with the same days of last month, so a customer is not reported as
 * "stopped" in the first days of a month. Same rules as dawaa_customer_purchase_frequency_v2,
 * which rebuilds every customer's history (13-19 seconds) to answer for one of them.
 */
export function dayAwarePurchaseStatus({
  currentMonthCount,
  previousMonthCount,
  invoiceDates,
  today = new Date(),
}: PurchaseStatusInput): string {
  const day = today.getDate();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const previousMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const prefix = `${previousMonth.getFullYear()}-${pad(previousMonth.getMonth() + 1)}-`;
  const samePeriodCount = invoiceDates.filter(
    (date) => date?.startsWith(prefix) && Number(date.slice(8, 10)) <= day
  ).length;
  const expectedCount = Math.round((currentMonthCount / day) * daysInMonth);

  if (currentMonthCount === 0 && samePeriodCount >= 2) return 'توقف عن الشراء';
  if (currentMonthCount === 0 && samePeriodCount === 1) return 'يحتاج متابعة';
  if (expectedCount * 2 <= previousMonthCount && previousMonthCount >= 4)
    return 'انخفض الشراء المتوقع';
  if (currentMonthCount < samePeriodCount && samePeriodCount >= 3)
    return 'أقل من نفس الفترة السابقة';
  return 'طبيعي';
}
