import { and, eq, inArray, isNull, notExists } from "drizzle-orm";
import type { Db } from "../db/client";
import { type ACTORS, AUTO_SKIPPED, applications, changeLog, jobs } from "../db/schema";
import { isTooOld } from "../scoring/priority";
import type { Settings } from "../settings/schema";
import { getSettings } from "../settings/store";
import { matchesFilters } from "./filters";

type Filters = Settings["filters"];
type Reader = Pick<Db, "select">;
type Writer = Pick<Db, "select" | "update" | "insert">;
type Actor = (typeof ACTORS)[number];
type Job = typeof jobs.$inferSelect;
type Listed = { id: number; title: string; company: string };

export interface FilterChanges {
  /** Jobs that fail the filters. */
  skip: Listed[];
  /** Jobs older than the maximum age. */
  tooOld: Listed[];
  /** Jobs skipped automatically before, that pass now. */
  restore: Listed[];
}

const passes = (job: Job, filters: Filters) =>
  matchesFilters(job, filters) &&
  !(filters.skipAboveYearsEnabled && (job.yearsRequired ?? 0) > filters.skipAboveYears);

/** What the filters and the maximum age say a job should be. */
const getTarget = (job: Job, filters: Filters, now: Date) =>
  !passes(job, filters) ? "filtered" : isTooOld(job, filters.maxJobAgeDays, now) ? "too_old" : "new";

/**
 * Jobs the filters may move. Never jobs I shortlisted or skipped, jobs with any
 * application, or jobs I added myself.
 */
const getCandidates = (db: Reader, statuses: Job["status"][]) =>
  db
    .select()
    .from(jobs)
    .where(
      and(
        inArray(jobs.status, statuses),
        isNull(jobs.closedAt),
        isNull(jobs.duplicateOfId),
        eq(jobs.addedByMe, false),
        notExists(db.select({ id: applications.id }).from(applications).where(eq(applications.jobId, jobs.id))),
      ),
    )
    .all()
    // Jobs added by link before addedByMe existed.
    .filter((job) => job.source !== "manual");

const toListed = ({ id, title, company }: Job): Listed => ({ id, title, company });

/** What "Re-apply filters" would do now. Only moves jobs between "new", "filtered" and "too_old". */
export function previewFilters(db: Reader, now = new Date()): FilterChanges {
  const { filters } = getSettings(db);
  const changes: FilterChanges = { skip: [], tooOld: [], restore: [] };
  for (const job of getCandidates(db, ["new", ...AUTO_SKIPPED])) {
    const target = getTarget(job, filters, now);
    if (target === job.status) continue;
    const list = target === "filtered" ? changes.skip : target === "too_old" ? changes.tooOld : changes.restore;
    list.push(toListed(job));
  }
  return changes;
}

/** Sets the statuses and logs them, if anything changes. `moves` maps a log key to a status and ids. */
function moveJobs(
  tx: Writer,
  actor: Actor,
  action: string,
  moves: Record<string, { status: Job["status"]; ids: number[] }>,
) {
  const all = Object.values(moves);
  if (all.every(({ ids }) => ids.length === 0)) return;
  for (const { status, ids } of all) tx.update(jobs).set({ status }).where(inArray(jobs.id, ids)).run();
  const logged = Object.fromEntries(Object.entries(moves).map(([key, { ids }]) => [key, ids]));
  tx.insert(changeLog)
    .values({ actor, action, after: { filters: getSettings(tx).filters, ...logged } })
    .run();
}

/** Never deletes anything. Loosen the filters and run it again to get jobs back. */
export function reapplyFilters(
  db: Db,
  actor: Actor,
  now = new Date(),
): { skipped: number; tooOld: number; restored: number } {
  return db.transaction(
    (tx) => {
      const changes = previewFilters(tx, now);
      const ids = (list: Listed[]) => list.map(({ id }) => id);
      moveJobs(tx, actor, "reapply_filters", {
        skipped: { status: "filtered", ids: ids(changes.skip) },
        tooOld: { status: "too_old", ids: ids(changes.tooOld) },
        restored: { status: "new", ids: ids(changes.restore) },
      });
      return { skipped: changes.skip.length, tooOld: changes.tooOld.length, restored: changes.restore.length };
    },
    { behavior: "immediate" },
  );
}

/** Run after each fetch: new jobs that got older than the maximum age. Returns how many. */
export function skipOldJobs(db: Db, actor: Actor, now = new Date()): number {
  return db.transaction(
    (tx) => {
      const { maxJobAgeDays } = getSettings(tx).filters;
      const ids = getCandidates(tx, ["new"])
        .filter((job) => isTooOld(job, maxJobAgeDays, now))
        .map(({ id }) => id);
      moveJobs(tx, actor, "skip_old_jobs", { tooOld: { status: "too_old", ids } });
      return ids.length;
    },
    { behavior: "immediate" },
  );
}

/** Lets the next scoring run try a job whose score failed. */
export function retryScore(db: Db, id: number): void {
  const job = db.select({ fitDetails: jobs.fitDetails }).from(jobs).where(eq(jobs.id, id)).get();
  if (job?.fitDetails?.method !== "failed") return;
  db.update(jobs).set({ fitDetails: null, scoredHash: null }).where(eq(jobs.id, id)).run();
}

/** My own decision about a job. "new" takes it back. */
export function reviewJob(db: Db, id: number, status: "new" | "shortlisted" | "skipped"): void {
  const { changes } = db.update(jobs).set({ status }).where(eq(jobs.id, id)).run();
  if (changes === 0) throw new Error("This job doesn't exist");
}
