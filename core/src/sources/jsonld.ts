import { decodeHTML } from "entities";
import { z } from "zod";
import { sanitizeHtmlDescription } from "../tailoring/sanitize";
import { getText, type HttpOptions } from "./http";
import { joinLocations, webUrl } from "./normalize";
import { isAllowedByRobots } from "./robots";

/** A schema.org JobPosting found in a page. */
export interface PagePosting {
  title: string;
  descriptionHtml: string;
  descriptionText: string;
  hiddenText: string | null;
  postedAt: Date | null;
  location: string | null;
  remote: boolean;
  employmentType: string | null;
  url: string | null;
}

const text = z.string().trim();
const named = z.union([text, z.object({ name: text.nullish() }).transform((o) => o.name ?? "")]);
const addressSchema = z.union([
  text,
  z.object({
    addressLocality: named.nullish(),
    addressRegion: named.nullish(),
    addressCountry: named.nullish(),
  }),
]);
const placeSchema = z.object({ address: addressSchema.nullish() });
const oneOrMany = <T extends z.ZodType>(schema: T) =>
  z.union([schema, z.array(schema)]).transform((v) => (Array.isArray(v) ? v : [v]) as z.infer<T>[]);

const postingSchema = z.object({
  title: text.min(1),
  description: text.min(1),
  datePosted: z.string().nullish(),
  jobLocation: oneOrMany(placeSchema).nullish().catch(null),
  jobLocationType: z.string().nullish().catch(null),
  employmentType: oneOrMany(z.string()).nullish().catch(null),
  url: webUrl.nullish().catch(null),
});

const toPlace = (address: z.infer<typeof addressSchema> | null | undefined) =>
  typeof address === "string"
    ? address
    : [address?.addressLocality, address?.addressRegion, address?.addressCountry].filter(Boolean).join(", ");

const isJobPosting = (node: Record<string, unknown>) =>
  [node["@type"]].flat().some((type) => type === "JobPosting");

/** Every JobPosting in a JSON-LD tree: plain, in @graph, in an ItemList, or in an array. */
function collect(node: unknown, found: unknown[], depth = 0): void {
  if (depth > 6 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collect(item, found, depth + 1);
    return;
  }
  const record = node as Record<string, unknown>;
  if (isJobPosting(record)) {
    found.push(record);
    return;
  }
  for (const key of ["@graph", "itemListElement", "item", "mainEntity"]) collect(record[key], found, depth + 1);
}

/** Reads the JobPosting data of a page. Anything that isn't valid is skipped. */
export function extractJobPostings(html: string): PagePosting[] {
  const found: unknown[] = [];
  for (const [, json] of html.matchAll(
    /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      collect(JSON.parse(json!.trim()), found);
    } catch {
      // A broken block doesn't hide the others.
    }
  }
  return found.flatMap((item) => {
    const parsed = postingSchema.safeParse(item);
    if (!parsed.success) return [];
    const posting = parsed.data;
    // Some sites escape the HTML once more: "&lt;p&gt;".
    const descriptionHtml = /<\w/.test(posting.description) ? posting.description : decodeHTML(posting.description);
    const posted = posting.datePosted ? new Date(posting.datePosted) : null;
    return [
      {
        title: decodeHTML(posting.title),
        descriptionHtml,
        ...(({ text, hiddenText }) => ({ descriptionText: text, hiddenText }))(sanitizeHtmlDescription(descriptionHtml)),
        postedAt: posted && !Number.isNaN(posted.getTime()) ? posted : null,
        location: joinLocations((posting.jobLocation ?? []).map((place) => toPlace(place.address))),
        remote: posting.jobLocationType === "TELECOMMUTE",
        employmentType: posting.employmentType?.join(", ") || null,
        url: posting.url ?? null,
      },
    ];
  });
}

/** Job sites, not employers. Their pages are never opened (Adzuna links redirect through Adzuna). */
const NOT_EMPLOYER = /(^|\.)(adzuna|linkedin|indeed|glassdoor|ziprecruiter|monster)\.[a-z.]+$/i;

export class PageRefusedError extends Error {}

/**
 * Reads the JobPosting data of an employer's page: robots.txt first, then the page
 * itself, one request each.
 */
export async function readJobPage(url: string, http: HttpOptions = {}): Promise<PagePosting[]> {
  const { hostname } = new URL(webUrl.parse(url));
  if (NOT_EMPLOYER.test(hostname)) {
    throw new PageRefusedError("Use the employer's own page, not a job site's. Open Apply and copy that address.");
  }
  if (!(await isAllowedByRobots(url, http))) {
    throw new PageRefusedError(`${hostname} doesn't allow tools like JobPilot to read this page.`);
  }
  return extractJobPostings(await getText(url, { ...http, retry: false }));
}
