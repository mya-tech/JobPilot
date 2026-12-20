import Anthropic from "@anthropic-ai/sdk";
import { and, desc, eq, inArray, isNull, ne, notExists } from "drizzle-orm";
import type { Db } from "../db/client";
import { applications, companies, jobs, runs } from "../db/schema";
import { getEnv } from "../env";
import { getUsableProfile, type UsableProfile } from "../knowledge/usable";
import { STALE_AFTER_MS, startRun } from "../runs";
import { getSettings } from "../settings/store";
import { estimateCacheCost, estimateJobCost, getMonthlySpend } from "./cost";
import { cleanDescription, hashDescription } from "./description";
import { askForFit, buildJobMessage, buildSystemPrompt, type FitDetails } from "./fit";
import { isWorthScoring } from "./precheck";
import { getPriority, getTier } from "./priority";

const CONCURRENCY = 4;
const PRECHECK_SCORE = 10;
/** Stops before the run would count as interrupted and a second one could start. */
const MAX_DURATION_MS = STALE_AFTER_MS - 3 * 60_000;

export interface ScoringEstimate {
  /** Jobs the AI would score. */
  ai: number;
  /** Jobs that get a low score for free. */
  free: number;
  cost: number;
  spent: number;
  budget: number;
  /** False when ANTHROPIC_API_KEY is missing. */
  hasKey: boolean;
}

export interface ScoringStats {
  total: number;
  done: number;
  ai: number;
  free: number;
  /** Paid for, but the answer couldn't be used. Tried again in the next run. */
  failed: number;
  estimatedCost: number;
  /** US dollars, from the token counts the API returns. */
  cost: number;
  /** Why it ended before every job was scored. */
  stopped: string | null;
}

type Job = typeof jobs.$inferSelect;

/** Open, not skipped, no application, and not scored yet with this description. Most urgent first. */
function getJobsToScore(db: Db): Job[] {
  const { freshness } = getSettings(db);
  const boosts = getBoosts(db);
  const urgency = (job: Job) =>
    getPriority(100, getTier(job, freshness), boosts.get(job.companyKey) ?? 1, freshness);
  return db
    .select()
    .from(jobs)
    .where(
      and(
        isNull(jobs.closedAt),
        isNull(jobs.duplicateOfId),
        inArray(jobs.status, ["new", "shortlisted"]),
        ne(jobs.descriptionText, ""),
        notExists(db.select({ id: applications.id }).from(applications).where(eq(applications.jobId, jobs.id))),
      ),
    )
    .all()
    .filter((job) => job.scoredHash !== hashDescription(job.descriptionText))
    .sort((a, b) => urgency(b) - urgency(a));
}

const getBoosts = (db: Db) =>
  new Map(
    db
      .select({ key: companies.companyKey, boost: companies.boost })
      .from(companies)
      .all()
      .map(({ key, boost }) => [key, boost]),
  );

function plan(db: Db, profile: UsableProfile) {
  const system = buildSystemPrompt(profile);
  const free: Job[] = [];
  const ai: { job: Job; message: string; estimate: number }[] = [];
  for (const job of getJobsToScore(db)) {
    const description = cleanDescription(job.descriptionText);
    // The title counts too: "React Developer" says a lot.
    if (!isWorthScoring(`${job.title}\n${description}`, profile)) {
      free.push(job);
      continue;
    }
    const message = buildJobMessage(job, description);
    ai.push({ job, message, estimate: estimateJobCost(system, message) });
  }
  const cost = ai.length === 0 ? 0 : ai.reduce((sum, { estimate }) => sum + estimate, estimateCacheCost(system));
  return { system, free, ai, cost };
}

/** Free: nothing is sent anywhere. */
export function estimateScoring(db: Db, profile = getUsableProfile()): ScoringEstimate {
  const { ai, free, cost } = plan(db, profile);
  return {
    ai: ai.length,
    free: free.length,
    cost,
    spent: getMonthlySpend(db),
    budget: getSettings(db).scoring.monthlyBudget,
    hasKey: getEnv("ANTHROPIC_API_KEY") !== undefined,
  };
}

export class MissingKeyError extends Error {}

