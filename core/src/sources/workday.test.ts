import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../settings/schema";
import fixture from "./fixtures/workday.json";
import { fetchWorkday, type KnownJob, parseWorkdayUrl } from "./workday";

const API = "https://bank.wd3.myworkdayjobs.com/wday/cxs/bank/Careers";
const site = { company: "Bank", tenant: "bank.wd3", site: "Careers" };
const { filters } = DEFAULT_SETTINGS;

let lists: { offset: number; appliedFacets: Record<string, string[]> }[];
let details: string[];
let detailStatus: Record<string, number>;

const http = {
  retryDelayMs: 0,
  fetchFn: async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === `${API}/jobs`) {
      const body = JSON.parse(String(init?.body));
      lists.push(body);
      if (!body.appliedFacets.locations) return Response.json(fixture.unfiltered);
      return Response.json(fixture.pages[body.offset / 20]);
    }
    const path = url.replace(API, "");
    details.push(path);
    if (detailStatus[path]) return new Response("", { status: detailStatus[path] });
    const detail = structuredClone(fixture.detail);
    detail.jobPostingInfo.title = path.split("/").at(-1)!.split("_")[0]!.replaceAll("-", " ");
    detail.jobPostingInfo.externalUrl = `https://bank.wd3.myworkdayjobs.com/Careers${path}`;
    return Response.json(detail);
  },
};

beforeEach(() => {
  lists = [];
  details = [];
  detailStatus = {};
});

const known = (id: string, title: string, closed = false): KnownJob => ({
  externalId: `bank.wd3/${id}`,
  title,
  url: `https://bank.wd3.myworkdayjobs.com/Careers/job/Toronto-ON/${title.replaceAll(" ", "-")}_${id}`,
  closed,
});

describe("fetchWorkday", () => {
  it("asks for my locations only, and reads every page", async () => {
    const { openIds } = await fetchWorkday(site, filters, [], http);
    expect(lists.map(({ offset, appliedFacets }) => [offset, appliedFacets])).toEqual([
      [0, {}],
      [0, { locations: ["loc-toronto"] }],
      [20, { locations: ["loc-toronto"] }],
    ]);
    // 22 postings with a title, one of them listed on both pages.
    expect(openIds.size).toBe(21);
  });

  it("loads the description only for jobs that pass the filters", async () => {
    const { jobs } = await fetchWorkday(site, filters, [], http);
    expect(details).toEqual([
      "/job/Toronto-ON/Software-Developer_R1-1",
      "/job/Toronto-ON/Web-Developer_R2",
      "/job/Toronto-ON/Java-Developer_R4",
    ]);
    expect(jobs[0]).toMatchObject({
      source: "workday",
      externalId: "bank.wd3/R1-1",
      company: "Bank",
      title: "Software Developer",
      location: "Toronto, ON; Montréal, QC",
      remote: false,
      url: "https://bank.wd3.myworkdayjobs.com/Careers/job/Toronto-ON/Software-Developer_R1-1",
      postedAt: new Date("2026-12-18T12:00:00Z"),
      yearsRequired: 2,
    });
  });

  it("doesn't load a known job again, unless it was renamed or is back", async () => {
    const before = [known("R1-1", "Software Developer"), known("R2", "Old Title"), known("R4", "Java Developer", true)];
    await fetchWorkday(site, filters, before, http);
    expect(details).toEqual(["/job/Toronto-ON/Web-Developer_R2", "/job/Toronto-ON/Java-Developer_R4"]);
  });

  it("checks a job that left the list before treating it as closed", async () => {
    detailStatus["/job/Toronto-ON/Gone-Job_R8"] = 404;
    const before = [known("R8", "Gone Job"), known("R9", "Moved Job")];
    const { openIds } = await fetchWorkday(site, filters, before, http);
    expect(openIds.has("bank.wd3/R8")).toBe(false);
    expect(openIds.has("bank.wd3/R9")).toBe(true);
  });

  it("fails, rather than closing jobs, when a check doesn't get an answer", async () => {
    detailStatus["/job/Toronto-ON/Some-Job_R8"] = 500;
    await expect(fetchWorkday(site, filters, [known("R8", "Some Job")], http)).rejects.toThrow("HTTP 500");
  });
});

it.each([
  ["https://bank.wd3.myworkdayjobs.com/Careers/job/Toronto-ON/Dev_R1-1", "/job/Toronto-ON/Dev_R1-1"],
  ["https://bank.wd3.myworkdayjobs.com/en-US/Careers/job/Toronto-ON/Dev_R1-1/apply/autofill", "/job/Toronto-ON/Dev_R1-1"],
  ["https://bank.wd3.myworkdayjobs.com/fr-CA/Careers/details/Dev_R1-1", "/job/Dev_R1-1"],
])("reads the job link %s", (url, path) => {
  expect(parseWorkdayUrl(url)).toEqual({ tenant: "bank.wd3", site: "Careers", path, externalId: "bank.wd3/R1-1" });
});
