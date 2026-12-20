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

it("builds one search per location from my filters", () => {
  const searches = buildSearches(filters);
  expect(searches).toEqual([
    expect.objectContaining({ where: "Toronto", what_or: "java developer web", category: "it-jobs" }),
    expect.objectContaining({ what_and: "remote", what_or: "java developer web" }),
  ]);
  expect(searches[1]).not.toHaveProperty("where");
});

describe("fetchAdzuna", () => {
  const run = async (count: number, locations = filters.locations) => {
    const pages: string[] = [];
    const jobs = await fetchAdzuna(keys, { ...filters, locations }, {
      fetchFn: async (url) => {
        pages.push(new URL(String(url)).pathname.split("/").at(-1)!);
        return Response.json({ ...adzunaJson, count });
      },
    });
    return { pages, jobs };
  };

  it("reads further pages and applies my exact filters", async () => {
    const { pages, jobs } = await run(60);
    expect(pages).toEqual(["1", "1", "2", "2"]);
    expect(jobs.map((job) => job.externalId)).toEqual(["5002"]);
  });

  it("stays within the request limit", async () => {
    expect((await run(100_000)).pages).toHaveLength(24);
    expect((await run(1, Array.from({ length: 40 }, (_, i) => `City ${i}`))).pages).toHaveLength(24);
  });
});