function createClient() {
  const apiKey = getEnv("ANTHROPIC_API_KEY");
  if (!apiKey) throw new MissingKeyError("Add ANTHROPIC_API_KEY to .env.local to score jobs");
  return new Anthropic({ apiKey, authToken: null, maxRetries: 4, timeout: 60_000 });
}

const describeApiError = (error: unknown) => {
  if (error instanceof Anthropic.AuthenticationError) return "Anthropic refused the API key";
  if (error instanceof Anthropic.RateLimitError) return "Anthropic's rate limit was reached. Try again later";
  if (error instanceof Anthropic.APIConnectionError) return "Anthropic couldn't be reached";
  if (error instanceof Anthropic.APIError) return `Anthropic answered with an error: ${error.message}`;
  return null;
};

/**
 * Scores every job that needs it. Each score and its cost are saved right away, so
 * an interrupted run loses nothing and the next one continues where it stopped.
 */
export async function runScoring(
  db: Db,
  client: Anthropic = createClient(),
  profile: UsableProfile = getUsableProfile(),
): Promise<ScoringStats> {
  const startedAt = Date.now();
  const { system, free, ai: queue, cost: estimatedCost } = plan(db, profile);
  const { monthlyBudget } = getSettings(db).scoring;
  const spentBefore = getMonthlySpend(db);
  const stats: ScoringStats = {
    total: free.length + queue.length,
    done: 0,
    ai: 0,
    free: 0,
    failed: 0,
    estimatedCost,
    cost: 0,
    stopped: null,
  };
  const runId = startRun(db, "score", stats);
  const saveRun = (values: Partial<typeof runs.$inferInsert> = {}) =>
    db.update(runs).set({ ...values, stats }).where(eq(runs.id, runId)).run();
  const saveScore = (job: Job, fitScore: number, fitDetails: FitDetails) =>
    db
      .update(jobs)
      .set({ fitScore, fitDetails, scoredHash: hashDescription(job.descriptionText) })
      .where(eq(jobs.id, job.id))
      .run();

  /** Estimated cost of the requests that haven't been answered yet. */
  let pending = 0;

  async function scoreNext(): Promise<boolean> {
    const next = queue[0];
    if (!next || stats.stopped) return false;
    if (spentBefore + stats.cost + pending + next.estimate > monthlyBudget) {
      stats.stopped = `The monthly budget of $${monthlyBudget} is reached`;
      return false;
    }
    if (Date.now() - startedAt > MAX_DURATION_MS) {
      stats.stopped = "This took too long. Score again to continue";
      return false;
    }
    queue.shift();
    pending += next.estimate;
    try {
      const { cost, fit } = await askForFit(client, system, next.message, next.job.title);
      stats.cost += cost;
      if (fit) {
        saveScore(next.job, fit.score, fit.details);
        stats.ai++;
      } else {
        stats.failed++;
      }
      stats.done++;
      saveRun();
    } catch (error) {
      // The SDK already retried, so the other jobs would fail the same way.
      const problem = describeApiError(error);
      stats.stopped ??= problem ?? "Something unexpected went wrong";
      if (!problem) throw error;
      return false;
    } finally {
      pending -= next.estimate;
    }
    return true;
  }
  async function worker() {
    while (await scoreNext());
  }

  try {
    for (const job of free) {
      saveScore(job, PRECHECK_SCORE, {
        method: "precheck",
        reasons: [],
        gaps: ["The posting mentions none of your skills"],
      });
      stats.free++;
      stats.done++;
    }
    saveRun();
    // The first one alone, because the others can only read the cache once it's written.
    if (await scoreNext()) await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  } catch (error) {
    saveRun({
      status: "failed",
      error: error instanceof Error ? error.message : String(error),
      finishedAt: new Date(),
    });
    throw error;
  }
  saveRun({ status: "ok", finishedAt: new Date() });
  return stats;
}

/** The last finished run, to show what it really cost. */
export function getLastScoring(db: Db): (ScoringStats & { finishedAt: Date }) | null {
  const run = db
    .select()
    .from(runs)
    .where(and(eq(runs.kind, "score"), eq(runs.status, "ok")))
    .orderBy(desc(runs.id))
    .limit(1)
    .get();
  return run?.finishedAt ? { ...(run.stats as ScoringStats), finishedAt: run.finishedAt } : null;
}
