import { and, desc, eq, inArray, isNull, ne, notExists } from "drizzle-orm";
import type { Db } from "../db/client";
import { applications, companies, jobs, runs } from "../db/schema";
import { getUsableProfile, type UsableProfile } from "../knowledge/usable";
import { STALE_AFTER_MS, startRun } from "../runs";
import { getSettings } from "../settings/store";
import { estimateCacheCost, estimateJobCost, getAnthropicPrices, getOpenRouterPrices, getMonthlySpend, type Prices } from "./cost";
import { analyzeDescription } from "../tailoring/sanitize";
import { cleanDescription, hashDescription } from "./description";
import { isJobPartial } from "../jobs/partial";
import { askForFit, buildJobMessage, buildSystemPrompt, type FitDetails, type ScoreConfidence } from "./fit";
import { isWorthScoring } from "./precheck";
import { createProvider, getMissingKey, type Provider, ProviderError } from "./providers";
import { getPriority, getTier } from "./priority";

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
  /** The key to add to .env.local, if it's missing. */
  missingKey: string | null;
  model: string;
}

export interface ScoringStats {
  total: number;
  done: number;
  ai: number;
  free: number;
  /** Paid for, but both answers were unusable. Marked "score failed". */
  failed: number;
  estimatedCost: number;
  /** US dollars, from the token counts the API returns. */
  cost: number;
  /** Why it ended before every job was scored. */
  stopped: string | null;
}

type Job = typeof jobs.$inferSelect;

export interface ScoringOptions {
  /** A fake in tests. */
  provider?: Provider;
  profile?: UsableProfile;
  /** Only these jobs, if they need a score. */
  jobIds?: number[];
  /**
   * Scores `jobIds` by the AI whatever their status, application or current score.
   * For "Score this job".
   */
  force?: boolean;
  /**
   * Also the jobs already scored with this description, for after a profile change.
   * Still only open jobs I haven't applied to or skipped.
   */
  rescore?: boolean;
}

/**
 * Open, not skipped, no application, and not scored yet with this description,
 * unless forced. Most urgent first.
 */
function getJobsToScore(db: Db, { jobIds, force = false, rescore = false }: ScoringOptions = {}): Job[] {
  const { freshness } = getSettings(db);
  const boosts = getBoosts(db);
  const urgency = (job: Job) =>
    getPriority(100, getTier(job, freshness), boosts.get(job.companyKey) ?? 1, freshness, job.status === "shortlisted");
  const chosen = jobIds ? inArray(jobs.id, jobIds) : undefined;
  if (force) {
    return db.select().from(jobs).where(and(chosen, ne(jobs.descriptionText, ""))).all();
  }
  return db
    .select()
    .from(jobs)
    .where(
      and(
        chosen,
        isNull(jobs.closedAt),
        isNull(jobs.duplicateOfId),
        inArray(jobs.status, ["new", "shortlisted"]),
        ne(jobs.descriptionText, ""),
        notExists(db.select({ id: applications.id }).from(applications).where(eq(applications.jobId, jobs.id))),
      ),
    )
    .all()
    .filter((job) => rescore || job.scoredHash !== hashDescription(job.descriptionText))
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

function plan(db: Db, profile: UsableProfile, prices: Prices, options: ScoringOptions = {}) {
  const system = buildSystemPrompt(profile);
  const free: Job[] = [];
  const ai: { job: Job; message: string; estimate: number; confidence: ScoreConfidence }[] = [];
  for (const job of getJobsToScore(db, options)) {
    // Without hidden text, invisible characters or sentences aimed at an AI.
    const description = cleanDescription(analyzeDescription(job).text);
    // The title counts too: "React Developer" says a lot. When I ask for one job, I want the AI's view.
    if (!options.force && !isWorthScoring(`${job.title}\n${description}`, profile)) {
      free.push(job);
      continue;
    }
    const partial = isJobPartial(job);
    const message = buildJobMessage(job, description, partial);
    ai.push({
      job,
      message,
      estimate: estimateJobCost(system, message, prices),
      confidence: partial ? "low" : "normal",
    });
  }
  const cost = ai.length === 0 ? 0 : ai.reduce((sum, { estimate }) => sum + estimate, estimateCacheCost(system, prices));
  return { system, free, ai, cost };
}

/**
 * Free: nothing about me or the jobs is sent anywhere. For OpenRouter, the
 * model's prices are read from its public model list.
 */
export async function estimateScoring(
  db: Db,
  profile = getUsableProfile(),
  fetchFn?: typeof fetch,
  options: Pick<ScoringOptions, "rescore"> = {},
): Promise<ScoringEstimate> {
  const { ai: settings, scoring } = getSettings(db);
  const prices =
    settings.provider === "openrouter"
      ? await getOpenRouterPrices(settings.scoringModel, { fetchFn })
      : getAnthropicPrices(settings.scoringModel);
  const { ai, free, cost } = plan(db, profile, prices, options);
  return {
    ai: ai.length,
    free: free.length,
    cost,
    spent: getMonthlySpend(db),
    budget: scoring.monthlyBudget,
    missingKey: getMissingKey(settings),
    model: settings.scoringModel,
  };
}

/**
 * Scores every job that needs it. Each score and its cost are saved right away, so
 * an interrupted run loses nothing and the next one continues where it stopped.
 */
export async function runScoring(db: Db, options: ScoringOptions = {}): Promise<ScoringStats> {
  const provider = options.provider ?? (await createProvider(getSettings(db).ai));
  const profile = options.profile ?? getUsableProfile();
  const startedAt = Date.now();
  const { system, free, ai: queue, cost: estimatedCost } = plan(db, profile, provider.prices, options);
  const { monthlyBudget, concurrency } = getSettings(db).scoring;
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
  const saveScore = (job: Job, fitScore: number | null, fitDetails: FitDetails) =>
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
      const { cost, fit } = await askForFit(provider, system, next.message, next.job.title);
      stats.cost += cost;
      if (fit) {
        saveScore(next.job, fit.score, { ...fit.details, confidence: next.confidence });
        stats.ai++;
      } else {
        saveScore(next.job, null, { method: "failed", reasons: [], gaps: [] });
        stats.failed++;
      }
      stats.done++;
      saveRun();
    } catch (error) {
      // Already retried, so the other jobs would fail the same way.
      const expected = error instanceof ProviderError;
      stats.stopped ??= expected ? error.message : "Something unexpected went wrong";
      if (!expected) throw error;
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
    if (await scoreNext()) await Promise.all(Array.from({ length: concurrency }, worker));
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

export type AutoScoring = { stats: ScoringStats } | { skipped: string };

/**
 * Scores the new jobs of a fetch, with the same rules and budget as a full run.
 * Null when it's turned off or there's nothing new. Never throws: the fetch
 * itself worked, so a problem here is only reported.
 */
export async function scoreAfterFetch(
  db: Db,
  jobIds: number[],
  options: Pick<ScoringOptions, "provider" | "profile"> = {},
): Promise<AutoScoring | null> {
  const { scoring, ai } = getSettings(db);
  if (!scoring.autoScoreAfterFetch || jobIds.length === 0) return null;
  const missingKey = options.provider ? null : getMissingKey(ai);
  if (missingKey) return { skipped: `Not scored: add ${missingKey} to .env.local` };
  try {
    return { stats: await runScoring(db, { ...options, jobIds }) };
  } catch (error) {
    console.error("Scoring after the fetch failed:", error);
    return { skipped: `Not scored: ${error instanceof Error ? error.message : String(error)}` };
  }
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
