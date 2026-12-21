import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { AlreadyAppliedError, getApplication, markApplied } from "../applications/manual";
import { seedCompanies } from "../companies/seed";
import type { Db } from "../db/client";
import { applicationEvents, applications, jobs } from "../db/schema";
import { createTestDb } from "../db/test-db";
import ashbyJson from "../sources/fixtures/ashby.json";
import greenhouseJson from "../sources/fixtures/greenhouse.json";
import workdayJson from "../sources/fixtures/workday.json";
import { getJob, listJobs } from "./list";
import { addJobByUrl, parseJobUrl, updateManualJob } from "./manual";

let db: Db;
let requests: string[];
const responses: Record<string, unknown> = {
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true": greenhouseJson,
  "https://api.ashbyhq.com/posting-api/job-board/acme": ashbyJson,
  "https://bank.wd3.myworkdayjobs.com/wday/cxs/bank/Careers/job/Toronto-ON/Software-Developer_R1-1": workdayJson.detail,
};
const http = {
  retryDelayMs: 0,
  fetchFn: async (url: string | URL | Request) => {
    requests.push(String(url));
    const body = responses[String(url)];
    return body ? Response.json(body) : new Response("", { status: 404 });
  },
};

beforeEach(() => {
  db = createTestDb();
  requests = [];
  seedCompanies(db, () => [{ name: "Acme Robotics", careersUrl: "https://job-boards.greenhouse.io/acme" }]);
});

const add = (url: string) => addJobByUrl(db, url, http);

describe("parseJobUrl", () => {
  it.each([
    ["https://job-boards.greenhouse.io/acme/jobs/101", { ats: "greenhouse", slug: "acme", externalId: "101" }],
    ["https://boards.greenhouse.io/embed/job_app?for=acme&token=101", { ats: "greenhouse", slug: "acme", externalId: "101" }],
    ["https://jobs.lever.co/acme/aaaa-1/apply", { ats: "lever", slug: "acme", externalId: "aaaa-1" }],
    ["https://jobs.ashbyhq.com/acme/bbbb-1/application", { ats: "ashby", slug: "acme", externalId: "bbbb-1" }],
    [
      "https://bank.wd3.myworkdayjobs.com/en-US/Careers/job/Toronto-ON/Dev_R1",
      { ats: "workday", tenant: "bank.wd3", site: "Careers", path: "/job/Toronto-ON/Dev_R1", externalId: "bank.wd3/R1" },
    ],
    [
      "https://jobs.smartrecruiters.com/Ubisoft2/744000168247530-development-tester",
      { ats: "smartrecruiters", slug: "Ubisoft2", externalId: "744000168247530" },
    ],
    ["https://apply.workable.com/acme/j/81B46579FE/apply", { ats: "workable", slug: "acme", externalId: "81B46579FE" }],
    ["https://acme.recruitee.com/o/developpeur-web", { ats: "recruitee", slug: "acme", path: "/o/developpeur-web" }],
    ["https://acme.bamboohr.com/careers/533", { ats: "bamboohr", slug: "acme", externalId: "533" }],
    ["https://acme.bamboohr.com/jobs/view.php?id=533", { ats: "bamboohr", slug: "acme", externalId: "533" }],
    ["https://acme.teamtailor.com/jobs/8909987-frontend-developer", { ats: "teamtailor", slug: "acme", externalId: "8909987" }],
  ])("recognizes %s", (url, expected) => expect(parseJobUrl(url)).toEqual(expected));

  it.each([
    "https://www.linkedin.com/jobs/view/123",
    "https://jobs.lever.co/acme",
    "https://evil.example/?u=https://jobs.lever.co/acme/aaaa-1",
    "https://jobs.lever.co.evil.example/acme/aaaa-1",
    "https://www.bamboohr.com/careers/533",
    "https://acme.teamtailor.com/jobs",
    "https://acme.bamboohr.com.evil.example/careers/533",
  ])("doesn't recognize %s", (url) => expect(parseJobUrl(url)).toBeNull());
});

