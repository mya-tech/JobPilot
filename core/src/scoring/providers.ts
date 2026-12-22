import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { getEnv } from "../env";
import type { Settings } from "../settings/schema";
import { getAnthropicPrices, getCost, getOpenRouterPrices, type Prices } from "./cost";

/** One answer, whatever the provider. */
export interface Answer {
  /** US dollars, paid even when the answer can't be used. */
  cost: number;
  text: string;
  /** False when the answer was cut off, refused or filtered. */
  complete: boolean;
}

export interface Provider {
  name: string;
  prices: Prices;
  /** The system prompt is the same for every job, so it's cached when the model allows. */
  ask(system: string, message: string, jsonSchema: Record<string, unknown>): Promise<Answer>;
}

/** Stops the whole run: the other jobs would fail the same way. */
export class ProviderError extends Error {}
export class MissingKeyError extends Error {}

const KEYS = { openrouter: "OPENROUTER_API_KEY", anthropic: "ANTHROPIC_API_KEY" } as const;
const MAX_TOKENS = 4000;

/** Which key to add to .env.local, or null when the chosen provider has one. */
export const getMissingKey = (ai: Settings["ai"]) => (getEnv(KEYS[ai.provider]) ? null : KEYS[ai.provider]);

export interface ProviderOptions {
  fetchFn?: typeof fetch;
  /** Another model than the scoring one, e.g. for tailoring. */
  model?: string;
  /** How hard Claude thinks. Low for scoring. */
  effort?: "low" | "medium";
  maxTokens?: number;
  /** Wait before retrying a busy provider. */
  retryDelayMs?: number;
}

export async function createProvider(ai: Settings["ai"], options: ProviderOptions = {}): Promise<Provider> {
  const key = getEnv(KEYS[ai.provider]);
  if (!key) throw new MissingKeyError(`Add ${KEYS[ai.provider]} to .env.local to use the AI`);
  const model = options.model ?? ai.scoringModel;
  return ai.provider === "openrouter" ? openRouter(key, model, options) : anthropic(key, model, options);
}

function anthropic(apiKey: string, model: string, { fetchFn, effort = "low", maxTokens = MAX_TOKENS }: ProviderOptions): Provider {
  const prices = getAnthropicPrices(model);
  const client = new Anthropic({ apiKey, authToken: null, maxRetries: 4, timeout: 60_000, fetch: fetchFn });
  return {
    name: "Anthropic",
    prices,
    async ask(system, message, jsonSchema) {
      try {
        const response = await client.messages.create({
          model,
          max_tokens: maxTokens,
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: message }],
          output_config: { effort, format: { type: "json_schema", schema: jsonSchema } },
        });
        const { usage } = response;
        return {
          cost: getCost(
            {
              input: usage.input_tokens,
              output: usage.output_tokens,
              cacheRead: usage.cache_read_input_tokens ?? 0,
              cacheWrite: usage.cache_creation_input_tokens ?? 0,
            },
            prices,
          ),
          text: response.content.map((block) => (block.type === "text" ? block.text : "")).join(""),
          complete: response.stop_reason === "end_turn",
        };
      } catch (error) {
        // The SDK already retried what was worth retrying.
        if (error instanceof Anthropic.AuthenticationError) throw new ProviderError("Anthropic refused the API key");
        if (error instanceof Anthropic.RateLimitError) {
          throw new ProviderError("Anthropic's rate limit was reached. Try again later");
        }
        if (error instanceof Anthropic.APIConnectionError) throw new ProviderError("Anthropic couldn't be reached");
        if (error instanceof Anthropic.APIError) {
          throw new ProviderError(`Anthropic answered with an error: ${error.message}`);
        }
        throw error;
      }
    },
  };
}

const openRouterError = z.object({ code: z.union([z.number(), z.string()]).optional(), message: z.string() });
const openRouterResponse = z.object({
  error: openRouterError.optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable(),
        message: z.object({ content: z.string().nullable() }).optional(),
        error: openRouterError.optional(),
      }),
    )
    .optional(),
  usage: z.object({ cost: z.number() }).optional(),
});

