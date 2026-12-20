import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { listCompanies } from "../companies/list";
import { companiesFileSchema, seedCompanies } from "../companies/seed";
import type { Db } from "../db/client";
import { companies, jobs, runs } from "../db/schema";
import { createTestDb } from "../db/test-db";
import { listJobs } from "../jobs/list";
import { saveBoard } from "../jobs/save";
import { DEFAULT_SETTINGS } from "../settings/schema";
import { updateSettings } from "../settings/store";
import companiesJson from "../../../data/companies.json";
import ashbyJson from "../sources/fixtures/ashby.json";
import greenhouseJson from "../sources/fixtures/greenhouse.json";
import leverJson from "../sources/fixtures/lever.json";
import { greenhouse } from "../sources/greenhouse";
import { FetchAlreadyRunningError, getFetchProgress, runFetch } from "./run";

const GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/green/jobs?content=true";
const LEVER = "https://api.lever.co/v0/postings/lev?mode=json";
const ASHBY = "https://api.ashbyhq.com/posting-api/job-board/ash";

let db: Db;
let responses: Record<string, () => Response>;
let requests: string[];

const http = {
  retryDelayMs: 0,
  fetchFn: async (url: string | URL | Request) => {
    requests.push(String(url));
    const respond = responses[String(url)];
    if (!respond) throw new Error(`Unexpected request: ${url}`);
    return respond();
  },
};

beforeEach(() => {
  db = createTestDb();
  requests = [];
  responses = {
    [GREENHOUSE]: () => Response.json(greenhouseJson),
    [LEVER]: () => Response.json(leverJson),
    [ASHBY]: () => Response.json(ashbyJson),
  };
  seedCompanies(db, () => [
    { name: "Green", careersUrl: "https://job-boards.greenhouse.io/green" },
    { name: "Lev", careersUrl: "https://jobs.lever.co/lev" },
    { name: "Ash", careersUrl: "https://jobs.ashbyhq.com/ash" },
    { name: "Bank", careersUrl: "https://bank.wd3.myworkdayjobs.com/en-US/Careers", boost: 1.2 },
  ]);
});

const company = (name: string) => listCompanies(db).find((c) => c.name === name)!;
const job = (externalId: string) => db.select().from(jobs).where(eq(jobs.externalId, externalId)).get()!;

describe("watchlist", () => {
  it("detects each ATS and marks the ones without an adapter", () => {
    expect(company("Green")).toMatchObject({ ats: "greenhouse", slug: "green", status: "not fetched yet" });
    expect(company("Bank")).toMatchObject({
      ats: "workday",
      tenant: "bank.wd3",
      site: "Careers",
      boost: 1.2,
      status: "adapter pending",
    });
  });

  it("is only seeded once", () => {
    expect(seedCompanies(db, () => [{ name: "New", careersUrl: "https://jobs.lever.co/new" }])).toBe(0);
    expect(listCompanies(db)).toHaveLength(4);
  });

  it("data/companies.json is valid and has no company twice", () => {
    const fresh = createTestDb();
    expect(seedCompanies(fresh, () => companiesJson)).toBe(companiesFileSchema.parse(companiesJson).length);
    expect(listCompanies(fresh).every((c) => c.ats)).toBe(true);
  });

  it("looks for the ATS on the careers page, once, when the URL doesn't tell", async () => {
    const page = "https://mystery.example/careers";
    db.insert(companies).values({ name: "Mystery", companyKey: "mystery", careersUrl: page }).run();
    responses[page] = () => new Response('<a href="https://jobs.lever.co/lev">Jobs</a>');
    await runFetch(db, http);
    await runFetch(db, http);
    expect(company("Mystery")).toMatchObject({ ats: "lever", slug: "lev" });
    expect(requests.filter((url) => url === page)).toHaveLength(1);
  });
});

