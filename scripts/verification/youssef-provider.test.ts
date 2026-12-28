import { it, expect, vi, describe } from 'vitest';
import { policy, reviewLocalText, readSuggestion } from '../../src/lib/youssefProvider';
import { startAdvisor } from '../../src/lib/youssefLocalAdvisor';
describe('optional local suggestions', () => {
  it('does not enable paid, local network or non-manager providers', () => {
    expect(policy({ provider: 'openai', enabled: true, monthlyCapCents: 100 }, true)).toBe(
      'server-disabled'
    );
    expect(policy({ provider: 'openai', enabled: true, monthlyCapCents: 0 }, true)).toBe(
      'limit-required'
    );
    expect(policy({ provider: 'ollama', enabled: true, approvedGatewayId: 'demo' }, true)).toBe(
      'server-disabled'
    );
    expect(policy({ provider: 'browser', enabled: true }, false)).toBe('off');
  });
  it('admits only static reports and rejects unexpected claims or figures', () => {
    expect(readSuggestion('stock')).toBe('الرواكد');
    for (const token of [
      'payroll',
      '__proto__',
      'sql',
      'stock;',
      'constructor',
      'https://example.com',
    ])
      expect(readSuggestion(token)).toBeUndefined();
    expect(() => reviewLocalText('خصم ٧٠٪', '٣٠٪')).toThrow();
    expect(() => reviewLocalText('تم تسجيل المبيعات', '')).toThrow();
    expect(reviewLocalText('راجع مبيعات ٣٠ يوم', '30 يوم')).toContain('راجع');
  });
  it('uses separate on-device sessions for consecutive prompts', async () => {
    const destroy = vi.fn();
    const create = vi.fn(async () => ({ prompt: async () => 'فكرة', destroy }));
    vi.stubGlobal('window', { LanguageModel: { create } });
    try {
      const controller = new AbortController(),
        assistant = await startAdvisor('ar', controller.signal);
      await assistant.ask('a', '', controller.signal);
      await assistant.ask('b', '', controller.signal);
      expect(create).toHaveBeenCalledTimes(2);
      expect(destroy).toHaveBeenCalledTimes(2);
      assistant.close();
      await expect(assistant.ask('c', '', controller.signal)).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
