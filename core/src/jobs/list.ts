import { and, desc, eq, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { AUTO_SKIPPED, applications, companies, type JOB_STATUSES, jobs, SENT_STATUSES } from "../db/schema";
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
  /**
   * "priority" (the default) and "match" put jobs without a score last, newest
   * first. "match" is the score alone, without freshness or boosts.
   */
  sort?: "newest" | "priority" | "match";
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
  source: jobs.source,
  descriptionLength: sql<number>`length(${jobs.descriptionText})`,
  descriptionByMe: jobs.descriptionByMe,
  boost: companies.boost,
};

/** Shorter than this, a description is probably an excerpt. */
export const PARTIAL_UNDER = 800;

/** Adzuna only gives an excerpt, and some boards give very little. Unless I pasted the full text. */
export const isPartial = (job: { source: string; descriptionLength: number; descriptionByMe: boolean }) =>
  !job.descriptionByMe && (job.source === "adzuna" || job.descriptionLength < PARTIAL_UNDER);

/** The title is all there is until the AI has read the posting. */
const isInternship = ({ title, fitDetails }: Pick<typeof jobs.$inferSelect, "title" | "fitDetails">) =>
  fitDetails?.method === "ai" ? fitDetails.roleLevel === "intern" : isInternshipTitle(title);

/**
 * Highest priority first by default, with each job's tier and priority right now.
 * Left out: duplicates, because their original is in the list, and jobs skipped
 * automatically (by the filters or for age), unless I ask for them.
 */
export function listJobs(
  db: Db,
  { search = "", status, remote, closed = false, internship, sort = "priority" }: JobFilters = {},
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
        status ? undefined : or(notInArray(jobs.status, [...AUTO_SKIPPED]), isNotNull(applications.id)),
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
      const shortlisted = job.status === "shortlisted";
      const priority =
        job.fitScore === null ? null : getPriority(job.fitScore, tier, boost ?? 1, freshness, shortlisted);
      return { ...job, tier, priority, partial: isPartial(job) };
    });
  // Sorting is stable, so jobs without a score keep the newest-first order.
  if (sort === "priority") return found.sort((a, b) => (b.priority ?? -1) - (a.priority ?? -1));
  if (sort === "match") return found.sort((a, b) => (b.fitScore ?? -1) - (a.fitScore ?? -1));
  return found;
}

export type ListedJob = ReturnType<typeof listJobs>[number];

export const getJob = (db: Db, id: number) => db.select().from(jobs).where(eq(jobs.id, id)).get();

/** One job's priority right now, as the list works it out. Null when it has no score. */
export function getJobPriority(db: Db, job: typeof jobs.$inferSelect, now = new Date()): number | null {
  if (job.fitScore === null) return null;
  const { freshness } = getSettings(db);
  const boost = db.select({ boost: companies.boost }).from(companies).where(eq(companies.companyKey, job.companyKey)).get();
  return getPriority(job.fitScore, getTier(job, freshness, now), boost?.boost ?? 1, freshness, job.status === "shortlisted");
}

/** The same job found through other sources. */
export const getDuplicates = (db: Db, id: number) =>
  db
    .select({ id: jobs.id, source: jobs.source, url: jobs.url })
    .from(jobs)
    .where(eq(jobs.duplicateOfId, id))
    .all();
