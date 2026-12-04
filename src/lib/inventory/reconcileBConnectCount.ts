// B-Connect normalized count evidence: aggregate by code, branch and canonical unit, not expiry.
// One call represents one complete, time-aligned count of one SKU. A missing count is NOT zero.
export type CountBatch = { expiryMonth: string | null; qty: number };
export type CountEvidence = {
  branch: 'shokry' | 'elshamy';
  productCode: string;
  unit: string;
  complete: boolean;
  sameTimeBasis: boolean;
  unitsVerified: boolean;
  expected: CountBatch[];
  actual: CountBatch[];
};
const validBatch = (b: CountBatch) =>
  Number.isFinite(b.qty) && b.qty >= 0 &&
  (b.expiryMonth === null || /^\d{4}-(0[1-9]|1[0-2])$/.test(b.expiryMonth));
const rounded = (n: number) => Math.round(n * 1e6) / 1e6;

export function reconcileCount(e: CountEvidence) {
  if (!e.productCode.trim() || !e.unit.trim() || !e.complete || !e.sameTimeBasis ||
      !e.unitsVerified || !e.expected.length || !e.actual.length ||
      !e.expected.every(validBatch) || !e.actual.every(validBatch)) {
    return { status: 'needs_evidence' as const, shortageQty: null, surplusQty: null, expectedQty: null, actualQty: null, expiryMismatch: null };
  }
  const sum = (rows: CountBatch[]) => rounded(rows.reduce((total, b) => total + b.qty, 0));
  const expectedQty = sum(e.expected);
  const actualQty = sum(e.actual);
  const delta = rounded(actualQty - expectedQty);
  const byExpiry = (rows: CountBatch[]) => {
    const map = new Map<string, number>();
    for (const b of rows) {
      const key = b.expiryMonth ?? 'unknown';
      map.set(key, rounded((map.get(key) ?? 0) + b.qty));
    }
    return map;
  };
  const before = byExpiry(e.expected), after = byExpiry(e.actual);
  const expiryMismatch = e.expected.some(b=>b.qty>0 && b.expiryMonth===null) ||
    e.actual.some(b=>b.qty>0 && b.expiryMonth===null) ? null :
    [...new Set([...before.keys(), ...after.keys()])].some(key => (before.get(key) ?? 0) !== (after.get(key) ?? 0));
  return {
    status: delta < 0 ? 'shortage_candidate' as const : delta > 0 ? 'surplus' as const :
      expiryMismatch === true ? 'expiry_only' as const : expiryMismatch === null ? 'expiry_unverified' as const : 'matched' as const,
    expectedQty, actualQty, shortageQty: Math.max(0, -delta), surplusQty: Math.max(0, delta),
    expiryMismatch,
  };
}

// Monetary proposal only, no deduction or settlement. Rate must be an approved, documented valuation.
// Integer cents prevent floating-point noise. A missing valuation is a blocker, not a zero loss.
export function proposedLossCents(shortageQty: number | null, approvedUnitValue: number | null): number | null {
  if (shortageQty === null || !Number.isFinite(shortageQty) || shortageQty < 0) return null;
  if (shortageQty === 0) return 0;
  if (approvedUnitValue === null || !Number.isFinite(approvedUnitValue) || approvedUnitValue <= 0) return null;
  return Math.round(shortageQty * approvedUnitValue * 100);
}
