import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../settings/schema";
import { buildSearches, fetchAdzuna, parseAdzuna } from "./adzuna";
import adzunaJson from "./fixtures/adzuna.json";

const keys = { appId: "id", appKey: "key" };
const filters = { ...DEFAULT_SETTINGS.filters, titles: ["java developer", "web developer"], locations: ["Toronto", "Remote Canada"] };

it("maps a result to a job", () => {
  const { jobs } = parseAdzuna(adzunaJson);
  expect(jobs[0]).toMatchObject({
    source: "adzuna",
    externalId: "5001",
    company: "Green Inc.",
    title: "Full-Stack Developer",
    location: "Montréal, Quebec, Canada",
    descriptionText: "We're building tools for…",
    url: "https://www.adzuna.ca/land/ad/5001?utm_medium=api",
    postedAt: new Date("2026-12-18T10:00:00Z"),
  });
  expect(jobs[1]).toMatchObject({ externalId: "5002", remote: true });
  expect(jobs[2]).toMatchObject({ company: "Unknown company", postedAt: null });
});

describe("buildSearches", () => {
  it("puts all titles in one search per location", () => {
    const searches = buildSearches(filters);
    expect(searches).toEqual([
      expect.objectContaining({ where: "Toronto", what_or: "java developer", category: "it-jobs", results_per_page: "50" }),
      expect.objectContaining({ what_and: "remote", what_or: "java developer" }),
    ]);
    expect(searches[1]).not.toHaveProperty("where");
  });

  it("covers all my default locations within the default number of calls", () => {
    const searches = buildSearches(DEFAULT_SETTINGS.filters);
    expect(searches.map(({ where, distance }) => [where, distance])).toEqual([
      ["Toronto", "40"],
      ["Montréal", "15"],
      ["Québec City", "15"],
      [undefined, undefined],
    ]);
    expect(searches.length).toBeLessThanOrEqual(DEFAULT_SETTINGS.sources.adzunaMaxCallsPerRun);
  });

  it("searches a single suburb by its own name", () => {
    expect(buildSearches({ ...filters, locations: ["Markham"] })).toMatchObject([{ where: "Markham", distance: "15" }]);
  });
});

describe("fetchAdzuna", () => {
  const run = async (maxCalls: number, respond: (call: number) => Response) => {
    const pages: string[] = [];
    let counted = 0;
    const result = await fetchAdzuna(keys, filters, { maxCalls, onCall: () => counted++ }, {
      retryDelayMs: 0,
      fetchFn: async (url) => {
        pages.push(new URL(String(url)).pathname.split("/").at(-1)!);
        return respond(pages.length);
      },
    });
    expect(counted).toBe(pages.length);
    return { pages, ...result };
  };
  const results = (count: number) => () => Response.json({ ...adzunaJson, count });

  it("reads further pages and applies my exact filters", async () => {
    const { pages, jobs } = await run(10, results(60));
    expect(pages).toEqual(["1", "1", "2", "2"]);
    expect(jobs.map((job) => job.externalId)).toEqual(["5002"]);
  });

  it("stops at the maximum number of calls, after covering every location", async () => {
    expect((await run(3, results(100_000))).pages).toEqual(["1", "1", "2"]);
    expect((await run(1, results(100_000))).pages).toEqual(["1"]);
  });

  it.each([
    [401, "", "refused the keys"],
    [403, "", "refused the keys"],
    [429, "", "call limit"],
    [403, "Usage limit exceeded", "call limit"],
    [503, '{"display":"Quota exceeded"}', "call limit"],
  ])("stops without a retry on HTTP %i %s, and keeps the jobs it has", async (status, body, reason) => {
    const { pages, jobs, refused, error } = await run(10, (call) =>
      call === 1 ? results(60)() : new Response(body, { status }),
    );
    expect(pages).toHaveLength(2);
    expect(jobs).toHaveLength(1);
    expect(refused).toContain(reason);
    expect(error).toBeUndefined();
  });

  it("reports other failures as an error, also without a retry", async () => {
    const { pages, refused, error } = await run(10, () => new Response("", { status: 500 }));
    expect(pages).toHaveLength(1);
    expect(refused).toBeUndefined();
    expect(error).toMatchObject({ message: "api.adzuna.com: HTTP 500" });
  });
});
