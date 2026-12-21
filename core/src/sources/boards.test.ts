import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../settings/schema";
import { bamboohr } from "./bamboohr";
import { loadJobs, openBoard } from "./board";
import bambooJob from "./fixtures/bamboohr-job.json";
import bambooList from "./fixtures/bamboohr-list.json";
import recruiteeJson from "./fixtures/recruitee.json";
import srJob from "./fixtures/smartrecruiters-job.json";
import srList from "./fixtures/smartrecruiters-list.json";
import workableJson from "./fixtures/workable.json";
import { recruitee } from "./recruitee";
import { smartrecruiters } from "./smartrecruiters";
import { teamtailor } from "./teamtailor";
import { workable } from "./workable";

const board = { company: "Acme", slug: "acme" };
const teamtailorXml = readFileSync(new URL("./fixtures/teamtailor.xml", import.meta.url), "utf8");

describe("smartrecruiters", () => {
  it("lists postings without descriptions", () => {
    const { postings, more } = smartrecruiters.parseList(srList, board);
    expect(more).toBe(false);
    expect(postings[0]).toEqual({
      externalId: "744000000000001",
      title: "Junior Software Developer",
      location: "Montreal, QC, Canada",
      remote: false,
      url: "https://jobs.smartrecruiters.com/acme/744000000000001",
    });
  });

  it("reads one job with all its sections", () => {
    const job = smartrecruiters.parseJob(srJob, board);
    expect(job).toMatchObject({
      source: "smartrecruiters",
      externalId: "744000000000001",
      url: "https://jobs.smartrecruiters.com/acme/744000000000001-junior-software-developer",
      postedAt: new Date("2026-12-10T14:45:15.522Z"),
      yearsRequired: 1,
    });
    expect(job.descriptionText).toMatch(/Company Description[^]*TypeScript & React[^]*Qualifications/);
    expect(job.descriptionText).not.toMatch(/Additional Information/);
  });
});

describe("workable", () => {
  it("normalizes a job with several locations", () => {
    expect(workable.parse(workableJson, board)[0]).toMatchObject({
      source: "workable",
      externalId: "81B46579FE",
      title: "Full-Stack Developer",
      location: "Toronto, Ontario, Canada; Montréal, Quebec, Canada",
      remote: true,
      applyUrl: "https://apply.workable.com/j/81B46579FE/apply",
      postedAt: new Date("2026-12-01T12:00:00Z"),
      yearsRequired: 2,
    });
  });
});

describe("recruitee", () => {
  it("joins the description and the requirements", () => {
    const [job] = recruitee.parse(recruiteeJson, board);
    expect(job).toMatchObject({
      source: "recruitee",
      externalId: "2867588",
      location: "Montréal, Québec, Canada",
      url: "https://acme.recruitee.com/o/developpeur-web",
      postedAt: new Date("2026-12-15T10:26:39Z"),
      language: "fr",
    });
    expect(job?.descriptionText).toMatch(/développeur[^]*2 ans d'expérience/);
  });
});

describe("bamboohr", () => {
  it("lists postings, then reads one job", () => {
    const { postings } = bamboohr.parseList(bambooList, board);
    expect(postings[0]).toEqual({
      externalId: "533",
      title: "Junior Software Developer",
      location: "Toronto, Ontario",
      remote: false,
      url: "https://acme.bamboohr.com/careers/533",
    });
    expect(bamboohr.parseJob(bambooJob, board)).toMatchObject({
      source: "bamboohr",
      externalId: "533",
      location: "Toronto, Ontario, Canada",
      remote: true,
      postedAt: new Date("2026-11-26T12:00:00Z"),
      yearsRequired: 1,
    });
  });
});

describe("teamtailor", () => {
  it("reads the RSS feed, escaped or in CDATA", () => {
    const jobs = teamtailor.parse(teamtailorXml, board);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      source: "teamtailor",
      externalId: "8909987",
      title: "Frontend Developer",
      location: "Toronto, Canada",
      remote: true,
      url: "https://acme.teamtailor.com/jobs/8909987-frontend-developer",
      postedAt: new Date("2026-12-18T09:07:01Z"),
      yearsRequired: 3,
    });
    expect(jobs[0]?.descriptionText).toMatch(/React & TypeScript/);
    expect(jobs[1]).toMatchObject({ title: "Designer & Illustrator", location: null, remote: false });
  });

  it("refuses a page that isn't a feed", () => {
    expect(() => teamtailor.parse("<html>Home</html>", board)).toThrow();
  });
});

describe("boards whose list has no descriptions", () => {
  const filters = DEFAULT_SETTINGS.filters;
  const fetchFn = (requests: string[]) => async (url: string | URL | Request) => {
    requests.push(String(url));
    if (String(url).endsWith("/careers/list")) return Response.json(bambooList);
    if (String(url).endsWith("/careers/533/detail")) return Response.json(bambooJob);
    return new Response("Not found", { status: 404 });
  };

  it("only loads the jobs that pass the filters, or are wanted", async () => {
    const requests: string[] = [];
    const opened = await openBoard("bamboohr", board, { fetchFn: fetchFn(requests) });
    const { jobs, openIds } = await loadJobs(opened, filters, []);
    expect(jobs.map((job) => job.externalId)).toEqual(["533"]);
    expect(openIds).toEqual(new Set(["533", "534"]));
    // The account executive job isn't loaded: its title fails the filters.
    expect(requests).toEqual(["https://acme.bamboohr.com/careers/list", "https://acme.bamboohr.com/careers/533/detail"]);
  });

  it("doesn't load a known job again", async () => {
    const requests: string[] = [];
    const opened = await openBoard("bamboohr", board, { fetchFn: fetchFn(requests) });
    const known = [{ externalId: "533", title: "Junior Software Developer", closedAt: null }];
    expect((await loadJobs(opened, filters, known)).jobs).toEqual([]);
    expect(requests).toHaveLength(1);
  });
});
