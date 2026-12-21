import { and, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { AUTO_SKIPPED, companies, jobs } from "../db/schema";
import type { BoardAts } from "../sources";
import { fetchBoardJob, openBoard } from "../sources/board";
import type { HttpOptions } from "../sources/http";
import { type NormalizedJob, normalizeJob, webUrl } from "../sources/normalize";
import { fetchWorkdayJob, parseWorkdayUrl } from "../sources/workday";
import { toCompanyKey } from "../text";
import { detectLanguage, extractYearsRequired } from "./extract";
import { linkDuplicate, saveJobs } from "./save";

export type JobLink =
  /** Recruitee links name the job, not its number: `path` is found on the board instead. */
  | { ats: BoardAts; slug: string; externalId: string; path?: undefined }
  | { ats: "recruitee"; slug: string; externalId?: undefined; path: string }
  | { ats: "workday"; tenant: string; site: string; path: string; externalId: string };

/** "acme" in acme.bamboohr.com, but not www.bamboohr.com. */
const subdomain = (hostname: string, domain: string) => {
  const match = new RegExp(`^([\\w-]+)\\.${domain.replaceAll(".", "\\.")}$`).exec(hostname);
  return match && !/^(www|app|api|cdn|help|support|status|docs|blog)$/.test(match[1]!) ? match[1]! : null;
};
/** The number at the start of "744000168247530-development-tester". */
const leadingNumber = (text: string | undefined) => /^(\d+)(?:-|$)/.exec(text ?? "")?.[1];

/**
 * Recognizes a link to one job on a known ATS. Checks the exact host name, so a
 * lookalike address or a link hidden in the query can't pass for one.
 */
export function parseJobUrl(url: string): JobLink | null {
  const { hostname, pathname, searchParams } = new URL(url);
  const [slug, second, third] = pathname.split("/").filter(Boolean).map(decodeURIComponent);

  if (/^(job-)?boards\.greenhouse\.io$/.test(hostname)) {
    if (slug === "embed") {
      const [board, token] = [searchParams.get("for"), searchParams.get("token")];
      return board && token ? { ats: "greenhouse", slug: board, externalId: token } : null;
    }
    return slug && second === "jobs" && third ? { ats: "greenhouse", slug, externalId: third } : null;
  }
  if (hostname === "jobs.lever.co" || hostname === "jobs.ashbyhq.com") {
    const ats = hostname === "jobs.lever.co" ? "lever" : "ashby";
    return slug && second ? { ats, slug, externalId: second } : null;
  }
  if (hostname === "jobs.smartrecruiters.com") {
    const id = leadingNumber(second);
    return slug && id ? { ats: "smartrecruiters", slug, externalId: id } : null;
  }
  if (hostname === "apply.workable.com") {
    return slug && second === "j" && third ? { ats: "workable", slug, externalId: third } : null;
  }
  const recruitee = subdomain(hostname, "recruitee.com");
  if (recruitee) return slug === "o" && second ? { ats: "recruitee", slug: recruitee, path: `/o/${second}` } : null;
  const bamboo = subdomain(hostname, "bamboohr.com");
  if (bamboo) {
    const id = slug === "careers" ? leadingNumber(second) : searchParams.get("id");
    return id && /^\d+$/.test(id) ? { ats: "bamboohr", slug: bamboo, externalId: id } : null;
  }
  const teamtailor = subdomain(hostname, "teamtailor.com");
  if (teamtailor) {
    const id = slug === "jobs" ? leadingNumber(second) : undefined;
    return id ? { ats: "teamtailor", slug: teamtailor, externalId: id } : null;
  }
  const workday = parseWorkdayUrl(url);
  return workday && { ats: "workday", ...workday };
}

/** The same link without tracking, so pasting it twice finds the same job. */
export function cleanUrl(url: string): string {
  const clean = new URL(url);
  clean.hash = "";
  for (const key of [...clean.searchParams.keys()]) {
    if (/^(utm_.*|gh_src|source|src|ref|refid|trk|trackingid|lever-.*)$/i.test(key)) clean.searchParams.delete(key);
  }
  return clean.toString();
}

async function fetchLinkedJob(db: Db, link: JobLink, http?: HttpOptions): Promise<NormalizedJob> {
  const onWatchlist = db
    .select({ name: companies.name })
    .from(companies)
    .where(
      and(
        eq(companies.ats, link.ats),
        link.ats === "workday"
          ? and(eq(companies.tenant, link.tenant), eq(companies.site, link.site))
          : eq(companies.slug, link.slug),
      ),
    )
    .get();

  if (link.ats === "workday") {
    const company = onWatchlist?.name ?? capitalize(link.tenant.split(".")[0] ?? link.tenant);
    return fetchWorkdayJob({ ...link, company }, link.path, http);
  }
  return fetchLinkedBoardJob(link, onWatchlist?.name ?? capitalize(link.slug), http);
}

/** The job behind a link to a known board, saved under `company`. */
export async function fetchLinkedBoardJob(
  link: Exclude<JobLink, { ats: "workday" }>,
  company: string,
  http?: HttpOptions,
): Promise<NormalizedJob> {
  const board = { company, slug: link.slug };
  if (link.externalId !== undefined) return fetchBoardJob(link.ats, board, link.externalId, http);
  const { postings, load } = await openBoard(link.ats, board, http);
  const posting = postings.find((p) => new URL(p.url).pathname.replace(/\/$/, "") === link.path);
  if (!posting) throw new Error("This job is no longer on the company's board");
  return load(posting);
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface AddedJob {
  id: number;
  /** "basic" means only the link is known, and I have to fill in the rest. */
  result: "added" | "already saved" | "basic";
  /** Why a known job site couldn't be read. */
  problem?: string;
}

/**
 * Adds a job from its link. Only known job sites are contacted. Any other page,
 * like LinkedIn or Indeed, is saved as a link without opening it.
 */
export async function addJobByUrl(db: Db, input: string, http?: HttpOptions): Promise<AddedJob> {
  const url = cleanUrl(webUrl.parse(input.trim()));
  const link = parseJobUrl(url);
  const greenhouseId = new URL(url).searchParams.get("gh_jid");
  const saved = db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      or(
        eq(jobs.url, url),
        eq(jobs.applyUrl, url),
        and(eq(jobs.source, "manual"), eq(jobs.externalId, url)),
        link?.externalId ? and(eq(jobs.source, link.ats), eq(jobs.externalId, link.externalId)) : undefined,
        // Companies also show Greenhouse jobs on their own site, with this number.
        greenhouseId ? and(eq(jobs.source, "greenhouse"), eq(jobs.externalId, greenhouseId)) : undefined,
      ),
    )
    .get();
  if (saved) {
    // I want this one, so the filters no longer apply to it.
    db.update(jobs).set({ addedByMe: true }).where(eq(jobs.id, saved.id)).run();
    db.update(jobs)
      .set({ status: "new" })
      .where(and(eq(jobs.id, saved.id), inArray(jobs.status, [...AUTO_SKIPPED])))
      .run();
    return { id: saved.id, result: "already saved" };
  }

  let job: NormalizedJob | undefined;
  let problem: string | undefined;
  if (link) {
    try {
      job = await fetchLinkedJob(db, link, http);
    } catch (error) {
      problem = error instanceof z.ZodError ? "Unexpected data from the job site" : (error as Error).message;
    }
  }
  const basic = !job;
  job ??= normalizeJob({
    source: "manual",
    externalId: url,
    company: new URL(url).hostname.replace(/^www\./, ""),
    title: "Untitled job",
    location: null,
    remote: false,
    url,
    applyUrl: url,
    descriptionHtml: "",
    postedAt: null,
  });

  const { source, externalId } = job;
  const row = db.transaction(
    (tx) => {
      saveJobs(tx, [job], null);
      return tx
        .update(jobs)
        .set({ addedByMe: true })
        .where(and(eq(jobs.source, source), eq(jobs.externalId, externalId)))
        .returning({ id: jobs.id })
        .get();
    },
    { behavior: "immediate" },
  );
  if (!row) throw new Error("The job was not saved");
  return { id: row.id, result: basic ? "basic" : "added", problem };
}

export const jobDetailsSchema = z.strictObject({
  title: z.string().trim().min(1, "Add a title").max(300),
  company: z.string().trim().min(1, "Add a company").max(200),
  location: z.string().trim().max(300),
  remote: z.boolean(),
  description: z.string().trim().max(100_000),
});
export type JobDetails = z.infer<typeof jobDetailsSchema>;

/** Fills in a job that was saved from a link only. Fetched jobs would be overwritten, so they can't be edited. */
export function updateManualJob(db: Db, id: number, input: unknown) {
  const { description, location, company, ...details } = jobDetailsSchema.parse(input);
  db.transaction(
    (tx) => {
      const { changes } = tx
        .update(jobs)
        .set({
          ...details,
          company,
          companyKey: toCompanyKey(company),
          location: location || null,
          descriptionText: description,
          language: detectLanguage(description),
          yearsRequired: extractYearsRequired(description),
        })
        .where(and(eq(jobs.id, id), eq(jobs.source, "manual")))
        .run();
      if (changes === 0) throw new Error("Only jobs added by hand can be edited");
      linkDuplicate(tx, id);
    },
    { behavior: "immediate" },
  );
}

export const pastedDescriptionSchema = z
  .string()
  .trim()
  .min(200, "Paste the whole description, at least 200 characters")
  .max(100_000, "That's too long for one description");

/**
 * Replaces an excerpt with the full description I copied from the posting. Works
 * on any job, and a fetch won't put the excerpt back. The next score uses it.
 */
export function pasteDescription(db: Db, id: number, input: unknown): void {
  const description = pastedDescriptionSchema.parse(input);
  const { changes } = db
    .update(jobs)
    .set({
      descriptionText: description,
      // Only the text is shown, and HTML from a paste can't be trusted.
      descriptionHtml: "",
      language: detectLanguage(description),
      yearsRequired: extractYearsRequired(description),
      descriptionByMe: true,
    })
    .where(eq(jobs.id, id))
    .run();
  if (changes === 0) throw new Error("This job doesn't exist");
}
