// A payroll engine call takes 1.5–3 s and reaches the 15 s statement timeout when the database is busy. Such an
// answer (or a dropped connection) is tried again a little later instead of showing «تعذر» at once; a refusal
// (no permission, bad input) is not retried.

export function isTransientPayrollError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/not_authorized|permission denied|invalid_|42501|22023/i.test(message)) return false;
  return /statement timeout|canceling statement|57014|timed out|timeout|Failed to fetch|NetworkError|fetch failed|Load failed|\b50[234]\b|upstream|connection/i.test(
    message
  );
}

export async function withPayrollRetry<T>(
  task: () => Promise<T>,
  {
    attempts = 3,
    delayMs = 1200,
    signal,
  }: { attempts?: number; delayMs?: number; signal?: AbortSignal } = {}
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      if (signal?.aborted || attempt >= attempts || !isTransientPayrollError(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
    }
  }
}