const OPENROUTER_MESSAGES: Record<number, string> = {
  401: "OpenRouter refused the API key",
  402: "Your OpenRouter account has no credit left",
  429: "OpenRouter's rate limit was reached. Try again later",
};
/** Worth a second try: rate limited, provider down or busy, timed out. */
const RETRY_STATUSES = new Set([408, 429, 502, 503, 504]);
const MAX_ATTEMPTS = 4;
/** The longest wait a Retry-After header can ask for. Longer, and the run stops instead. */
const MAX_RETRY_AFTER_MS = 30_000;

/** Seconds from the Retry-After header, or a growing default wait. */
function getRetryDelay(response: Response, attempt: number, retryDelayMs: number) {
  const seconds = Number(response.headers.get("retry-after"));
  return response.headers.has("retry-after") && Number.isFinite(seconds) && seconds >= 0
    ? Math.min(seconds * 1000, MAX_RETRY_AFTER_MS)
    : retryDelayMs * attempt;
}

/**
 * OpenRouter's OpenAI-style chat completions. Its prices come from its model
 * list, and the real cost of each answer from the answer itself.
 */
async function openRouter(apiKey: string, model: string, options: ProviderOptions): Promise<Provider> {
  const { fetchFn = fetch, retryDelayMs = 3000 } = options;
  const prices = await getOpenRouterPrices(model, { fetchFn: options.fetchFn });
  const isClaude = /^~?anthropic\//.test(model);

  async function post(body: unknown) {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await fetchFn("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            // Recommended by OpenRouter, to name the app in its stats.
            "HTTP-Referer": "http://localhost:3000",
            "X-OpenRouter-Title": "JobPilot",
            "X-Title": "JobPilot",
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(90_000),
        });
      } catch (error) {
        if (attempt < MAX_ATTEMPTS) {
          await sleep(retryDelayMs * attempt);
          continue;
        }
        throw new ProviderError(`OpenRouter couldn't be reached: ${(error as Error).message}`);
      }
      const json: unknown = await response.json().catch(() => ({}));
      if (response.ok) return json;
      if (RETRY_STATUSES.has(response.status) && attempt < MAX_ATTEMPTS) {
        await sleep(getRetryDelay(response, attempt, retryDelayMs));
        continue;
      }
      const message = openRouterResponse.safeParse(json).data?.error?.message ?? response.statusText;
      throw new ProviderError(
        OPENROUTER_MESSAGES[response.status] ?? `OpenRouter answered with an error (${response.status}): ${message}`,
      );
    }
  }

  return {
    name: "OpenRouter",
    prices,
    async ask(system, message, jsonSchema) {
      const json = await post({
        model,
        max_tokens: options.maxTokens ?? MAX_TOKENS,
        messages: [
          {
            role: "system",
            // OpenRouter passes cache_control on to Anthropic. Other models would reject it.
            content: [{ type: "text", text: system, ...(isClaude && { cache_control: { type: "ephemeral" } }) }],
          },
          { role: "user", content: message },
        ],
        response_format: { type: "json_schema", json_schema: { name: "fit", strict: true, schema: jsonSchema } },
        ...(isClaude && { reasoning: { effort: options.effort ?? "low" } }),
        // Only send it to servers that really enforce the JSON schema.
        provider: { require_parameters: true },
      });
      const parsed = openRouterResponse.safeParse(json);
      if (!parsed.success) throw new ProviderError("OpenRouter sent an answer JobPilot doesn't understand");
      const { error, choices = [], usage } = parsed.data;
      // Errors can come back with a 200, once the provider has accepted the request.
      if (error) throw new ProviderError(`OpenRouter answered with an error: ${error.message}`);
      const [choice] = choices;
      return {
        cost: usage?.cost ?? 0,
        text: choice?.message?.content ?? "",
        complete: !choice?.error && choice?.finish_reason === "stop",
      };
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