describe("addJobByUrl", () => {
  it("fetches a job from a known site, even if it doesn't match my filters", async () => {
    const added = await add(" https://job-boards.greenhouse.io/acme/jobs/103?utm_source=x ");
    expect(added.result).toBe("added");
    // The name comes from the watchlist.
    expect(getJob(db, added.id)).toMatchObject({ source: "greenhouse", title: "Accountant", company: "Acme Robotics" });
  });

  it("fetches a Workday job", async () => {
    const { id } = await add("https://bank.wd3.myworkdayjobs.com/en-US/Careers/job/Toronto-ON/Software-Developer_R1-1");
    expect(getJob(db, id)).toMatchObject({ source: "workday", company: "Bank", title: "Software Developer" });
  });

  it("doesn't add the same job twice", async () => {
    const first = await add("https://job-boards.greenhouse.io/acme/jobs/101");
    expect(await add("https://boards.greenhouse.io/acme/jobs/101?gh_src=abc")).toEqual({ id: first.id, result: "already saved" });
    expect(await add("https://acme.example/careers?gh_jid=101")).toEqual({ id: first.id, result: "already saved" });
    const other = await add("https://www.linkedin.com/jobs/view/123?trk=a#top");
    expect(await add("https://www.linkedin.com/jobs/view/123")).toEqual({ id: other.id, result: "already saved" });
  });

  it("saves an unknown site as a link, without opening it", async () => {
    const { id, result } = await add("https://www.linkedin.com/jobs/view/123");
    expect(result).toBe("basic");
    expect(requests).toEqual([]);
    expect(getJob(db, id)).toMatchObject({ source: "manual", title: "Untitled job", company: "linkedin.com" });
  });

  it("falls back to the link, and says why, when the job can't be read", async () => {
    expect(await add("https://jobs.ashbyhq.com/acme/bbbb-9")).toMatchObject({
      result: "basic",
      problem: "This job is no longer on the company's board",
    });
    expect(await add("https://jobs.lever.co/acme/x")).toMatchObject({ result: "basic", problem: "api.lever.co: HTTP 404" });
  });

  it.each(["", "not a link", "javascript:alert(1)", "file:///etc/passwd"])("rejects %j", async (url) => {
    await expect(add(url)).rejects.toThrow();
    expect(listJobs(db)).toEqual([]);
  });
});

describe("updateManualJob", () => {
  const details = {
    title: "Full-Stack Developer",
    company: "Acme Robotics Inc.",
    location: "Montréal",
    remote: false,
    description: "You need 3 years of experience.",
  };

  it("saves my details and links the job to a copy from the company board", async () => {
    const board = await add("https://job-boards.greenhouse.io/acme/jobs/101");
    const { id } = await add("https://www.linkedin.com/jobs/view/123");
    updateManualJob(db, id, details);
    expect(getJob(db, id)).toMatchObject({ company: "Acme Robotics Inc.", yearsRequired: 3, duplicateOfId: board.id });
  });

  it("refuses to edit a job that comes from a job site", async () => {
    const { id } = await add("https://job-boards.greenhouse.io/acme/jobs/101");
    expect(() => updateManualJob(db, id, details)).toThrow("Only jobs added by hand");
    expect(getJob(db, id)?.company).toBe("Acme Robotics");
  });
});

describe("markApplied", () => {
  let jobId: number;
  beforeEach(async () => {
    jobId = (await add("https://job-boards.greenhouse.io/acme/jobs/101")).id;
  });

  it("records the application with its date, note and a copy of the posting", () => {
    markApplied(db, jobId, { date: "2026-01-05", note: "Through a referral" });
    expect(db.select().from(applications).all()).toMatchObject([
      {
        jobId,
        mode: "manual",
        status: "applied",
        companyKey: "acme robotics",
        submittedAt: new Date("2026-01-05T12:00:00Z"),
        snapshot: { title: "Full-Stack Developer", descriptionText: expect.stringContaining("R&D") },
      },
    ]);
    expect(getApplication(db, jobId)).toMatchObject({ status: "applied", note: "Through a referral" });
    expect(listJobs(db, { status: "applied" })).toMatchObject([{ id: jobId, applicationStatus: "applied" }]);
    expect(listJobs(db, { status: "new" })).toEqual([]);
  });

  it("blocks a second application, by hand or by JobPilot", () => {
    markApplied(db, jobId, { date: "2026-01-05", note: "" });
    expect(() => markApplied(db, jobId, { date: "2026-01-06", note: "" })).toThrow(AlreadyAppliedError);
    expect(() =>
      db.insert(applications).values({ jobId, companyKey: "acme robotics", status: "submitted" }).run(),
    ).toThrow(/UNIQUE/);
    expect(db.select().from(applicationEvents).all()).toHaveLength(1);
  });

  it("reuses the row of a dry-run", () => {
    db.insert(applications).values({ jobId, companyKey: "acme robotics", status: "dry_run", mode: "auto" }).run();
    markApplied(db, jobId, { date: "2026-01-05", note: "" });
    expect(db.select().from(applications).all()).toMatchObject([{ status: "applied", mode: "manual" }]);
  });

  it("records it on the main job when I mark a copy", async () => {
    const copy = await add("https://www.linkedin.com/jobs/view/123");
    db.update(jobs).set({ duplicateOfId: jobId }).where(eq(jobs.id, copy.id)).run();
    markApplied(db, copy.id, { date: "2026-01-05", note: "" });
    expect(db.select().from(applications).all()).toMatchObject([{ jobId }]);
  });

  it.each(["2999-01-01", "05/01/2026", ""])("rejects the date %j", (date) => {
    expect(() => markApplied(db, jobId, { date, note: "" })).toThrow();
    expect(db.select().from(applications).all()).toEqual([]);
  });
});
