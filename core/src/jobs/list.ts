import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { applications, type JOB_STATUSES, jobs, SENT_STATUSES } from "../db/schema";
import { normalizeText } from "../text";

export interface JobFilters {
  search?: string;
  /** "applied" means any application that was sent. The others leave those jobs out. */
  status?: (typeof JOB_STATUSES)[number] | "applied";
  remote?: boolean;
  closed?: boolean;
}

const listColumns = {
  id: jobs.id,
  company: jobs.company,
  title: jobs.title,
  location: jobs.location,
  remote: jobs.remote,
  postedAt: jobs.postedAt,
  firstSeenAt: jobs.firstSeenAt,
  status: jobs.status,
  closedAt: jobs.closedAt,
  applicationStatus: applications.status,
};

/** Newest first. Duplicates are left out, because their original is in the list. */
export function listJobs(db: Db, { search = "", status, remote, closed = false }: JobFilters = {}) {
  const rows = db
    .select(listColumns)
    .from(jobs)
    .leftJoin(
      applications,
      and(eq(applications.jobId, jobs.id), inArray(applications.status, [...SENT_STATUSES])),
    )
    .where(
      and(
        isNull(jobs.duplicateOfId),
        closed ? isNotNull(jobs.closedAt) : isNull(jobs.closedAt),
        status === "applied" ? isNotNull(applications.id) : undefined,
        status && status !== "applied" ? and(eq(jobs.status, status), isNull(applications.id)) : undefined,
        remote === undefined ? undefined : eq(jobs.remote, remote),
      ),
    )
    .orderBy(desc(sql`coalesce(${jobs.postedAt}, ${jobs.firstSeenAt})`), desc(jobs.id))
    .all();

  // Not done in SQL, because SQLite doesn't see "montreal" and "Montréal" as equal.
  const words = normalizeText(search).split(" ").filter(Boolean);
  return rows.filter((job) => {
    const text = normalizeText(`${job.company} ${job.title} ${job.location ?? ""}`);
    return words.every((word) => text.includes(word));
  });
}

export const getJob = (db: Db, id: number) => db.select().from(jobs).where(eq(jobs.id, id)).get();

/** The same job found through other sources. */
export const getDuplicates = (db: Db, id: number) =>
  db
    .select({ id: jobs.id, source: jobs.source, url: jobs.url })
    .from(jobs)
    .where(eq(jobs.duplicateOfId, id))
    .all();