describe("runFetch", () => {
  it("saves matching jobs from every board and logs the run", async () => {
    const stats = await runFetch(db, http);
    expect(stats).toEqual({ total: 3, done: 3, new: 4, updated: 0, closed: 0, errors: 0 });
    expect(listJobs(db).map((j) => j.title).sort()).toEqual([
      "Backend Engineer",
      "Développeur web (télétravail)",
      "Full-Stack Developer",
      "Junior Software Engineer",
    ]);
    expect(db.select().from(runs).all()).toMatchObject([{ kind: "fetch", status: "ok", stats }]);
    expect(getFetchProgress(db)).toBeNull();
    expect(company("Green").status).toBe("ok");
    expect(company("Bank").status).toBe("adapter pending");
  });

  it("updates a known job without touching when it was first seen or my status", async () => {
    await runFetch(db, http);
    const firstSeenAt = new Date("2026-01-01T00:00:00Z");
    db.update(jobs).set({ firstSeenAt, status: "shortlisted" }).where(eq(jobs.externalId, "101")).run();
    const changed = structuredClone(greenhouseJson);
    // No longer matches the title filter, but a job I already know stays up to date.
    changed.jobs[0]!.title = "Platform Wizard";
    responses[GREENHOUSE] = () => Response.json(changed);

    expect(await runFetch(db, http)).toMatchObject({ new: 0, updated: 1, closed: 0 });
    expect(job("101")).toMatchObject({ title: "Platform Wizard", firstSeenAt, status: "shortlisted" });
  });

  it("closes a job that disappears, and reopens it if it comes back", async () => {
    await runFetch(db, http);
    responses[GREENHOUSE] = () => Response.json({ jobs: greenhouseJson.jobs.slice(1) });
    expect(await runFetch(db, http)).toMatchObject({ closed: 1 });
    expect(job("101").closedAt).toBeInstanceOf(Date);
    expect(listJobs(db, { closed: true }).map((j) => j.title)).toEqual(["Full-Stack Developer"]);
    expect(await runFetch(db, http)).toMatchObject({ closed: 0 });

    responses[GREENHOUSE] = () => Response.json(greenhouseJson);
    expect(await runFetch(db, http)).toMatchObject({ new: 0, updated: 1 });
    expect(job("101").closedAt).toBeNull();
  });

  it("doesn't close jobs because a filter changed", async () => {
    await runFetch(db, http);
    updateSettings(db, { filters: { titles: ["nothing like this"] } }, "ui");
    expect(await runFetch(db, http)).toMatchObject({ closed: 0 });
    expect(listJobs(db)).toHaveLength(4);
  });

  it("keeps going when one company fails, and keeps that company's jobs open", async () => {
    await runFetch(db, http);
    responses[LEVER] = () => new Response("", { status: 404 });
    expect(await runFetch(db, http)).toMatchObject({ done: 3, errors: 1, closed: 0 });
    expect(company("Lev")).toMatchObject({ status: "error", lastError: "api.lever.co: HTTP 404" });
    expect(company("Ash").status).toBe("ok");

    responses[LEVER] = () => Response.json(leverJson);
    await runFetch(db, http);
    expect(company("Lev")).toMatchObject({ status: "ok", lastError: null });
  });

  it("reports a board whose format changed", async () => {
    responses[ASHBY] = () => Response.json({ jobs: [{ id: 5 }] });
    expect(await runFetch(db, http)).toMatchObject({ errors: 1 });
    expect(company("Ash").lastError).toMatch(/Unexpected data from the board: jobs\[0\]\.id/);
  });

  it("retries once on a server error, but not on a 404", async () => {
    let calls = 0;
    responses[LEVER] = () => (++calls === 1 ? new Response("", { status: 503 }) : Response.json(leverJson));
    responses[ASHBY] = () => new Response("", { status: 404 });
    expect(await runFetch(db, http)).toMatchObject({ errors: 1 });
    expect(requests.filter((url) => url === LEVER)).toHaveLength(2);
    expect(requests.filter((url) => url === ASHBY)).toHaveLength(1);
  });

  it("marks the run as failed when every company fails", async () => {
    responses = {};
    expect(await runFetch(db, http)).toMatchObject({ errors: 3 });
    expect(db.select().from(runs).get()).toMatchObject({ status: "failed" });
  });

  it("never runs more than 3 requests at once", async () => {
    for (let i = 0; i < 10; i++) {
      db.insert(companies).values({ name: `C${i}`, companyKey: `c${i}`, ats: "lever", slug: "lev" }).run();
    }
    let active = 0;
    let most = 0;
    const fetchFn = async (url: string | URL | Request) => {
      most = Math.max(most, ++active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
      // Empty boards, so the ids don't clash between companies.
      return Response.json(String(url).includes("lever") ? [] : { jobs: [] });
    };
    expect(await runFetch(db, { fetchFn })).toMatchObject({ done: 13, errors: 0 });
    expect(most).toBe(3);
  });

  it("refuses to start twice, but recovers from an interrupted run", async () => {
    const first = runFetch(db, http);
    expect(getFetchProgress(db)).toEqual({ done: 0, total: 3 });
    await expect(runFetch(db, http)).rejects.toThrow(FetchAlreadyRunningError);
    await first;

    db.insert(runs)
      .values({ kind: "fetch", status: "running", startedAt: new Date(Date.now() - 60 * 60_000) })
      .run();
    expect(await runFetch(db, http)).toMatchObject({ done: 3 });
    expect(db.select().from(runs).all().map((r) => r.status)).toEqual(["ok", "failed", "ok"]);
  });
});

describe("duplicates", () => {
  it("links the same job from another source to the first one, and lists it once", () => {
    const board = greenhouse.parse(greenhouseJson, { company: "Acme Inc.", slug: "acme" });
    const { filters } = DEFAULT_SETTINGS;
    saveBoard(db, { company: "Acme Inc.", source: "greenhouse" }, board, filters);
    const copy = { ...board[0]!, source: "adzuna" as const, externalId: "z1", company: "Acme", location: "Toronto" };
    const other = { ...copy, externalId: "z2", title: "Senior Full-Stack Developer" };
    saveBoard(db, { company: "Acme", source: "adzuna" }, [copy, other], filters);

    expect(job("z1").duplicateOfId).toBe(job("101").id);
    expect(job("z2").duplicateOfId).toBeNull();
    expect(listJobs(db).map((j) => j.title).sort()).toEqual([
      "Développeur web (télétravail)",
      "Full-Stack Developer",
      "Senior Full-Stack Developer",
    ]);
  });
});

it("searches without caring about accents or case", async () => {
  await runFetch(db, http);
  expect(listJobs(db, { search: "MONTREAL full stack" }).map((j) => j.title)).toEqual(["Full-Stack Developer"]);
  expect(listJobs(db, { remote: true })).toHaveLength(2);
  expect(listJobs(db, { status: "skipped" })).toEqual([]);
});
