import { matchesFilters, matchesLocation, matchesTitle } from "../jobs/filters";
import type { Settings } from "../settings/schema";
import { ADAPTERS, type BoardAts } from ".";
import { getJson, getText, type HttpOptions } from "./http";
import type { Board, ListAdapter, NormalizedJob, Posting } from "./normalize";

/** At most this many pages of a list, and job requests per board and fetch. */
const MAX_PAGES = 5;
export const MAX_JOB_REQUESTS = 40;

const isList = (adapter: (typeof ADAPTERS)[BoardAts]): adapter is ListAdapter => "listUrl" in adapter;

/** A board's jobs. On some boards they still need their description, one request each. */
export interface OpenBoard {
  postings: (Posting | NormalizedJob)[];
  load: (posting: Posting) => Promise<NormalizedJob>;
}

const isLoaded = (posting: Posting | NormalizedJob): posting is NormalizedJob => "descriptionText" in posting;

export async function openBoard(ats: BoardAts, board: Board, http?: HttpOptions): Promise<OpenBoard> {
  const adapter = ADAPTERS[ats];
  if (isList(adapter)) {
    const postings: Posting[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const list = adapter.parseList(await getJson(adapter.listUrl(board.slug, page), http), board);
      postings.push(...list.postings);
      if (!list.more) break;
    }
    return {
      postings,
      load: async (posting) => adapter.parseJob(await getJson(adapter.jobUrl(board.slug, posting.externalId), http), board),
    };
  }
  const url = adapter.boardUrl(board.slug);
  const data = adapter.format === "text" ? await getText(url, http) : await getJson(url, http);
  const jobs = adapter.parse(data, board);
  return {
    postings: jobs,
    load: async (posting) => {
      const job = jobs.find((j) => j.externalId === posting.externalId);
      if (!job) throw new Error("This job is no longer on the company's board");
      return job;
    },
  };
}

/** One job of a board, from its number. */
export async function fetchBoardJob(
  ats: BoardAts,
  board: Board,
  externalId: string,
  http?: HttpOptions,
): Promise<NormalizedJob> {
  const adapter = ADAPTERS[ats];
  if (isList(adapter)) return adapter.parseJob(await getJson(adapter.jobUrl(board.slug, externalId), http), board);
  const job = (await openBoard(ats, board, http)).postings.find((p) => p.externalId === externalId);
  if (!job || !isLoaded(job)) throw new Error("This job is no longer on the company's board");
  return job;
}

export interface KnownJob {
  externalId: string;
  title: string;
  closedAt: Date | null;
}

/**
 * The jobs to save from a board. Where each description costs a request, only new
 * or renamed jobs that pass the filters are loaded, plus the `wanted` ones (the
 * copies of Adzuna jobs, kept whatever the filters say). `openIds` is every job
 * still on the board.
 */
export async function loadJobs(
  board: OpenBoard,
  filters: Settings["filters"],
  knownJobs: KnownJob[],
  wanted: ReadonlySet<string> = new Set(),
): Promise<{ jobs: NormalizedJob[]; openIds: Set<string> }> {
  const known = new Map(knownJobs.map((job) => [job.externalId, job]));
  const openIds = new Set(board.postings.map((p) => p.externalId));
  const jobs: NormalizedJob[] = [];
  let requests = 0;
  for (const posting of board.postings) {
    if (isLoaded(posting)) {
      jobs.push(posting);
      continue;
    }
    const before = known.get(posting.externalId);
    const want = wanted.has(posting.externalId);
    if (!want) {
      if (before ? before.closedAt === null && before.title === posting.title : !matchesTitle(posting.title, filters))
        continue;
      if (!before && !matchesLocation(posting.location ?? "", posting.remote, filters)) continue;
      // The rest waits for the next fetch.
      if (requests >= MAX_JOB_REQUESTS) continue;
    }
    requests++;
    const job = await board.load(posting);
    if (want || before || matchesFilters(job, filters)) jobs.push(job);
  }
  return { jobs, openIds };
}
