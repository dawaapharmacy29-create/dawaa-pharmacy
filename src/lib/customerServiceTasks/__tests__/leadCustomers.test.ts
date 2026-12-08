import { describe, expect, it } from 'vitest';
import { OUTCOME_CHOICES, followupLabel } from '../leadCustomers';

describe('lead customers', () => {
  it('labels a follow-up by reach first, then what happened', () => {
    expect(followupLabel({ reach: 'no_answer', outcome: null })).toBe('مردّش');
    expect(followupLabel({ reach: 'answered', outcome: 'will_buy' })).toBe('هيشتري');
    expect(followupLabel({ reach: 'answered', outcome: 'complaint_solved' })).toBe('الشكوى اتحلت');
  });

  it('asks for a line only where the choice says nothing by itself', () => {
    expect(OUTCOME_CHOICES.filter((o) => o.needsNote).map((o) => o.key)).toEqual([
      'complaint_open',
      'other',
    ]);
  });
});
