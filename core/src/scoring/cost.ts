import { eq, gt } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { chatMessages, resumeVersions, runs } from "../db/schema";
import { getJson, type HttpOptions } from "../sources/http";
import { toDateInput } from "../time";

/** US dollars per token. */
export interface Prices {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * Anthropic doesn't publish prices in its API, so they're written here, for prompts
 * up to 100K tokens. https://claude.com/pricing#api
 */
const ANTHROPIC_PRICES: Record<string, Prices> = {
  "claude-haiku-5-5": { input: 0.1e-6, output: 0.5e-6, cacheRead: 0.01e-6, cacheWrite: 0.125e-6 },
  "claude-sonnet-5-5": { input: 2e-6, output: 10e-6, cacheRead: 0.1e-6, cacheWrite: 2.5e-6 },
};

export class UnknownModelError extends Error {}

export function getAnthropicPrices(model: string): Prices {
  const prices = ANTHROPIC_PRICES[model];
  if (!prices) {
    throw new UnknownModelError(
      `JobPilot doesn't know the price of ${model}. Add it to core/src/scoring/cost.ts, or use OpenRouter.`,
    );
  }
  return prices;
}

// Only the list's shape is checked here. Each model's prices are checked when it's
// picked, so one odd entry can't break every other model.
const modelListSchema = z.object({ data: z.array(z.object({ id: z.string(), pricing: z.unknown() })) });
const price = z.coerce.number().min(0);
const pricingSchema = z.object({
  prompt: price,
  completion: price,
  input_cache_read: price.optional(),
  input_cache_write: price.optional(),
});
/** Routers like openrouter/auto pick a model per request, so their price is "-1". */
const isVariablePrice = (pricing: unknown) => z.object({ prompt: z.literal("-1") }).safeParse(pricing).success;

const PRICE_LIST_TTL_MS = 60 * 60_000;
let priceList: { fetchedAt: number; models: z.infer<typeof modelListSchema>["data"] } | null = null;

/** From OpenRouter's public model list, which needs no key. Kept for an hour. */
export async function getOpenRouterPrices(model: string, http: HttpOptions = {}): Promise<Prices> {
  // A fake fetch, in tests, always gets its own list.
  if (!priceList || Date.now() - priceList.fetchedAt > PRICE_LIST_TTL_MS || http.fetchFn) {
    const json = await getJson("https://openrouter.ai/api/v1/models", http);
    priceList = { fetchedAt: Date.now(), models: modelListSchema.parse(json).data };
  }
  const found = priceList.models.find(({ id }) => id === model);
  if (!found) throw new UnknownModelError(`OpenRouter has no model called ${model}. Check the id in Settings.`);
  if (isVariablePrice(found.pricing)) {
    throw new UnknownModelError(`${model} has no fixed price, so the budget can't be kept. Pick a specific model in Settings.`);
  }
  const parsed = pricingSchema.safeParse(found.pricing);
  if (!parsed.success) throw new UnknownModelError(`OpenRouter's prices for ${model} couldn't be read`);
  const { prompt, completion, input_cache_read, input_cache_write } = parsed.data;
  return {
    input: prompt,
    output: completion,
    cacheRead: input_cache_read ?? prompt,
    cacheWrite: input_cache_write ?? prompt,
  };
}

/** Rough averages, on the high side so the estimate isn't a nasty surprise. */
const CHARS_PER_TOKEN = 3;
const OUTPUT_TOKENS = 700;

export interface TokenCounts {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const getCost = (tokens: TokenCounts, prices: Prices) =>
  tokens.input * prices.input +
  tokens.output * prices.output +
  tokens.cacheRead * prices.cacheRead +
  tokens.cacheWrite * prices.cacheWrite;

/** Cost of one job, when the instructions and profile are already cached. */
export const estimateJobCost = (system: string, message: string, prices: Prices) =>
  getCost(
    {
      input: message.length / CHARS_PER_TOKEN,
      cacheRead: system.length / CHARS_PER_TOKEN,
      cacheWrite: 0,
      output: OUTPUT_TOKENS,
    },
    prices,
  );

/** What the first job of a run costs on top, to write the cache. */
export const estimateCacheCost = (system: string, prices: Prices) =>
  (system.length / CHARS_PER_TOKEN) * Math.max(0, prices.cacheWrite - prices.cacheRead);


/** What scoring, the chat and tailoring cost from one day to another (YYYY-MM-DD, Toronto time, both included). */
export function getSpendBetween(db: Db, from: string, to: string) {
  const inRange = (date: Date) => toDateInput(date) >= from && toDateInput(date) <= to;
  const scoring = db
    .select({ startedAt: runs.startedAt, stats: runs.stats })
    .from(runs)
    .where(eq(runs.kind, "score"))
    .all()
    .filter((run) => inRange(run.startedAt))
    .reduce((sum, run) => sum + ((run.stats as { cost?: number } | null)?.cost ?? 0), 0);
  const tailoring = db
    .select({ createdAt: resumeVersions.createdAt, cost: resumeVersions.cost })
    .from(resumeVersions)
    .where(gt(resumeVersions.cost, 0))
    .all()
    .filter((version) => inRange(version.createdAt))
    .reduce((sum, version) => sum + version.cost, 0);
  const chat = db
    .select({ createdAt: chatMessages.createdAt, cost: chatMessages.cost })
    .from(chatMessages)
    .where(gt(chatMessages.cost, 0))
    .all()
    .filter((message) => inRange(message.createdAt))
    .reduce((sum, message) => sum + message.cost, 0);
  return { scoring, chat, tailoring, total: scoring + chat + tailoring };
}

/** Scoring and the chat this month, in Toronto time. Both count in the same budget. */
export function getMonthlySpendByKind(db: Db, now = new Date()) {
  const month = toDateInput(now).slice(0, 7);
  return getSpendBetween(db, `${month}-01`, `${month}-31`);
}

/** Real cost of every scoring run and chat answer this month, finished or not. */
export const getMonthlySpend = (db: Db, now = new Date()): number => getMonthlySpendByKind(db, now).total;
