import type { StaffDirectoryIdentity } from './readModels/staffDirectoryReadModel';
import { normalizeStaffName, resolveStaffDirectoryName } from './staff/staffIdentityResolver';

// Extract candidates only from the active directory. No partial first-name matches or account IDs.
export function namedStaff(text: string, staff: StaffDirectoryIdentity[]) {
  const query =
    ' ' +
    normalizeStaffName(text.split(/بسبب|عشان|علشان/)[0]).replace(/[^\p{L}\p{N} ]/gu, ' ') +
    ' ';
  const hits = staff.filter((r) => {
    const name = normalizeStaffName(r.name);
    return name.length > 1 && query.includes(' ' + name + ' ');
  });
  if (hits.length !== 1) return hits;
  const result = resolveStaffDirectoryName(hits[0].name, staff);
  return result.status === 'resolved' && result.staff?.id === hits[0].id ? [result.staff] : [];
}
