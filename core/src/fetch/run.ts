import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { companies, type JOB_SOURCES, jobs, runs } from "../db/schema";
import { startRun } from "../runs";
import { skipOldJobs } from "../jobs/review";
import { discoverBoards } from "./discover";
import { readCareerPages } from "../jobs/full";
import { getCompanyJobs, type SaveResult, saveBoard, saveJobs } from "../jobs/save";
import type { Settings } from "../settings/schema";
import { getSettings } from "../settings/store";
import { canFetch, isBoardAts } from "../sources";
import { loadJobs, openBoard } from "../sources/board";
import { fetchAdzuna, getAdzunaKeys } from "../sources/adzuna";
import { detectAts } from "../sources/detect";
import { BotCheckError, getText, type HttpOptions } from "../sources/http";
import { fetchWorkday } from "../sources/workday";

const CONCURRENCY = 3;
/** A site that showed a CAPTCHA is left alone for a day. */
const BLOCKED_FOR_MS = 24 * 60 * 60_000;

export interface FetchStats extends Omit<SaveResult, "newIds" | "rescoreIds"> {
  /** New jobs to score: they passed the filters and aren't too old. */
  newJobIds: number[];
  /** Jobs scored from an excerpt that now have their full description. */
  rescoreJobIds: number[];
  /** New jobs per source, e.g. { greenhouse: 3, adzuna: 2 }. */
  newBySource: Partial<Record<(typeof JOB_SOURCES)[number], number>>;
  /** Companies whose own board was found from an Adzuna job, and added to the watchlist. */
  discovered: string[];
  /** Adzuna jobs that got their full description from the employer's careers page. */
  fromCareerPages: number;
  /** New jobs that got older than the maximum age since the last fetch. */
  tooOld: number;
  /** Companies to check, and how many are done. */
  total: number;
  done: number;
  errors: number;
  /** Every request to Adzuna, including failed ones. */
  adzunaCalls: number;
  /** Things I should know that aren't tied to one company. */
  warnings: string[];
}

type Company = typeof companies.$inferSelect;

const describeError = (error: unknown) => {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return `Unexpected data from the board: ${z.core.toDotPath(issue?.path ?? [])}: ${issue?.message}`;
  }
  return error instanceof Error ? error.message : String(error);
};

/** Looks for a known job board on the careers page. Saves the answer, so it happens once. */
async function findAts(db: Db, company: Company, http: HttpOptions): Promise<Company> {
  if (company.ats || !company.careersUrl) return company;
  const found = detectAts(await getText(company.careersUrl, http)) ?? { ats: "other" as const };
  db.update(companies).set(found).where(eq(companies.id, company.id)).run();
  return { ...company, ...found };
}

async function fetchCompany(
  db: Db,
  listed: Company,
  filters: Settings["filters"],
  http: HttpOptions,
): Promise<SaveResult> {
  const company = await findAts(db, listed, http);
  const source = company.ats;
  if (source === "workday") {
    const { name, tenant, site } = company;
    if (!tenant || !site) throw new Error("The Workday tenant or site is missing");
    const known = getCompanyJobs(db, name, source).map((job) => ({ ...job, closed: job.closedAt !== null }));
    const { jobs, openIds } = await fetchWorkday({ company: name, tenant, site }, filters, known, http);
    return saveBoard(db, { company: name, source }, jobs, filters, openIds);
  }

  if (!isBoardAts(source)) return { new: 0, updated: 0, closed: 0, newIds: [], rescoreIds: [] };
  if (!company.slug) throw new Error("The board name (slug) is missing");
  const board = await openBoard(source, { company: company.name, slug: company.slug }, http);
  const { jobs, openIds } = await loadJobs(board, filters, getCompanyJobs(db, company.name, source));
  return saveBoard(db, { company: company.name, source }, jobs, filters, openIds);
}

function countBySource(db: Db, ids: number[]): FetchStats["newBySource"] {
  const counts: FetchStats["newBySource"] = {};
  for (const { source } of db.select({ source: jobs.source }).from(jobs).where(inArray(jobs.id, ids)).all()) {
    counts[source] = (counts[source] ?? 0) + 1;
  }
  return counts;
}

