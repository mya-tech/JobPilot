import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { applications, companies, type JOB_STATUSES, jobs, SENT_STATUSES } from "../db/schema";
import { getPriority, getTier } from "../scoring/priority";
import { getSettings } from "../settings/store";
import { normalizeText } from "../text";
import { isInternshipTitle } from "./extract";

export interface JobFilters {
  search?: string;
  /** "applied" means any application that was sent. The others leave those jobs out. */
  status?: (typeof JOB_STATUSES)[number] | "applied";
  remote?: boolean;
  closed?: boolean;
  internship?: boolean;
  /** "priority" puts jobs without a score last. */
  sort?: "newest" | "priority";
}

const listColumns = {
  id: jobs.id,
  company: jobs.company,
  title: jobs.title,
  location: jobs.location,
  remote: jobs.remote,
  url: jobs.url,
  postedAt: jobs.postedAt,
  firstSeenAt: jobs.firstSeenAt,
  status: jobs.status,
  closedAt: jobs.closedAt,
  applicationStatus: applications.status,
  fitScore: jobs.fitScore,
  fitDetails: jobs.fitDetails,
  boost: companies.boost,
};

/** The title is all there is until the AI has read the posting. */
const isInternship = ({ title, fitDetails }: Pick<typeof jobs.$inferSelect, "title" | "fitDetails">) =>
  fitDetails?.method === "ai" ? fitDetails.roleLevel === "intern" : isInternshipTitle(title);

/**
 * Newest first by default, with each job's tier and priority right now. Left out:
 * duplicates, because their original is in the list, and jobs skipped by the
 * filters, unless I ask for them.
 */
export function listJobs(
  db: Db,
  { search = "", status, remote, closed = false, internship, sort = "newest" }: JobFilters = {},
  now = new Date(),
) {
  const rows = db
    .select(listColumns)
    .from(jobs)
    .leftJoin(
      applications,
      and(eq(applications.jobId, jobs.id), inArray(applications.status, [...SENT_STATUSES])),
    )
    .leftJoin(companies, eq(companies.companyKey, jobs.companyKey))
    .where(
      and(
        isNull(jobs.duplicateOfId),
        status ? undefined : or(ne(jobs.status, "filtered"), isNotNull(applications.id)),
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
  const { freshness } = getSettings(db);
  const found = rows
    .filter((job) => {
      const text = normalizeText(`${job.company} ${job.title} ${job.location ?? ""}`);
      return (
        words.every((word) => text.includes(word)) &&
        (internship === undefined || isInternship(job) === internship)
      );
    })
    .map(({ boost, ...job }) => {
      const tier = getTier(job, freshness, now);
      const priority = job.fitScore === null ? null : getPriority(job.fitScore, tier, boost ?? 1, freshness);
      return { ...job, tier, priority };
    });
  return sort === "priority" ? found.sort((a, b) => (b.priority ?? -1) - (a.priority ?? -1)) : found;
}

export type ListedJob = ReturnType<typeof listJobs>[number];

export const getJob = (db: Db, id: number) => db.select().from(jobs).where(eq(jobs.id, id)).get();

/** The same job found through other sources. */
export const getDuplicates = (db: Db, id: number) =>
  db
    .select({ id: jobs.id, source: jobs.source, url: jobs.url })
    .from(jobs)
    .where(eq(jobs.duplicateOfId, id))
    .all();
