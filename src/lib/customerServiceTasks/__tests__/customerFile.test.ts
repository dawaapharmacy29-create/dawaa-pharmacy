import { describe, expect, it } from 'vitest';
import { STATE_LABELS, daysAgo } from '../customerFile';

describe('customer file', () => {
  it('says how long ago a day was', () => {
    expect(daysAgo('2026-12-08', '2026-12-08')).toBe('النهارده');
    expect(daysAgo('2026-12-07T10:00:00Z', '2026-12-08')).toBe('امبارح');
    expect(daysAgo('2026-12-01', '2026-12-08')).toBe('من 7 يوم');
    expect(daysAgo(null, '2026-12-08')).toBe('—');
  });
  it('labels every customer state', () => {
    expect(Object.keys(STATE_LABELS).sort()).toEqual(
      ['complaint', 'new_customer', 'overdue', 'vip_slipping', 'winback'].sort()
    );
  });
});
