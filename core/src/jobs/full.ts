import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { companies, jobs } from "../db/schema";
import { findCopy, findWatchlistCompany, getSlugCandidates, recordSearch } from "../fetch/discover";
import { BOARD_PAGES } from "../sources";
import type { HttpOptions } from "../sources/http";
import { type PagePosting, PageRefusedError, readJobPage } from "../sources/jsonld";
import type { NormalizedJob } from "../sources/normalize";
import { fetchWorkdayJob } from "../sources/workday";
import { detectLanguage, extractYearsRequired } from "./extract";
import { cleanUrl, fetchLinkedBoardJob, parseJobUrl } from "./manual";
import { isJobPartial, PARTIAL_UNDER } from "./partial";
import { linkPair, saveJobs } from "./save";

type Job = typeof jobs.$inferSelect;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Why a link gave no description, in words I can act on. */
export class FullDescriptionError extends Error {}

/** Shorter than this, what a page gives isn't the full description. */
const MIN_DESCRIPTION = 200;

/** Puts an employer page's description on a job. A fetch won't put the excerpt back. */
function saveFullDescription(db: Pick<Db, "update">, job: Job, posting: PagePosting, url: string) {
  db.update(jobs)
    .set({
      descriptionHtml: posting.descriptionHtml,
      descriptionText: posting.descriptionText,
      hiddenText: posting.hiddenText,
      language: detectLanguage(posting.descriptionText),
      yearsRequired: extractYearsRequired(posting.descriptionText),
      descriptionUrl: url,
      applyUrl: url,
      postedAt: job.postedAt ?? posting.postedAt,
      location: job.location ?? posting.location,
    })
    .where(eq(jobs.id, job.id))
    .run();
}

/** The posting on a page that is this job: the only one, or the one with its title. */
function pickPosting(job: Job, postings: PagePosting[]): PagePosting | null {
  if (postings.length === 1) return postings[0]!;
  return findCopy(job, postings) ?? postings.find((p) => p.title.toLowerCase() === job.title.toLowerCase()) ?? null;
}

export interface FullDescription {
  /** The job to show: the board's job when it became the main one. */
  jobId: number;
  /** "board": a known job board's own copy; "page": the page's JobPosting data. */
  via: "board" | "page";
}

/**
 * Gets the full description of a job from the employer's posting link, the page I
 * land on after Apply. A known job board is read through its API, and its job
 * becomes the main one; any other page through its schema.org JobPosting data.
 */
export async function getFullDescription(
  db: Db,
  id: number,
  input: unknown,
  http: HttpOptions = {},
): Promise<FullDescription> {
  const url = cleanUrl(z.string().trim().pipe(z.url({ protocol: /^https?$/ })).parse(input));
  const job = db.select().from(jobs).where(eq(jobs.id, id)).get();
  if (!job) throw new FullDescriptionError("This job doesn't exist");

  const link = parseJobUrl(url);
  if (link) {
    let posting: NormalizedJob;
    try {
      posting =
        link.ats === "workday"
          ? await fetchWorkdayJob({ ...link, company: job.company }, link.path, http)
          : await fetchLinkedBoardJob(link, job.company, http);
    } catch (error) {
      throw new FullDescriptionError(
        error instanceof z.ZodError ? "Unexpected data from the job site" : `Couldn't read this job: ${(error as Error).message}`,
      );
    }
    const mainId = db.transaction((tx) => makeBoardJobMain(tx, job, posting, link), { behavior: "immediate" });
    return { jobId: mainId, via: "board" };
  }

  const posting = pickPosting(job, await readJobPage(url, http).catch(rethrow));
  if (!posting || posting.descriptionText.length < MIN_DESCRIPTION) {
    throw new FullDescriptionError("This page has no job description JobPilot can read. Paste the description instead.");
  }
  saveFullDescription(db, job, posting, url);
  return { jobId: job.id, via: "page" };
}

const rethrow = (error: unknown): never => {
  if (error instanceof PageRefusedError) throw new FullDescriptionError(error.message);
  throw new FullDescriptionError(`Couldn't open this page: ${(error as Error).message}`);
};

/**
 * Saves the board's job, makes it the main one with this job as its copy (I said
 * they're the same), and adds the company to the watchlist as discovered.
 */
