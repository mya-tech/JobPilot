import { setTimeout as sleep } from "node:timers/promises";

const TIMEOUT_MS = 30_000;

export interface HttpOptions {
  /** Replaced in tests, so they never touch the network. */
  fetchFn?: typeof fetch;
  retryDelayMs?: number;
}

/** GET with a timeout and one retry. A 404 or 403 won't fix itself, so it isn't retried. */
export async function getText(
  url: string,
  { fetchFn = fetch, retryDelayMs = 2000 }: HttpOptions = {},
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let canRetry = true;
    try {
      const response = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.ok) return await response.text();
      problem = `HTTP ${response.status}`;
      canRetry = response.status === 429 || response.status >= 500;
    } catch (error) {
      const { name, message, cause } = error as Error;
      problem = name === "TimeoutError" ? "timed out" : cause instanceof Error ? cause.message : message;
    }
    if (!canRetry || attempt === 2) throw new Error(`${new URL(url).host}: ${problem}`);
    await sleep(retryDelayMs);
  }
}
