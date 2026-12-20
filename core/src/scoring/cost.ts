import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { runs } from "../db/schema";
import { toDateInput } from "../time";

export const SCORING_MODEL = "claude-haiku-5-5";

/** US dollars per token, for prompts up to 100K tokens. https://claude.com/pricing#api */
const PRICE = { input: 0.1e-6, cacheWrite: 0.125e-6, cacheRead: 0.01e-6, output: 0.5e-6 };

/** Rough averages, on the high side so the estimate isn't a nasty surprise. */
const CHARS_PER_TOKEN = 3;
const OUTPUT_TOKENS = 700;

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number | null;
  cache_read_input_tokens: number | null;
}

export const getCost = (usage: Usage) =>
  usage.input_tokens * PRICE.input +
  (usage.cache_creation_input_tokens ?? 0) * PRICE.cacheWrite +
  (usage.cache_read_input_tokens ?? 0) * PRICE.cacheRead +
  usage.output_tokens * PRICE.output;

/** Cost of one job, when the instructions and profile are already cached. */
export const estimateJobCost = (system: string, message: string) =>
  getCost({
    input_tokens: message.length / CHARS_PER_TOKEN,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: system.length / CHARS_PER_TOKEN,
    output_tokens: OUTPUT_TOKENS,
  });

/** What the first job of a run costs on top, to write the cache. */
export const estimateCacheCost = (system: string) =>
  (system.length / CHARS_PER_TOKEN) * (PRICE.cacheWrite - PRICE.cacheRead);

/** Real cost of every scoring run this month, in Toronto time, finished or not. */
export function getMonthlySpend(db: Db, now = new Date()): number {
  const month = (date: Date) => toDateInput(date).slice(0, 7);
  return db
    .select({ startedAt: runs.startedAt, stats: runs.stats })
    .from(runs)
    .where(eq(runs.kind, "score"))
    .all()
    .filter((run) => month(run.startedAt) === month(now))
    .reduce((sum, run) => sum + ((run.stats as { cost?: number } | null)?.cost ?? 0), 0);
}