function makeBoardJobMain(tx: Tx, job: Job, posting: NormalizedJob, link: NonNullable<ReturnType<typeof parseJobUrl>>) {
  saveJobs(tx, [posting], null);
  const saved = tx
    .select()
    .from(jobs)
    .where(and(eq(jobs.source, posting.source), eq(jobs.externalId, posting.externalId)))
    .get();
  if (!saved) throw new Error("The job was not saved");
  if (saved.id !== job.id && saved.duplicateOfId !== job.id && job.duplicateOfId !== saved.id) {
    linkPair(tx, tx.select().from(jobs).where(eq(jobs.id, job.id)).get()!, saved);
  }
  if (link.ats !== "workday" && !tx.select().from(companies).where(eq(companies.companyKey, saved.companyKey)).get()) {
    const now = new Date();
    tx.insert(companies)
      .values({
        name: saved.company,
        companyKey: saved.companyKey,
        ats: link.ats,
        slug: link.slug,
        careersUrl: BOARD_PAGES[link.ats](link.slug),
        discoveredAt: now,
      })
      .run();
    recordSearch(tx, job.companyKey, "found", saved.companyKey, now);
  }
  return saved.id;
}

/** At most this many careers pages are read per fetch, each at most weekly. */
const MAX_PAGES_PER_FETCH = 5;
const REREAD_AFTER_MS = 7 * 24 * 3_600_000;

export interface CareerPagesResult {
  /** Companies whose careers page was read. */
  read: number;
  /** Jobs that got their full description. */
  filled: number[];
  /** Pages that couldn't be read. */
  warnings: string[];
}

/**
 * For Adzuna excerpts of watchlist companies JobPilot can't fetch (no known job
 * board): reads the company's careers page for schema.org JobPosting data, and the
 * job's own page when the careers page links to it. Only employer pages.
 */
export async function readCareerPages(db: Db, http: HttpOptions = {}, now = new Date()): Promise<CareerPagesResult> {
  const result: CareerPagesResult = { read: 0, filled: [], warnings: [] };
  const partial = db
    .select()
    .from(jobs)
    .where(and(eq(jobs.source, "adzuna"), isNull(jobs.closedAt), isNull(jobs.duplicateOfId)))
    .all()
    .filter((job) => isJobPartial(job));
  const groups = new Map<number, { company: typeof companies.$inferSelect; jobs: Job[] }>();
  for (const job of partial) {
    const company = findWatchlistCompany(db, [...getSlugCandidates(job.company), job.companyKey]);
    if (!company?.careersUrl || company.ats !== "other") continue;
    const recent = company.lastFetchedAt && now.getTime() - company.lastFetchedAt.getTime() < REREAD_AFTER_MS;
    // A job seen since the last read is worth another look.
    if (recent && job.firstSeenAt <= company.lastFetchedAt!) continue;
    const group = groups.get(company.id) ?? { company, jobs: [] };
    group.jobs.push(job);
    groups.set(company.id, group);
  }

  for (const { company, jobs: waiting } of [...groups.values()].slice(0, MAX_PAGES_PER_FETCH)) {
    result.read++;
    try {
      const listed = await readJobPage(company.careersUrl!, http);
      const pages = new Map<string, PagePosting[]>();
      for (const job of waiting) {
        let posting = findCopy(job, listed);
        let url = posting?.url ?? company.careersUrl!;
        // The careers page only lists it: its own page, on the same site, has the rest.
        if (
          posting?.url &&
          posting.descriptionText.length < PARTIAL_UNDER &&
          new URL(posting.url).hostname === new URL(company.careersUrl!).hostname
        ) {
          if (!pages.has(posting.url)) pages.set(posting.url, await readJobPage(posting.url, http).catch(() => []));
          const own = pickPosting(job, pages.get(posting.url)!);
          // Or the careers page's text, if its own page can't be read.
          if (own) [posting, url] = [own, posting.url];
          else url = company.careersUrl!;
        }
        if (!posting || posting.descriptionText.length < MIN_DESCRIPTION) continue;
        saveFullDescription(db, job, posting, url);
        result.filled.push(job.id);
      }
    } catch (error) {
      result.warnings.push(`${company.name}'s careers page couldn't be read: ${(error as Error).message}`);
    }
    db.update(companies).set({ lastFetchedAt: now }).where(inArray(companies.id, [company.id])).run();
  }
  return result;
}
