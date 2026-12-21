import { setTimeout as sleep } from "node:timers/promises";

const TIMEOUT_MS = 30_000;
/** Every request says what it is. */
export const USER_AGENT = "JobPilot";

export interface HttpOptions {
  /** Replaced in tests, so they never touch the network. */
  fetchFn?: typeof fetch;
  retryDelayMs?: number;
  /** Off when every request counts towards a limit. */
  retry?: boolean;
  /**
   * A redirect fails instead of being followed. For guessed board names: an unknown
   * one sends to the ATS's home page.
   */
  noRedirect?: boolean;
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** What the server said. May repeat the request, so don't show it. */
    readonly body = "",
  ) {
    super(message);
  }
}

/** The site asks for a CAPTCHA. JobPilot never tries to get past one. */
export class BotCheckError extends Error {}

/**
 * GET, or POST when there is a body, with a timeout and one retry by default. A 404 or 403
 * won't fix itself, so it isn't retried.
 */
export async function getText(
  url: string,
  { fetchFn = fetch, retryDelayMs = 2000, retry = true, noRedirect = false }: HttpOptions = {},
  body?: unknown,
): Promise<string> {
  const { host } = new URL(url);
  for (let attempt = 1; ; attempt++) {
    let failure: Error;
    try {
      const response = await fetchFn(url, {
        method: body ? "POST" : "GET",
        redirect: noRedirect ? "manual" : "follow",
        headers: {
          accept: "application/json, text/html",
          "user-agent": USER_AGENT,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return await response.text();
      if (response.headers.get("cf-mitigated") === "challenge") {
        throw new BotCheckError(`${host} asks for a CAPTCHA`);
      }
      failure = new HttpError(`${host}: HTTP ${response.status}`, response.status, await response.text());
      if (response.status !== 429 && response.status < 500) throw failure;
    } catch (error) {
      if (error instanceof BotCheckError || error instanceof HttpError) throw error;
      const { name, message, cause } = error as Error;
      const problem = name === "TimeoutError" ? "timed out" : cause instanceof Error ? cause.message : message;
      failure = new Error(`${host}: ${problem}`);
    }
    if (!retry || attempt === 2) throw failure;
    await sleep(retryDelayMs);
  }
}

export const getJson = async (url: string, http?: HttpOptions, body?: unknown): Promise<unknown> =>
  JSON.parse(await getText(url, http, body));
