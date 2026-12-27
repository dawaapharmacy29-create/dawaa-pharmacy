import { describe, expect, it } from 'vitest';
import { freshness, type MorningUploads } from '../morningFiles';

const today = '2026-12-19';
const at = '2026-12-19T08:00:00+02:00';
const shami = 'فرع الشامي';
const oneBranch: MorningUploads = {
  now: at,
  restricted_branch: shami,
  sales: [{ branch: shami, last_invoice_at: at, uploaded_at: at }],
  items: [{ branch: shami, last_invoice_at: at, uploaded_at: at }],
  customers: { uploaded_at: at, added_at: at },
  purchases: [
    { store: 'الفرعية الشامي', branch: shami, uploaded_at: at, last_day: today, last_invoice_at: at },
    { store: 'مخزن د معاذ', branch: shami, uploaded_at: at, last_day: today, last_invoice_at: at },
  ],
};
describe('morning file readiness by assigned branch', () => {
  it('counts only Shami files for a Shami-scoped account', () => {
    expect(freshness(oneBranch, today)).toEqual({ sales: true, items: true, customers: true, purchases: true });
  });
  it('still checks both branches for managers and unscoped accounts', () => {
    expect(freshness({ ...oneBranch, restricted_branch: null }, today)).toEqual({ sales: false, items: false, customers: true, purchases: false });
  });
  it('does not confuse Shokry files with Shami files', () => {
    expect(freshness({ ...oneBranch, sales: [{ ...oneBranch.sales[0], branch: 'فرع شكري' }] }, today).sales).toBe(false);
  });
});
