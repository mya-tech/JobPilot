import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { BOARD_ATS, boardSearches, companies, jobs } from "../db/schema";
import { isLikelySameJob } from "../jobs/dedupe";
import { linkPair, saveJobs } from "../jobs/save";
import { DEFAULT_SETTINGS, type Settings } from "../settings/schema";
import { BOARD_PAGES } from "../sources";
import { loadJobs, openBoard } from "../sources/board";
import type { HttpOptions } from "../sources/http";
import { toCompanyKey } from "../text";

/**
 * Workday isn't tried: its site names ("search", "Capital_One") can't be guessed,
 * and guessing gets refused requests that look like a bot.
 */
const PROBED = BOARD_ATS;
export const RETRY_NOT_FOUND_AFTER_MS = 30 * 24 * 3_600_000;

/** Words that say little about which company it is. */
const GENERIC =
  /^(the|group|technologies|technology|tech|software|solutions|systems|labs|international|company|services|consulting|digital|global|inc|ltd|corp)$/;
const SMALL = /^(of|and|the|de|des|du|la|le|et|for)$/;

/**
 * Board names a company probably uses: "Viv Technologies Inc." → vivtechnologies,
 * viv-technologies, viv. Long names also try their initials: "Canadian Imperial
 * Bank of Commerce" → cibc.
 */
export function getSlugCandidates(name: string): string[] {
  const words = toCompanyKey(name).split(" ").filter(Boolean);
  const core = words.filter((word) => !GENERIC.test(word));
  const initials = words.filter((word) => !SMALL.test(word));
  const candidates = [
    words.join(""),
    words.join("-"),
    ...(core.length > 0 && core.length < words.length ? [core.join(""), core.join("-")] : []),
    ...(initials.length >= 3 ? [initials.map((word) => word[0]).join("")] : []),
  ];
  return [...new Set(candidates)].filter((slug) => slug.length >= 3).slice(0, 4);
}

type Job = typeof jobs.$inferSelect;
interface Group {
  companyKey: string;
  company: string;
  jobs: Job[];
}

/** Open Adzuna jobs of companies that aren't on the watchlist, and weren't searched recently. */
function getGroups(db: Db, now: Date, max: number): Group[] {
  const watched = new Set(db.select({ key: companies.companyKey }).from(companies).all().map(({ key }) => key));
  const searched = new Map(db.select().from(boardSearches).all().map((search) => [search.companyKey, search]));
  const groups = new Map<string, Group>();
  const found = db
    .select()
    .from(jobs)
    .where(and(eq(jobs.source, "adzuna"), isNull(jobs.closedAt), isNull(jobs.duplicateOfId)))
    .all();
  for (const job of found) {
    if (watched.has(job.companyKey)) continue;
    const search = searched.get(job.companyKey);
    const due =
      !search ||
      (search.result === "not_found" && now.getTime() - search.checkedAt.getTime() > RETRY_NOT_FOUND_AFTER_MS);
    if (!due) continue;
    const group = groups.get(job.companyKey) ?? { companyKey: job.companyKey, company: job.company, jobs: [] };
    group.jobs.push(job);
    groups.set(job.companyKey, group);
  }
  // Companies with the best matches first, since only some are searched per fetch.
  const best = (group: Group) => Math.max(...group.jobs.map((job) => job.fitScore ?? -1));
  return [...groups.values()].sort((a, b) => best(b) - best(a)).slice(0, max);
}

export const recordSearch = (db: Pick<Db, "insert">, companyKey: string, result: "found" | "not_found", foundKey: string | null, now: Date) =>
  db
    .insert(boardSearches)
    .values({ companyKey, result, foundKey, checkedAt: now })
    .onConflictDoUpdate({ target: boardSearches.companyKey, set: { result, foundKey, checkedAt: now } })
    .run();

/**
 * A watchlist company with one of the likely names, e.g. CIBC for "Canadian
 * Imperial Bank of Commerce", that has one of these jobs. The jobs then belong to
 * it, and become copies of its own.
 */
function linkToWatchlist(db: Db, group: Group, slugs: string[]): string | null {
  const company = findWatchlistCompany(db, slugs);
  if (!company) return null;
  const theirs = db
    .select()
    .from(jobs)
    .where(and(eq(jobs.companyKey, company.companyKey), isNull(jobs.duplicateOfId), isNull(jobs.closedAt)))
    .all();
  if (!group.jobs.some((job) => findCopy(job, theirs))) return null;
  db.transaction(
    (tx) => {
      const ids = group.jobs.map(({ id }) => id);
      tx.update(jobs).set({ companyKey: company.companyKey }).where(inArray(jobs.id, ids)).run();
      linkGroup(tx, group, company.companyKey);
    },
    { behavior: "immediate" },
  );
  return company.companyKey;
}

/** The watchlist company that probably has one of these names. */
export function findWatchlistCompany(db: Pick<Db, "select">, slugs: string[]) {
  const wanted = new Set(slugs);
  return db
    .select()
    .from(companies)
    .all()
    .find((c) => wanted.has(c.slug ?? "") || wanted.has(c.companyKey.replaceAll(" ", "")) || wanted.has(c.companyKey));
}

/** The one job of `others` that is this job. None if two could be. */
export function findCopy<T extends { title: string; location: string | null }>(
  job: { title: string; location: string | null },
  others: T[],
): T | null {
  const found = others.filter((other) => isLikelySameJob(job, other));
  return found.length === 1 ? found[0]! : null;
}

