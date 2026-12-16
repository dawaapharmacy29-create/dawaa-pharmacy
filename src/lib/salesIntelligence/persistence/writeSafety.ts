/** Supabase errors are plain objects, so String(error) would hide the reason as "[object Object]". */
export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const { code, message, details } = error as Record<string, unknown>;
    const text = [code, message, details].filter(Boolean).map(String).join(' | ');
    return text || JSON.stringify(error);
  }
  return String(error);
}

/**
 * Evidence quotes are cut at a fixed length, which can split an emoji in half. The API rejects the
 * whole request for one half character, so the orphaned half is dropped before writing.
 */
export function dropBrokenCharacters<T>(value: T): T {
  if (typeof value === 'string') return value.replace(/\p{Surrogate}/gu, '') as T;
  if (Array.isArray(value)) return value.map(dropBrokenCharacters) as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, dropBrokenCharacters(entry)])
    ) as T;
  }
  return value;
}
