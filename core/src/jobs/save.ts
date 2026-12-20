import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Db } from "../db/client";
import { applications, jobs } from "../db/schema";
import type { Settings } from "../settings/schema";
import type { NormalizedJob } from "../sources/normalize";
import { toCompanyKey } from "../text";
import { isSameJob } from "./dedupe";
import { matchesFilters } from "./filters";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Source = NormalizedJob["source"];

/** A company's own board has the real apply link, so it wins over the other sources. */
const rank = (source: Source) => (source === "adzuna" ? 0 : source === "manual" ? 1 : 2);

/**
 * Links a job to the same job from another source. The better source becomes the
 * main job and takes over the application, so a job can't be applied to twice
 * through its copy.
 */
export function linkDuplicate(tx: Tx, id: number) {
  const job = tx.select().from(jobs).where(eq(jobs.id, id)).get();
  if (!job || job.duplicateOfId) return;
  const other = tx
    .select()
    .from(jobs)
    .where(
      and(
        eq(jobs.companyKey, job.companyKey),
        ne(jobs.source, job.source),
        isNull(jobs.duplicateOfId),
        isNull(jobs.closedAt),
      ),
    )
    .all()
    .find((candidate) => isSameJob(job, candidate));
  if (!other) return;

  const [main, copy] = rank(job.source) > rank(other.source) ? [job, other] : [other, job];
  tx.update(jobs).set({ duplicateOfId: main.id }).where(eq(jobs.duplicateOfId, copy.id)).run();
  tx.update(jobs).set({ duplicateOfId: main.id }).where(eq(jobs.id, copy.id)).run();
  // Only my own choices move. The filters decide about the main job separately.
  const isMine = (status: string) => status === "shortlisted" || status === "skipped";
  if (!isMine(main.status) && isMine(copy.status)) {
    tx.update(jobs).set({ status: copy.status }).where(eq(jobs.id, main.id)).run();
  }
  if (!tx.select().from(applications).where(eq(applications.jobId, main.id)).get()) {
    tx.update(applications).set({ jobId: main.id }).where(eq(applications.jobId, copy.id)).run();
  }
}

/**
 * Adds new jobs and updates known ones. Filters only decide about new jobs, and
 * null means keep everything, for jobs I add myself.
 */
export function saveJobs(
  tx: Tx,
  found: NormalizedJob[],
  filters: Settings["filters"] | null,
  now = new Date(),
): { new: number; updated: number } {
  const result = { new: 0, updated: 0 };
  for (const job of found) {
    const row = tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.source, job.source), eq(jobs.externalId, job.externalId)))
      .get();
    if (row) {
      const changed =
        row.closedAt !== null ||
        (Object.keys(job) as (keyof NormalizedJob)[]).some(
          (key) => JSON.stringify(row[key]) !== JSON.stringify(job[key]),
        );
      if (!changed) continue;
      // firstSeenAt and my own status are left alone.
      tx.update(jobs)
        .set({ ...job, companyKey: toCompanyKey(job.company), closedAt: null })
        .where(eq(jobs.id, row.id))
        .run();
      result.updated++;
    } else if (!filters || matchesFilters(job, filters)) {
      const ats = job.source === "adzuna" || job.source === "manual" ? null : job.source;
      const { id } = tx
        .insert(jobs)
        .values({ ...job, companyKey: toCompanyKey(job.company), ats, firstSeenAt: now })
        .returning({ id: jobs.id })
        .get();
      linkDuplicate(tx, id);
      result.new++;
    }
  }
  return result;
}

export interface SaveResult {
  new: number;
  updated: number;
  closed: number;
}

export const getCompanyJobs = (db: Pick<Db, "select">, company: string, source: Source) =>
  db
    .select({
      id: jobs.id,
      externalId: jobs.externalId,
      title: jobs.title,
      url: jobs.url,
      closedAt: jobs.closedAt,
    })
    .from(jobs)
    .where(and(eq(jobs.companyKey, toCompanyKey(company)), eq(jobs.source, source)))
    .all();

/**
 * Saves one company's board and closes the jobs that are gone from it. `openIds` is
 * everything still on the board, before any filter, or jobs would be closed only
 * because a filter changed.
 */
export function saveBoard(
  db: Db,
  { company, source }: Pick<NormalizedJob, "company" | "source">,
  board: NormalizedJob[],
  filters: Settings["filters"],
  openIds: ReadonlySet<string> = new Set(board.map((job) => job.externalId)),
  now = new Date(),
): SaveResult {
  return db.transaction(
    (tx) => {
      const saved = saveJobs(tx, board, filters, now);
      const gone = getCompanyJobs(tx, company, source)
        .filter((job) => job.closedAt === null && !openIds.has(job.externalId))
        .map((job) => job.id);
      tx.update(jobs).set({ closedAt: now }).where(inArray(jobs.id, gone)).run();
      return { ...saved, closed: gone.length };
    },
    { behavior: "immediate" },
  );
}