/** Links each Adzuna job to its copy among the company's jobs, when there's exactly one. */
function linkGroup(tx: Parameters<Parameters<Db["transaction"]>[0]>[0], group: Group, companyKey: string) {
  const theirs = tx
    .select()
    .from(jobs)
    .where(and(eq(jobs.companyKey, companyKey), isNull(jobs.duplicateOfId), isNull(jobs.closedAt)))
    .all()
    .filter((job) => job.source !== "adzuna");
  for (const job of group.jobs) {
    const row = tx.select().from(jobs).where(eq(jobs.id, job.id)).get();
    if (!row || row.duplicateOfId) continue;
    const copy = findCopy(row, theirs);
    if (copy) linkPair(tx, row, copy);
  }
}

/**
 * The first public board with one of these names that has one of these jobs. For
 * each name, all the job sites are asked at once.
 */
async function findBoard(group: Group, slugs: string[], http: HttpOptions) {
  // A guessed name that doesn't exist sends some sites to their home page.
  const probe = { ...http, noRedirect: true, retry: false };
  for (const slug of slugs) {
    const boards = await Promise.all(
      PROBED.map((ats) =>
        openBoard(ats, { company: group.company, slug }, probe).catch(
          // No board with this name, or not one JobPilot can read.
          () => null,
        ),
      ),
    );
    for (const [i, board] of boards.entries()) {
      if (!board) continue;
      // The same job proves it's the same company, not another one with that name.
      const matched = new Set(
        group.jobs.flatMap((job) => findCopy(job, board.postings)?.externalId ?? []),
      );
      if (matched.size > 0) return { ats: PROBED[i]!, slug, board, matched };
    }
  }
  return null;
}

export interface DiscoveryResult {
  /** Companies searched in this fetch. */
  searched: number;
  /** Names of the companies added to the watchlist. */
  discovered: string[];
  /** New jobs from the discovered boards, to score. */
  newIds: number[];
}

/**
 * For Adzuna jobs, which only have an excerpt: looks for the company's own public
 * board, by likely names. When the board has the same job, the board's job (full
 * description, real apply link) becomes the main one, and the company joins the
 * watchlist as "discovered". Adzuna's redirect links are never opened.
 */
export async function discoverBoards(
  db: Db,
  filters: Settings["filters"],
  http: HttpOptions = {},
  now = new Date(),
  maxSearches = DEFAULT_SETTINGS.sources.maxBoardSearchesPerFetch,
): Promise<DiscoveryResult> {
  const result: DiscoveryResult = { searched: 0, discovered: [], newIds: [] };
  for (const group of getGroups(db, now, maxSearches)) {
    result.searched++;
    const slugs = getSlugCandidates(group.company);
    const linked = linkToWatchlist(db, group, slugs);
    if (linked) {
      recordSearch(db, group.companyKey, "found", linked, now);
      continue;
    }
    const found = await findBoard(group, slugs, http);
    let loaded: Awaited<ReturnType<typeof loadJobs>> | null = null;
    try {
      loaded = found && (await loadJobs(found.board, filters, [], found.matched));
    } catch {
      // The job requests failed: tried again in 30 days, like a board not found.
    }
    if (!found || !loaded) {
      recordSearch(db, group.companyKey, "not_found", null, now);
      continue;
    }
    const matchedJobs = loaded.jobs.filter((job) => found.matched.has(job.externalId));
    const otherJobs = loaded.jobs.filter((job) => !found.matched.has(job.externalId));
    const saved = db.transaction(
      (tx) => {
        tx.insert(companies)
          .values({
            name: group.company,
            companyKey: group.companyKey,
            ats: found.ats,
            slug: found.slug,
            careersUrl: BOARD_PAGES[found.ats](found.slug),
            discoveredAt: now,
            lastFetchedAt: now,
          })
          .run();
        // The matching jobs are kept whatever the filters say: the Adzuna copy passed them.
        const matched = saveJobs(tx, matchedJobs, null, now);
        const rest = saveJobs(tx, otherJobs, filters, now);
        // saveJobs links exact copies; this also links "Software Engineer II - NodeJs" to "Software Engineer II".
        linkGroup(tx, group, group.companyKey);
        return [...matched.newIds, ...rest.newIds];
      },
      { behavior: "immediate" },
    );
    recordSearch(db, group.companyKey, "found", group.companyKey, now);
    result.discovered.push(group.company);
    result.newIds.push(...saved);
  }
  return result;
}

/** What the last search for a company's board found, for the job page. */
export const getBoardSearch = (db: Pick<Db, "select">, companyKey: string) =>
  db.select().from(boardSearches).where(eq(boardSearches.companyKey, companyKey)).get() ?? null;

/** Takes a discovered company off the watchlist for good. Jobs already saved stay. */
export function removeDiscoveredCompany(db: Db, id: number): void {
  db.transaction(
    (tx) => {
      const company = tx.select().from(companies).where(eq(companies.id, id)).get();
      if (!company?.discoveredAt) throw new Error("Only discovered companies can be removed here");
      tx.delete(companies).where(eq(companies.id, id)).run();
      tx.insert(boardSearches)
        .values({ companyKey: company.companyKey, result: "removed", foundKey: null, checkedAt: new Date() })
        .onConflictDoUpdate({
          target: boardSearches.companyKey,
          set: { result: "removed", foundKey: null, checkedAt: new Date() },
        })
        .run();
    },
    { behavior: "immediate" },
  );
}

