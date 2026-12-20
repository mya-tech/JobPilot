import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { companies, runs } from "../db/schema";
import { getCompanyJobs, type SaveResult, saveBoard, saveJobs } from "../jobs/save";
import type { Settings } from "../settings/schema";
import { getSettings } from "../settings/store";
import { ADAPTERS, canFetch } from "../sources";
import { fetchAdzuna, getAdzunaKeys } from "../sources/adzuna";
import { detectAts } from "../sources/detect";
import { BotCheckError, getJson, getText, type HttpOptions } from "../sources/http";
import { fetchWorkday } from "../sources/workday";

const CONCURRENCY = 3;
/** A run older than this was interrupted, e.g. the laptop went to sleep. */
const STALE_AFTER_MS = 15 * 60_000;
/** A site that showed a CAPTCHA is left alone for a day. */
const BLOCKED_FOR_MS = 24 * 60 * 60_000;

export interface FetchStats extends SaveResult {
  /** Companies to check, and how many are done. */
  total: number;
  done: number;
  errors: number;
  /** Every request to Adzuna, including failed ones. */
  adzunaCalls: number;
  /** Things I should know that aren't tied to one company. */
  warnings: string[];
}

export class FetchAlreadyRunningError extends Error {}

type Company = typeof companies.$inferSelect;

const describeError = (error: unknown) => {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return `Unexpected data from the board: ${z.core.toDotPath(issue?.path ?? [])}: ${issue?.message}`;
  }
  return error instanceof Error ? error.message : String(error);
};

/** Takes the write lock, so two processes can't both start a fetch. */
function startRun(db: Db, stats: FetchStats): number {
  return db.transaction(
    (tx) => {
      const running = tx
        .select()
        .from(runs)
        .where(and(eq(runs.kind, "fetch"), eq(runs.status, "running")))
        .all();
      for (const run of running) {
        if (Date.now() - run.startedAt.getTime() < STALE_AFTER_MS) {
          throw new FetchAlreadyRunningError("A fetch is already running");
        }
        tx.update(runs)
          .set({ status: "failed", error: "Interrupted", finishedAt: new Date() })
          .where(eq(runs.id, run.id))
          .run();
      }
      return tx
        .insert(runs)
        .values({ kind: "fetch", startedAt: new Date(), status: "running", stats })
        .returning({ id: runs.id })
        .get().id;
    },
    { behavior: "immediate" },
  );
}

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

  const adapter = source && ADAPTERS[source];
  if (!adapter || source === "other") return { new: 0, updated: 0, closed: 0 };
  if (!company.slug) throw new Error("The board name (slug) is missing");
  const board = { company: company.name, slug: company.slug };
  const json = await getJson(adapter.boardUrl(board.slug), http);
  return saveBoard(db, { company: company.name, source }, adapter.parse(json, board), filters);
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
    errors: 0,
    adzunaCalls: 0,
    warnings: [],
  };
  const runId = startRun(db, stats);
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

/** Progress of the fetch that is running now, whoever started it. */
export function getFetchProgress(db: Db): { done: number; total: number } | null {
  const run = db.select().from(runs).where(eq(runs.kind, "fetch")).orderBy(desc(runs.id)).limit(1).get();
  if (run?.status !== "running" || Date.now() - run.startedAt.getTime() > STALE_AFTER_MS) return null;
  const { done, total } = run.stats as FetchStats;
  return { done, total };
}