/** Fetches every company on the watchlist that has an adapter. One failure doesn't stop the rest. */
export async function runFetch(
  db: Db,
  http: HttpOptions = {},
  adzunaKeys = getAdzunaKeys(),
): Promise<FetchStats> {
  const { filters, sources } = getSettings(db);
  const useAdzuna = sources.adzunaEnabled && adzunaKeys !== null;
  const queue = db
    .select()
    .from(companies)
    .all()
    .filter(
      ({ ats, blockedAt }) =>
        (!ats || canFetch(ats)) && !(blockedAt && Date.now() - blockedAt.getTime() < BLOCKED_FOR_MS),
    );
  const stats: FetchStats = {
    total: queue.length + (useAdzuna ? 1 : 0),
    done: 0,
    new: 0,
    updated: 0,
    closed: 0,
    newJobIds: [],
    rescoreJobIds: [],
    newBySource: {},
    discovered: [],
    fromCareerPages: 0,
    tooOld: 0,
    errors: 0,
    adzunaCalls: 0,
    warnings: [],
  };
  const runId = startRun(db, "fetch", stats);
  const saveRun = (values: Partial<typeof runs.$inferInsert>) =>
    db.update(runs).set(values).where(eq(runs.id, runId)).run();

  async function worker() {
    for (let company = queue.shift(); company; company = queue.shift()) {
      let lastError: string | null = null;
      let blockedAt: Date | null = null;
      try {
        const result = await fetchCompany(db, company, filters, http);
        stats.new += result.new;
        stats.updated += result.updated;
        stats.closed += result.closed;
        stats.newJobIds.push(...result.newIds);
        stats.rescoreJobIds.push(...result.rescoreIds);
      } catch (error) {
        lastError = describeError(error);
        if (error instanceof BotCheckError) {
          blockedAt = new Date();
          stats.warnings.push(`${company.name} is blocked: ${lastError}`);
        } else {
          stats.errors++;
        }
      }
      db.update(companies)
        .set({ lastError, blockedAt, ...(lastError ? {} : { lastFetchedAt: new Date() }) })
        .where(eq(companies.id, company.id))
        .run();
      stats.done++;
      saveRun({ stats });
    }
  }

  // Last, so its copies of jobs from a company board are recognized right away.
  async function adzuna(keys: NonNullable<typeof adzunaKeys>) {
    const result = await fetchAdzuna(
      keys,
      filters,
      {
        maxCalls: sources.adzunaMaxCallsPerRun,
        // Saved before each call, so it's counted even if the app stops halfway.
        onCall: () => {
          stats.adzunaCalls++;
          saveRun({ stats });
        },
      },
      http,
    );
    // A search isn't a full list, so a job missing from it isn't closed.
    const saved = db.transaction((tx) => saveJobs(tx, result.jobs, filters), { behavior: "immediate" });
    stats.new += saved.new;
    stats.updated += saved.updated;
    stats.newJobIds.push(...saved.newIds);
    stats.rescoreJobIds.push(...saved.rescoreIds);
    if (result.refused) stats.warnings.push(`Adzuna was stopped for this run: ${result.refused}.`);
    if (result.error) {
      stats.warnings.push(`Adzuna failed: ${describeError(result.error)}`);
      stats.errors++;
    }
    stats.done++;
  }

  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (useAdzuna) await adzuna(adzunaKeys);
    else if (sources.adzunaEnabled) {
      stats.warnings.push(
        "Adzuna was skipped. Add ADZUNA_APP_ID and ADZUNA_APP_KEY to .env.local to use it.",
      );
    }
    // After Adzuna, so this fetch's Adzuna jobs are searched too.
    const discovery = await discoverBoards(db, filters, http, new Date(), sources.maxBoardSearchesPerFetch);
    stats.discovered = discovery.discovered;
    stats.newJobIds.push(...discovery.newIds);
    stats.new += discovery.newIds.length;
    const pages = await readCareerPages(db, http);
    stats.fromCareerPages = pages.filled.length;
    stats.rescoreJobIds.push(...pages.filled);
    stats.warnings.push(...pages.warnings);
    stats.tooOld = skipOldJobs(db, "ui");
    stats.newBySource = countBySource(db, stats.newJobIds);
  } catch (error) {
    saveRun({ status: "failed", error: describeError(error), finishedAt: new Date(), stats });
    throw error;
  }
  const allFailed = stats.total > 0 && stats.errors === stats.total;
  saveRun({
    status: allFailed ? "failed" : "ok",
    error: allFailed ? "Every company failed. Is the internet connection working?" : null,
    finishedAt: new Date(),
    stats,
  });
  return stats;
}

/** Adzuna calls over all runs, finished or not. */
export function countAdzunaCalls(db: Db): number {
  const calls = sql<number | null>`sum(json_extract(${runs.stats}, '$.adzunaCalls'))`;
  return db.select({ calls }).from(runs).get()?.calls ?? 0;
}

/** The last finished fetch, for the summary on the Jobs page. */
export function getLastFetch(db: Db): Partial<FetchStats> | null {
  const run = db
    .select()
    .from(runs)
    .where(and(eq(runs.kind, "fetch"), eq(runs.status, "ok")))
    .orderBy(desc(runs.id))
    .limit(1)
    .get();
  return (run?.stats as Partial<FetchStats> | undefined) ?? null;
}

/** Warnings of the last finished fetch. */
export function getFetchWarnings(db: Db): string[] {
  const run = db
    .select()
    .from(runs)
    .where(and(eq(runs.kind, "fetch"), eq(runs.status, "ok")))
    .orderBy(desc(runs.id))
    .limit(1)
    .get();
  return (run?.stats as Partial<FetchStats> | undefined)?.warnings ?? [];
}
