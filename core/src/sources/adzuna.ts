import { z } from "zod";
import { getEnv } from "../env";
import { matchesFilters } from "../jobs/filters";
import type { Settings } from "../settings/schema";
import { normalizeText } from "../text";
import { getJson, HttpError, type HttpOptions } from "./http";
import { htmlToText, normalizeJob, type NormalizedJob, webUrl } from "./normalize";

const RESULTS_PER_PAGE = 50;
const MAX_DAYS_OLD = 7;
/** The free plan allows about 25 requests a minute and 250 a day. */
const MAX_REQUESTS = 24;

const responseSchema = z.object({
  count: z.number(),
  results: z.array(
    z.object({
      id: z.coerce.string(),
      title: z.string(),
      company: z.object({ display_name: z.string().nullish() }).nullish(),
      location: z.object({ display_name: z.string().nullish(), area: z.array(z.string()).nullish() }).nullish(),
      description: z.string().nullish(),
      created: z.iso.datetime({ offset: true }).nullish(),
      redirect_url: webUrl,
    }),
  ),
});

export function parseAdzuna(json: unknown): { count: number; jobs: NormalizedJob[] } {
  const { count, results } = responseSchema.parse(json);
  return {
    count,
    jobs: results.map((job) => {
      // Search terms can come back highlighted with <strong>.
      const title = htmlToText(job.title);
      return normalizeJob({
        source: "adzuna",
        externalId: job.id,
        company: job.company?.display_name?.trim() || "Unknown company",
        title,
        // ["Canada", "Ontario", "Toronto"] → "Toronto, Ontario, Canada"
        location: job.location?.area?.toReversed().join(", ") || job.location?.display_name || null,
        remote: /\bremote\b|télétravail/i.test(title),
        url: job.redirect_url,
        applyUrl: job.redirect_url,
        // Only an excerpt. Adzuna doesn't give out the full text.
        descriptionHtml: job.description ?? "",
        postedAt: job.created ? new Date(job.created) : null,
      });
    }),
  };
}

/** One search per location. "Remote Canada" becomes a search of the whole country. */
export function buildSearches(filters: Settings["filters"]): Record<string, string>[] {
  const titleWords = [...new Set(filters.titles.flatMap((title) => normalizeText(title).split(" ")))];
  const base = {
    results_per_page: String(RESULTS_PER_PAGE),
    category: "it-jobs",
    what_or: titleWords.join(" "),
    max_days_old: String(MAX_DAYS_OLD),
    sort_by: "date",
  };
  return filters.locations.map((location) =>
    normalizeText(location).startsWith("remote ")
      ? { ...base, what_and: "remote" }
      : { ...base, where: location, distance: "15" },
  );
}

export interface AdzunaKeys {
  appId: string;
  appKey: string;
}

export function getAdzunaKeys(): AdzunaKeys | null {
  const appId = getEnv("ADZUNA_APP_ID");
  const appKey = getEnv("ADZUNA_APP_KEY");
  return appId && appKey ? { appId, appKey } : null;
}

/** The newest matching jobs. Page 1 of every search comes before page 2 of any. */
export async function fetchAdzuna(
  keys: AdzunaKeys,
  filters: Settings["filters"],
  http?: HttpOptions,
): Promise<NormalizedJob[]> {
  const found = new Map<string, NormalizedJob>();
  let searches = buildSearches(filters);
  let requests = 0;
  for (let page = 1; searches.length > 0; page++) {
    const unfinished: typeof searches = [];
    for (const search of searches) {
      if (requests++ === MAX_REQUESTS) return [...found.values()];
      const query = new URLSearchParams({ app_id: keys.appId, app_key: keys.appKey, ...search });
      let json: unknown;
      try {
        json = await getJson(`https://api.adzuna.com/v1/api/jobs/ca/search/${page}?${query}`, http);
      } catch (error) {
        if (error instanceof HttpError && [401, 403].includes(error.status)) {
          throw new Error("Adzuna refused the keys. Check ADZUNA_APP_ID and ADZUNA_APP_KEY in .env.local");
        }
        throw error;
      }
      const { count, jobs } = parseAdzuna(json);
      for (const job of jobs) if (matchesFilters(job, filters)) found.set(job.externalId, job);
      if (jobs.length > 0 && count > page * RESULTS_PER_PAGE) unfinished.push(search);
    }
    searches = unfinished;
  }
  return [...found.values()];
}
