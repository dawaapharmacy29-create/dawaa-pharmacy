import { describe, expect, it, vi } from 'vitest';
import { isTransientPayrollError, withPayrollRetry } from '../payrollRetry';

describe('payroll retry', () => {
  it('retries a timeout and gives up on a refusal', async () => {
    expect(isTransientPayrollError(new Error('canceling statement due to statement timeout'))).toBe(
      true
    );
    expect(isTransientPayrollError(new Error('TypeError: Failed to fetch'))).toBe(true);
    expect(isTransientPayrollError(new Error('not_authorized_for_payroll_financial_current'))).toBe(
      false
    );

    const flaky = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('canceling statement due to statement timeout'))
      .mockResolvedValueOnce('ok');
    await expect(withPayrollRetry(flaky, { delayMs: 1 })).resolves.toBe('ok');
    expect(flaky).toHaveBeenCalledTimes(2);

    const refused = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('not_authorized'));
    await expect(withPayrollRetry(refused, { delayMs: 1 })).rejects.toThrow('not_authorized');
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('stops after the last attempt', async () => {
    const down = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('504 upstream'));
    await expect(withPayrollRetry(down, { attempts: 3, delayMs: 1 })).rejects.toThrow('504');
    expect(down).toHaveBeenCalledTimes(3);
  });
});
