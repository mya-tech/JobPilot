import { and, eq, inArray, isNull, notExists } from "drizzle-orm";
import type { Db } from "../db/client";
import { type ACTORS, applications, changeLog, jobs } from "../db/schema";
import type { Settings } from "../settings/schema";
import { getSettings } from "../settings/store";
import { matchesFilters } from "./filters";

type Filters = Settings["filters"];
type Reader = Pick<Db, "select">;

export interface FilterChanges {
  /** New jobs that fail the filters. */
  skip: { id: number; title: string; company: string }[];
  /** Jobs the filters skipped before, that pass now. */
  restore: { id: number; title: string; company: string }[];
}

const passes = (job: typeof jobs.$inferSelect, filters: Filters) =>
  matchesFilters(job, filters) &&
  !(filters.skipAboveYearsEnabled && (job.yearsRequired ?? 0) > filters.skipAboveYears);

/**
 * What "Re-apply filters" would do now. Only moves jobs between "new" and
 * "filtered", so jobs I shortlisted or skipped stay as they are. So do jobs with
 * any application, and jobs I added myself.
 */
export function previewFilters(db: Reader): FilterChanges {
  const { filters } = getSettings(db);
  const candidates = db
    .select()
    .from(jobs)
    .where(
      and(
        inArray(jobs.status, ["new", "filtered"]),
        isNull(jobs.closedAt),
        isNull(jobs.duplicateOfId),
        eq(jobs.addedByMe, false),
        notExists(db.select({ id: applications.id }).from(applications).where(eq(applications.jobId, jobs.id))),
      ),
    )
    .all()
    // Jobs added by link before addedByMe existed.
    .filter((job) => job.source !== "manual");

  const pick = (status: "new" | "filtered", passing: boolean) =>
    candidates
      .filter((job) => job.status === status && passes(job, filters) === passing)
      .map(({ id, title, company }) => ({ id, title, company }));
  return { skip: pick("new", false), restore: pick("filtered", true) };
}

/** Never deletes anything. Loosen the filters and run it again to get jobs back. */
export function reapplyFilters(
  db: Db,
  actor: (typeof ACTORS)[number],
): { skipped: number; restored: number } {
  return db.transaction(
    (tx) => {
      const changes = previewFilters(tx);
      const skipped = changes.skip.map(({ id }) => id);
      const restored = changes.restore.map(({ id }) => id);
      if (skipped.length + restored.length > 0) {
        tx.update(jobs).set({ status: "filtered" }).where(inArray(jobs.id, skipped)).run();
        tx.update(jobs).set({ status: "new" }).where(inArray(jobs.id, restored)).run();
        tx.insert(changeLog)
          .values({
            actor,
            action: "reapply_filters",
            after: { filters: getSettings(tx).filters, skipped, restored },
          })
          .run();
      }
      return { skipped: skipped.length, restored: restored.length };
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
