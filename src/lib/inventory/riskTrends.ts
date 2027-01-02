// A day can have several stock stores but the RPC returns one row per branch.
// Never compare a partial branch set with a complete one, or treat gaps as zeros.
export const riskMetrics = ['dead', 'excess', 'near'] as const;
export type RiskMetric = (typeof riskMetrics)[number];
type Field = RiskMetric | 'release_dead' | 'release_excess' | 'capital';
export type RiskRow = { day: string; branch: string } & Record<Field, number | null>;
export type Reading = { day: string; rows: RiskRow[] };

export function riskReadings(rows: RiskRow[], branches: string[], today: string): Reading[] {
  if (!branches.length || new Set(branches).size !== branches.length) throw Error('نطاق الفروع غير واضح');
  const days = new Map<string, RiskRow[]>();
  for (const r of rows) {
    if (
      !branches.includes(r.branch) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(r.day) ||
      r.day > today ||
      !Number.isFinite(r.capital) ||
      r.capital <= 0 ||
      ![r.dead, r.excess, r.near, r.release_dead, r.release_excess].every(
        (v) => v === null || Number.isFinite(v),
      )
    ) {
      throw Error('بيانات المقارنة غير مكتملة');
    }
    const group = days.get(r.day) ?? [];
    if (group.some((x) => x.branch === r.branch)) throw Error('تكرار في رصيد الفرع');
    group.push(r);
    days.set(r.day, group);
  }
  const result = [...days]
    .filter(([, group]) => group.length === branches.length)
    .map(([day, group]) => ({ day, rows: branches.map((branch) => group.find((x) => x.branch === branch)!) }))
    .sort((a, b) => b.day.localeCompare(a.day));
  if (result[0]?.day !== today) throw Error('ملف الرصيد الأخير ناقص في النطاق المختار. راجع كل فرع على حدة.');
  return result;
}

export function total(reading: Reading | undefined, field: Field): number | null {
  if (!reading || reading.rows.some((x) => x[field] === null)) return null;
  return reading.rows.reduce((sum, x) => sum + x[field], 0);
}

export function completeReading(reading: Reading) {
  return (
    total(reading, 'near') !== null &&
    ((total(reading, 'dead') !== null && total(reading, 'excess') !== null) ||
      (total(reading, 'release_dead') !== null && total(reading, 'release_excess') !== null))
  );
}

// Use an actual comparable file on or up to three days before the target.
// Render the exact date and elapsed days even when a preset has a gap.
export const elapsedDays = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86400000;
export function reference(days: Reading[], offset = 0) {
  return days.slice(1).find((d) => {
    const age = elapsedDays(days[0].day, d.day);
    return completeReading(d) && age >= offset && (!offset || age <= offset + 3);
  });
}

export function comparison(current: Reading, previous: Reading | undefined, metric: RiskMetric) {
  const legacy =
    metric !== 'near' &&
    previous != null &&
    total(previous, metric) === null &&
    total(previous, 'release_dead') !== null &&
    total(previous, 'release_excess') !== null;
  const field: Field = legacy ? (metric === 'dead' ? 'release_dead' : 'release_excess') : metric;
  const now = total(current, field);
  const before = total(previous, field);
  const delta = now === null || before === null ? null : now - before;
  const percent = delta === null || !before ? null : (100 * Math.abs(delta)) / before;
  return { field, legacy, now, before, delta, percent };
}
