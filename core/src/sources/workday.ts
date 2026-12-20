import { z } from "zod";
import { matchesFilters, matchesLocation, matchesTitle } from "../jobs/filters";
import type { Settings } from "../settings/schema";
import { getJson, HttpError, type HttpOptions } from "./http";
import { joinLocations, normalizeJob, type NormalizedJob, webUrl } from "./normalize";

/** Workday refuses more than 20 per page. */
const PAGE_SIZE = 20;
const MAX_PAGES = 50;

interface Facet {
  facetParameter?: string | null;
  descriptor?: string | null;
  id?: string | null;
  values?: Facet[] | null;
}
const facetSchema: z.ZodType<Facet> = z.lazy(() =>
  z.object({
    facetParameter: z.string().nullish(),
    descriptor: z.string().nullish(),
    id: z.string().nullish(),
    values: z.array(facetSchema).nullish(),
  }),
);

const listSchema = z.object({
  /** Only correct on the first page. */
  total: z.number(),
  jobPostings: z.array(
    // Workday sometimes lists an empty placeholder.
    z.object({
      title: z.string().optional(),
      externalPath: z.string().optional(),
      locationsText: z.string().nullish(),
    }),
  ),
  facets: z.array(facetSchema).nullish(),
});

const detailSchema = z.object({
  jobPostingInfo: z.object({
    title: z.string(),
    jobDescription: z.string().nullish(),
    location: z.string().nullish(),
    additionalLocations: z.array(z.string()).nullish(),
    /** The day it was posted. */
    startDate: z.iso.date().nullish(),
    remoteType: z.string().nullish(),
    externalUrl: webUrl,
  }),
});

export interface WorkdaySite {
  company: string;
  /** With the server number: "cibc.wd3". */
  tenant: string;
  site: string;
}

const apiUrl = ({ tenant, site }: WorkdaySite) =>
  `https://${tenant}.myworkdayjobs.com/wday/cxs/${tenant.split(".")[0]}/${site}`;

/** ".../Web-Developer_R123-1" → "cibc.wd3/R123-1". Job numbers repeat between companies. */
const toExternalId = (tenant: string, path: string) => {
  const slug = path.split("/").at(-1) ?? path;
  return `${tenant}/${slug.slice(slug.lastIndexOf("_") + 1)}`;
};

/** Reads a Workday job link: https://{tenant}.wd3.myworkdayjobs.com/[en-US/]{site}/job/... */
export function parseWorkdayUrl(url: string) {
  const { hostname, pathname } = new URL(url);
  const tenant = /^([\w-]+\.wd\d+)\.myworkdayjobs\.com$/.exec(hostname)?.[1];
  const match = /^(?:\/[a-z]{2}-[A-Z]{2})?\/([\w-]+)\/(?:job|details)\/(.+?)(?:\/apply.*)?\/?$/.exec(pathname);
  if (!tenant || !match?.[1] || !match[2]) return null;
  const path = `/job/${match[2]}`;
  return { tenant, site: match[1], path, externalId: toExternalId(tenant, path) };
}

export async function fetchWorkdayJob(
  site: WorkdaySite,
  path: string,
  http?: HttpOptions,
): Promise<NormalizedJob> {
  const { jobPostingInfo: job } = detailSchema.parse(await getJson(apiUrl(site) + path, http));
  const location = joinLocations([job.location, ...(job.additionalLocations ?? [])]);
  return normalizeJob({
    source: "workday",
    externalId: toExternalId(site.tenant, path),
    company: site.company,
    title: job.title,
    location,
    remote: /\bremote\b|télétravail/i.test(`${job.title} ${location} ${job.remoteType ?? ""}`),
    url: job.externalUrl,
    applyUrl: job.externalUrl,
    descriptionHtml: job.jobDescription ?? "",
    // Only a day is given. Noon UTC is the same day in Toronto.
    postedAt: job.startDate ? new Date(`${job.startDate}T12:00:00Z`) : null,
  });
}

const findFacet = (facets: Facet[], name: string): Facet | undefined => {
  for (const facet of facets) {
    const found = facet.facetParameter === name ? facet : findFacet(facet.values ?? [], name);
    if (found) return found;
  }
};

async function listPostings(site: WorkdaySite, filters: Settings["filters"], http?: HttpOptions) {
  const getPage = async (appliedFacets: Record<string, string[]>, page: number) =>
    listSchema.parse(
      await getJson(`${apiUrl(site)}/jobs`, http, {
        appliedFacets,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
        searchText: "",
      }),
    );

  let first = await getPage({}, 0);
  let facets = {};
  // Banks list thousands of jobs worldwide, so let Workday keep only my locations.
  const locations = findFacet(first.facets ?? [], "locations")?.values;
  if (locations) {
    const ids = locations.flatMap(({ id, descriptor }) =>
      id && matchesLocation(descriptor ?? "", false, filters) ? [id] : [],
    );
    if (ids.length === 0) return [];
    facets = { locations: ids };
    first = await getPage(facets, 0);
  }

  const postings = [...first.jobPostings];
  const pages = Math.min(MAX_PAGES, Math.ceil(first.total / PAGE_SIZE));
  for (let page = 1; page < pages; page++) postings.push(...(await getPage(facets, page)).jobPostings);
  return postings;
}

export interface KnownJob {
  externalId: string;
  title: string;
  url: string;
  closed: boolean;
}

/**
 * Unlike the other boards, the list has no descriptions and each one costs a
 * request, so only new or renamed jobs that pass the filters are loaded.
 * `openIds` has every job that is still online, loaded or not.
 */
export async function fetchWorkday(
  site: WorkdaySite,
  filters: Settings["filters"],
  knownJobs: KnownJob[],
  http?: HttpOptions,
): Promise<{ jobs: NormalizedJob[]; openIds: Set<string> }> {
  const known = new Map(knownJobs.map((job) => [job.externalId, job]));
  const openIds = new Set<string>();
  const jobs: NormalizedJob[] = [];

  for (const { title, externalPath, locationsText } of await listPostings(site, filters, http)) {
    if (!title || !externalPath) continue;
    const id = toExternalId(site.tenant, externalPath);
    if (openIds.has(id)) continue;
    openIds.add(id);

    const before = known.get(id);
    if (before ? !before.closed && before.title === title.trim() : !matchesTitle(title, filters)) continue;
    // "3 Locations" doesn't say which ones, so the full job has to be checked.
    // \s and not a space: the French "3 emplacements" has a non-breaking one.
    const severalLocations = /^\d+\s/.test(locationsText ?? "");
    if (!before && !severalLocations && !matchesLocation(locationsText ?? "", false, filters)) continue;

    const job = await fetchWorkdayJob(site, externalPath, http);
    if (before || matchesFilters(job, filters)) jobs.push(job);
  }

  // A job can also leave the list because my locations changed. Ask for it directly.
  for (const job of knownJobs) {
    if (job.closed || openIds.has(job.externalId)) continue;
    const path = parseWorkdayUrl(job.url)?.path;
    try {
      if (path) await fetchWorkdayJob(site, path, http);
      openIds.add(job.externalId);
    } catch (error) {
      if (!(error instanceof HttpError) || ![404, 410].includes(error.status)) throw error;
    }
  }
  return { jobs, openIds };
}
