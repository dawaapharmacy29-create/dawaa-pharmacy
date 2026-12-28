import type { StaffDirectoryIdentity } from './readModels/staffDirectoryReadModel';
import { normalizeStaffName, resolveStaffDirectoryName } from './staff/staffIdentityResolver';

/** «لهاجر» و«لد دنيا»: لام الجر لازقة في الاسم. الاسم اللي بيبدأ بلام بيتجرب زي ما هو الأول. */
export function rewardedStaff(text: string, staff: StaffDirectoryIdentity[]) {
  const direct = namedStaff(text, staff);
  return direct.length
    ? direct
    : namedStaff(text.replace(/(^|\s)(?:لل|لـ?)(?=\p{L})/gu, '$1'), staff);
}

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

/** «كلف محمد عمر يراجع…»: الاسم الكامل من الدليل، أو أول اسم لو مفيش غيره. غير كده المالك بيختار. */
export function withStaffName<T extends { owner_name: string; title: string }>(
  item: T,
  names: string[]
): T {
  if (!item.owner_name) return item;
  const words = (item.owner_name + ' ' + item.title).split(/\s+/);
  for (let n = Math.min(5, words.length - 1); n > 0; n -= 1) {
    const spoken = normalizeStaffName(
      words
        .slice(0, n)
        .join(' ')
        .replace(/[:،,]+$/, '')
    );
    if (spoken.length < 2) continue;
    const hits = names.filter((name) => normalizeStaffName(name) === spoken);
    if (hits.length === 1)
      return {
        ...item,
        owner_name: hits[0].trim(),
        title: words
          .slice(n)
          .join(' ')
          .replace(/^[:،,\s]+/, ''),
      };
    if (hits.length) return item;
  }
  const first = normalizeStaffName(item.owner_name.replace(/[:،,]+$/, ''));
  const hits = names.filter((name) => normalizeStaffName(name).split(' ')[0] === first);
  return first.length > 1 && hits.length === 1 ? { ...item, owner_name: hits[0].trim() } : item;
}
