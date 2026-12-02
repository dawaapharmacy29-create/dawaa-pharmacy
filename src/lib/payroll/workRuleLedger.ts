// The owner's work rules (قواعد الشغل) as they sit on the payroll manual ledger: category 'work_rule', an earning for a
// reward and a deduction for a penalty. Cancelling one adds an adjustment that undoes it (reversal_of = its id).

export type WorkRuleLedgerLine = {
  /** «2/12». */
  date: string;
  title: string;
  /** Positive for a reward, negative for a penalty. */
  amount: number;
  note: string;
  by: string;
  cancelled: boolean;
};

export type WorkRuleLedgerTotals = {
  /** Rewards still standing. */
  rewards: number;
  /** Penalties still standing. */
  penalties: number;
  /** Raw earnings on the ledger (cancelled ones included): already inside the engine's manual earnings. */
  earned: number;
  /** Raw cancelling adjustments: already inside the engine's manual adjustment. */
  adjustments: number;
  /** The part of the adjustments that gives back a penalty: the engine counted the penalty in its deductions. */
  penaltyReversals: number;
  lines: WorkRuleLedgerLine[];
  /** «نسيان البصمة ×2، تقييم عالي من عميل». */
  summary: string;
};

type Entry = Record<string, unknown>;
const num = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (value: number) => Math.round(value * 100) / 100;
const kindOf = (entry: Entry) => String(entry.entry_kind ?? entry.kind ?? '');

function shortDate(entry: Entry) {
  const meta = (entry.metadata || {}) as Record<string, unknown>;
  const raw = String(meta.incident_date || entry.created_at || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? `${Number(raw.slice(8))}/${Number(raw.slice(5, 7))}`
    : '';
}

export function workRuleLedgerTotals(
  entries: ReadonlyArray<Entry> | null | undefined
): WorkRuleLedgerTotals {
  const rows = (entries || []).filter((entry) => entry.category === 'work_rule');
  const cancelled = new Set(
    rows
      .map((entry) => entry.reversal_of)
      .filter(Boolean)
      .map(String)
  );
  let earned = 0;
  let deducted = 0;
  let adjustments = 0;
  let rewardReversals = 0;
  let penaltyReversals = 0;
  const lines: WorkRuleLedgerLine[] = [];
  for (const entry of rows) {
    const signed = num(entry.signed_amount);
    const kind = kindOf(entry);
    if (kind === 'earning') earned += signed;
    else if (kind === 'deduction') deducted += -signed;
    else if (kind === 'adjustment') {
      adjustments += signed;
      if (signed < 0) rewardReversals += signed;
      else penaltyReversals += signed;
      continue;
    }
    if (kind !== 'earning' && kind !== 'deduction') continue;
    const note = String(entry.reference_note ?? '');
    lines.push({
      date: shortDate(entry),
      title: String(entry.reason ?? '').replace(/^(مكافأة|جزاء) قاعدة:\s*/, ''),
      amount: signed,
      note: note.includes(' · ') ? note.slice(note.indexOf(' · ') + 3) : '',
      by: String(entry.created_by_name ?? ''),
      cancelled: entry.id != null && cancelled.has(String(entry.id)),
    });
  }
  const counts = new Map<string, number>();
  for (const line of lines)
    if (!line.cancelled) counts.set(line.title, (counts.get(line.title) || 0) + 1);
  return {
    rewards: r2(earned + rewardReversals),
    penalties: r2(deducted - penaltyReversals),
    earned: r2(earned),
    adjustments: r2(adjustments),
    penaltyReversals: r2(penaltyReversals),
    lines,
    summary: [...counts]
      .map(([title, times]) => (times > 1 ? `${title} ×${times}` : title))
      .join('، '),
  };
}
