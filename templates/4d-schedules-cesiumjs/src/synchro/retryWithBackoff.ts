/**
 * Retry utility with exponential backoff for 429 (rate-limited) responses.
 *
 * Wraps a fetch-returning function and retries on HTTP 429, doubling the
 * delay each attempt. Non-429 errors pass through immediately.
 */

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  /** Called on every 429 response — lets a ConcurrencyPool reduce its limit. */
  onRateLimit?: () => void;
}

const DEFAULTS: RetryOptions = { maxRetries: 3, baseDelayMs: 1000 };

/**
 * Execute `fn` and retry up to `maxRetries` times on 429 responses.
 * Delay between retries: `baseDelayMs × 2^attempt`.
 * Honours the `Retry-After` header when present (seconds).
 */
export async function retryWithBackoff(
  fn: () => Promise<Response>,
  opts: Partial<RetryOptions> = {},
): Promise<Response> {
  const { maxRetries, baseDelayMs, onRateLimit } = { ...DEFAULTS, ...opts };

  let lastResponse: Response | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fn();

    if (response.status !== 429) return response;

    lastResponse = response;
    onRateLimit?.();
    console.warn(
      `[retryWithBackoff] 429 rate-limited (attempt ${attempt + 1}/${maxRetries + 1})`,
    );

    if (attempt === maxRetries) break;

    const retryAfter = response.headers.get("Retry-After");
    const delayMs = retryAfter
      ? Number(retryAfter) * 1000
      : baseDelayMs * 2 ** attempt;

    await new Promise<void>((r) => setTimeout(r, delayMs));
  }

  // All retries exhausted — return the last 429 response so the caller
  // can handle it (throw, log, etc.) with the original status intact.
  return lastResponse!;
}
