import { z } from "zod";
import { getEnv } from "../env";
import { matchesFilters } from "../jobs/filters";
import type { Settings } from "../settings/schema";
import { normalizeText } from "../text";
import { BotCheckError, getJson, HttpError, type HttpOptions } from "./http";
import { htmlToText, normalizeJob, type NormalizedJob, webUrl } from "./normalize";

const RESULTS_PER_PAGE = 50;
const MAX_DAYS_OLD = 7;

/** Covered by one search around Toronto, instead of one call per city. */
const TORONTO_AREA = [
  "toronto", "mississauga", "markham", "brampton", "vaughan", "richmond hill",
  "oakville", "north york", "scarborough", "etobicoke", "pickering", "ajax",
];
const TORONTO_AREA_KM = "40";

/** Words from my titles that almost any ad contains, so they would only add noise. */
const TOO_COMMON = ["new", "full", "stack", "web", "application", "machine", "learning"];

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
      salary_min: z.number().nullish(),
      salary_max: z.number().nullish(),
      salary_is_predicted: z.coerce.string().nullish(),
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
        // The Canadian API's amounts are in Canadian dollars, whatever the site labels them.
        salaryMin: job.salary_min ? Math.round(job.salary_min) : null,
        salaryMax: job.salary_max ? Math.round(job.salary_max) : null,
        salaryPredicted: job.salary_is_predicted === "1",
      });
    }),
  };
}

/**
 * As few searches as possible: all titles in one query, and one query per area.
 * "Remote Canada" becomes a search of the whole country. My exact filters are
 * applied to the results afterwards.
 */
export function buildSearches(filters: Settings["filters"]): Record<string, string>[] {
  const words = new Set(filters.titles.flatMap((title) => normalizeText(title).split(" ")));
  const base = {
    results_per_page: String(RESULTS_PER_PAGE),
    category: "it-jobs",
    what_or: [...words].filter((word) => !TOO_COMMON.includes(word)).join(" "),
    max_days_old: String(MAX_DAYS_OLD),
    sort_by: "date",
  };

  const isNearToronto = (location: string) => TORONTO_AREA.includes(normalizeText(location));
  const mergeToronto = filters.locations.filter(isNearToronto).length > 1;
  const searches: Record<string, string>[] = mergeToronto
    ? [{ ...base, where: "Toronto", distance: TORONTO_AREA_KM }]
    : [];
  for (const location of filters.locations) {
    if (mergeToronto && isNearToronto(location)) continue;
    searches.push(
      normalizeText(location).startsWith("remote ")
        ? { ...base, what_and: "remote" }
        : { ...base, where: location, distance: "15" },
    );
  }
  return searches;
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

/** Why Adzuna said no, or null if it's another kind of problem. */
function describeRefusal(error: unknown): string | null {
  if (error instanceof BotCheckError) return error.message;
  if (!(error instanceof HttpError)) return null;
  const { status, body } = error;
  if (status === 429 || /quota|limit|exceeded/i.test(body)) return "the call limit of your plan is reached";
  if (status === 401 || status === 403) {
    return "it refused the keys, or your trial has ended. Check ADZUNA_APP_ID and ADZUNA_APP_KEY in .env.local";
  }
  return null;
}

export interface AdzunaResult {
  jobs: NormalizedJob[];
  /** Adzuna refused to answer, so it was stopped for this run. */
  refused?: string;
  /** Something broke. */
  error?: unknown;
}

/**
 * The newest matching jobs. Page 1 of every search comes before page 2 of any, so
 * every area is covered first. Stops at the first problem and keeps what it has,
 * because each call counts. `onCall` runs before every call, even one that fails.
 */
export async function fetchAdzuna(
  keys: AdzunaKeys,
  filters: Settings["filters"],
  { maxCalls, onCall }: { maxCalls: number; onCall: () => void },
  http?: HttpOptions,
): Promise<AdzunaResult> {
  const found = new Map<string, NormalizedJob>();
  const result = (problem: Omit<AdzunaResult, "jobs"> = {}) => ({ jobs: [...found.values()], ...problem });
  let searches = buildSearches(filters);
  let calls = 0;
  for (let page = 1; searches.length > 0; page++) {
    const unfinished: typeof searches = [];
    for (const search of searches) {
      if (calls === maxCalls) return result();
      calls++;
      onCall();
      const query = new URLSearchParams({ app_id: keys.appId, app_key: keys.appKey, ...search });
      try {
        const { count, jobs } = parseAdzuna(
          await getJson(`https://api.adzuna.com/v1/api/jobs/ca/search/${page}?${query}`, { ...http, retry: false }),
        );
        for (const job of jobs) if (matchesFilters(job, filters)) found.set(job.externalId, job);
        if (jobs.length > 0 && count > page * RESULTS_PER_PAGE) unfinished.push(search);
      } catch (error) {
        const refused = describeRefusal(error);
        return result(refused ? { refused } : { error });
      }
    }
    searches = unfinished;
  }
  return result();
}
