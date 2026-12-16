import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPharmacyProductIndex, PRODUCT_CATALOG_TTL_MS } from '../pharmacyProductCatalogRepository';

function fakeClient(range: ReturnType<typeof vi.fn>) {
  return { from: () => ({ select: () => ({ order: () => ({ range }) }) }) };
}
const row = { id: '1', name: 'بنادول', product_code: '10', normalized_name: 'بنادول', price: 50 };

describe('product catalog cache', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('reads the catalog once for many conversations, then refreshes it after the limit', async () => {
    const range = vi.fn().mockResolvedValue({ data: [row], error: null });
    const client = fakeClient(range);
    const first = await fetchPharmacyProductIndex(client);
    expect(await fetchPharmacyProductIndex(client)).toBe(first);
    expect(range).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(PRODUCT_CATALOG_TTL_MS);
    await fetchPharmacyProductIndex(client);
    expect(range).toHaveBeenCalledTimes(2);
  });

  it('does not keep a failed read', async () => {
    const range = vi.fn()
      .mockResolvedValueOnce({ data: null, error: new Error('timeout') })
      .mockResolvedValue({ data: [row], error: null });
    const client = fakeClient(range);
    await expect(fetchPharmacyProductIndex(client)).rejects.toThrow('timeout');
    await fetchPharmacyProductIndex(client);
    expect(range).toHaveBeenCalledTimes(2);
  });
});
