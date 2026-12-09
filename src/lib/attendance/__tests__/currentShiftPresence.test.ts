import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { categorizeShiftRole } from '../currentShiftPresenceService';

describe('team page shift presence', () => {
  it('puts managers with the doctors and the customer service team with the assistants', () => {
    expect(categorizeShiftRole('branch_manager', 'د اميرة')).toBe('doctors');
    expect(categorizeShiftRole('مدير المشتريات', 'د وائل')).toBe('doctors');
    expect(categorizeShiftRole('صيدلاني', 'د اسلام فاروق')).toBe('doctors');
    expect(categorizeShiftRole('فريق دواء ألفا', 'هاجر')).toBe('assistants');
    expect(categorizeShiftRole('مساعد صيدلي', 'ا عبد الحميد')).toBe('assistants');
    expect(categorizeShiftRole('delivery', 'محمد الديب')).toBe('delivery');
    expect(categorizeShiftRole(null, 'محمد')).toBe('assistants');
  });

  it('reads the live presence function, never the legacy attendance table', () => {
    const code = readFileSync(new URL('../currentShiftPresenceService.ts', import.meta.url), 'utf8');
    expect(code).toContain("rpc('current_shift_presence_v1')");
    expect(code).not.toMatch(/from\('attendance'\)|from\('shift_schedules'\)/);
  });
});
