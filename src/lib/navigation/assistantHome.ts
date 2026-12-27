// Keep the scoped customer-service team's daily sheet first.
export function assistantHomePath(checkPermission: (permission: string) => boolean) {
  if (checkPermission('customer_service_daily_tasks')) return '/customer-service-tasks';
  if (checkPermission('view_procurement_workspace')) return '/procurement';
  return '/assistant-operational-log';
}
