import { describe, expect, it } from 'vitest';
import { cairoWallMs } from '../hourlyTarget';

// The offset is remembered per hour; every instant must still read as the platform's own Cairo clock.
const platform = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'medium' });

describe('cairoWallMs', () => {
  it('matches the platform clock across both summer time changes and the year end', () => {
    for (const day of ['2026-04-23', '2026-10-29', '2026-12-31', '2026-11-26']) {
      for (let minute = 0; minute < 36 * 60; minute += 7) {
        const at = Date.parse(`${day}T12:00:13Z`) + minute * 60_000;
        const wall = new Date(cairoWallMs(new Date(at).toISOString())!).toISOString().slice(0, 19).replace('T', ' ');
        expect(wall).toBe(platform.format(at));
      }
    }
  });
  it('an unreadable instant is null', () => expect(cairoWallMs('')).toBeNull());
});
