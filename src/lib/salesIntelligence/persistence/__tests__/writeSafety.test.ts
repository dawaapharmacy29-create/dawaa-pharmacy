import { describe, expect, it } from 'vitest';
import { dropBrokenCharacters, errorText } from '../writeSafety';
import { queueOutcomeOf } from '../../../../../server/whatsapp-analysis-queue';

describe('write safety', () => {
  it('drops half an emoji left by cutting a quote and keeps whole ones', () => {
    const cut = 'تمام 🌸'.slice(0, 6);
    const out = dropBrokenCharacters({ a: [`"${cut}"`], b: 'شكرا 🌸', n: 3, z: null });
    expect(out).toEqual({ a: ['"تمام "'], b: 'شكرا 🌸', n: 3, z: null });
  });
  it('shows the reason of a database error object', () => {
    expect(errorText({ code: 'P0001', message: 'canonical_followup_identity_collision' })).toBe(
      'P0001 | canonical_followup_identity_collision'
    );
    expect(errorText(new Error('x'))).toBe('x');
  });
  it('does not retry a follow-up that only misses the branch, but still retries a lost rating', () => {
    const errors = ['canonical_followup_projection_failed: canonical_followup_projection_metadata_incomplete'];
    const base = { status: 'ok', operationalProjection: { errors } };
    expect(queueOutcomeOf({ ...base, conversationEvaluations: [{ status: 'saved' }] })).toEqual({
      ok: true, outcome: 'saved | followup_missing_branch_or_name', error: null,
    });
    expect(queueOutcomeOf({ ...base, conversationEvaluations: [{ status: 'failed', error: 'x' }] }).ok).toBe(false);
    expect(queueOutcomeOf({ status: 'ok', operationalProjection: { errors: ['other'] } }).ok).toBe(false);
  });
});
