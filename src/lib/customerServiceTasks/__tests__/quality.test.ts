import { describe, expect, it } from 'vitest';
import { missingScores, qualityScore } from '../quality';

describe('customer service quality score', () => {
  it('averages the filled dimensions out of 100', () => {
    expect(qualityScore({ s_message: 5, s_reply: 4, s_record: 3, s_chance: 4 })).toBe(80);
  });

  it('judges a call without a chat on the record and the chance only', () => {
    expect(qualityScore({ s_message: null, s_reply: null, s_record: 5, s_chance: 4 })).toBe(90);
    expect(missingScores({ s_message: null, s_reply: null, s_record: 5, s_chance: 4 })).toEqual([]);
  });

  it('needs the record and the chance before saving', () => {
    expect(missingScores({ s_message: 5, s_reply: 5, s_record: null, s_chance: null })).toEqual([
      'التسجيل',
      'الفرصة',
    ]);
    expect(
      qualityScore({ s_message: null, s_reply: null, s_record: null, s_chance: null })
    ).toBeNull();
  });
});
