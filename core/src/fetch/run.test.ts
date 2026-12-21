import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AlreadyAppliedError, getApplication, markApplied } from "../applications/manual";
import { listCompanies } from "../companies/list";
import { companiesFileSchema, seedCompanies } from "../companies/seed";
import type { Db } from "../db/client";
import { companies, jobs, runs } from "../db/schema";
import { createTestDb } from "../db/test-db";
import { listJobs } from "../jobs/list";
import { saveJobs } from "../jobs/save";
import { DEFAULT_SETTINGS } from "../settings/schema";
import { updateSettings } from "../settings/store";
import companiesJson from "../../../data/companies.json";
import ashbyJson from "../sources/fixtures/ashby.json";
import greenhouseJson from "../sources/fixtures/greenhouse.json";
import leverJson from "../sources/fixtures/lever.json";
import { greenhouse } from "../sources/greenhouse";
import type { AdzunaKeys } from "../sources/adzuna";
import adzunaJson from "../sources/fixtures/adzuna.json";
import { getRunProgress, RunAlreadyRunningError } from "../runs";
import { countAdzunaCalls, getFetchWarnings, runFetch } from "./run";

const GREENHOUSE = "https://boards-api.greenhouse.io/v1/boards/green/jobs?content=true";
const LEVER = "https://api.lever.co/v0/postings/lev?mode=json";
const ASHBY = "https://api.ashbyhq.com/posting-api/job-board/ash";

const NO_ADZUNA = expect.stringContaining("Adzuna was skipped");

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

/** Fixture dates don't move, so neither does the clock. Only Date is faked. */
const NOW = new Date("2026-12-20T12:00:00Z");
afterEach(() => vi.useRealTimers());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  db = createTestDb();
  // The Ashby fixture is from August.
  updateSettings(db, { filters: { maxJobAgeDays: 365 } }, "ui");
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
    { name: "Bank", careersUrl: "https://bank.example/careers", boost: 1.2, ats: "other" },
  ]);
});

// null: without Adzuna, whatever is in my own .env.local.
const fetchAll = (keys: AdzunaKeys | null = null) => runFetch(db, http, keys);
const company = (name: string) => listCompanies(db).find((c) => c.name === name)!;
const job = (externalId: string) => db.select().from(jobs).where(eq(jobs.externalId, externalId)).get()!;

describe("watchlist", () => {
  it("detects each ATS and marks the ones without an adapter", () => {
    expect(company("Green")).toMatchObject({ ats: "greenhouse", slug: "green", status: "not fetched yet" });
    expect(company("Bank")).toMatchObject({
      ats: "other",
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
    await fetchAll();
    await fetchAll();
    expect(company("Mystery")).toMatchObject({ ats: "lever", slug: "lev" });
    expect(requests.filter((url) => url === page)).toHaveLength(1);
  });
});

describe("runFetch", () => {
  it("saves matching jobs from every board and logs the run", async () => {
    const stats = await fetchAll();
    expect(stats).toEqual({
      total: 3,
      done: 3,
      new: 4,
      updated: 0,
      closed: 0,
      newJobIds: expect.any(Array),
      rescoreJobIds: [],
      newBySource: { greenhouse: 2, lever: 1, ashby: 1 },
      discovered: [],
      fromCareerPages: 0,
      tooOld: 0,
      errors: 0,
      adzunaCalls: 0,
      warnings: [NO_ADZUNA],
    });
    expect(stats.newJobIds.sort()).toEqual(listJobs(db).map((j) => j.id).sort());
    expect(listJobs(db).map((j) => j.title).sort()).toEqual([
      "Backend Engineer",
      "Développeur web (télétravail)",
      "Full-Stack Developer",
      "Junior Software Engineer",
    ]);
    expect(db.select().from(runs).all()).toMatchObject([{ kind: "fetch", status: "ok", stats }]);
    expect(getFetchWarnings(db)).toEqual([NO_ADZUNA]);
    expect(getRunProgress(db, "fetch")).toBeNull();
    expect(company("Green").status).toBe("ok");
    expect(company("Bank").status).toBe("adapter pending");
  });

  it("saves jobs older than the maximum age as too old, and doesn't count them as new", async () => {
    updateSettings(db, { filters: { maxJobAgeDays: 30 } }, "ui");
    const stats = await fetchAll();
    expect(stats).toMatchObject({ new: 3, tooOld: 0 });
    const ashby = db.select().from(jobs).where(eq(jobs.source, "ashby")).all();
    expect(ashby.map((job) => job.status)).toEqual(["too_old"]);
    expect(stats.newJobIds).not.toContain(ashby[0]?.id);
    // Seen again: still too old, and still not new.
    expect(await fetchAll()).toMatchObject({ new: 0, newJobIds: [] });
  });

  it("updates a known job without touching when it was first seen or my status", async () => {
    await fetchAll();
    const firstSeenAt = new Date("2026-01-01T00:00:00Z");
    db.update(jobs).set({ firstSeenAt, status: "shortlisted" }).where(eq(jobs.externalId, "101")).run();
    const changed = structuredClone(greenhouseJson);
    // No longer matches the title filter, but a job I already know stays up to date.
    changed.jobs[0]!.title = "Platform Wizard";
    responses[GREENHOUSE] = () => Response.json(changed);

    expect(await fetchAll()).toMatchObject({ new: 0, updated: 1, closed: 0 });
    expect(job("101")).toMatchObject({ title: "Platform Wizard", firstSeenAt, status: "shortlisted" });
  });

  it("closes a job that disappears, and reopens it if it comes back", async () => {
    await fetchAll();
    responses[GREENHOUSE] = () => Response.json({ jobs: greenhouseJson.jobs.slice(1) });
    expect(await fetchAll()).toMatchObject({ closed: 1 });
    expect(job("101").closedAt).toBeInstanceOf(Date);
    expect(listJobs(db, { closed: true }).map((j) => j.title)).toEqual(["Full-Stack Developer"]);
    expect(await fetchAll()).toMatchObject({ closed: 0 });

    responses[GREENHOUSE] = () => Response.json(greenhouseJson);
    expect(await fetchAll()).toMatchObject({ new: 0, updated: 1 });
    expect(job("101").closedAt).toBeNull();
  });

  it("doesn't close jobs because a filter changed", async () => {
    await fetchAll();
    updateSettings(db, { filters: { titles: ["nothing like this"] } }, "ui");
    expect(await fetchAll()).toMatchObject({ closed: 0 });
    expect(listJobs(db)).toHaveLength(4);
  });

  it("keeps going when one company fails, and keeps that company's jobs open", async () => {
    await fetchAll();
    responses[LEVER] = () => new Response("", { status: 404 });
    expect(await fetchAll()).toMatchObject({ done: 3, errors: 1, closed: 0 });
    expect(company("Lev")).toMatchObject({ status: "error", lastError: "api.lever.co: HTTP 404" });
    expect(company("Ash").status).toBe("ok");

    responses[LEVER] = () => Response.json(leverJson);
    await fetchAll();
    expect(company("Lev")).toMatchObject({ status: "ok", lastError: null });
  });

  it("reports a board whose format changed", async () => {
    responses[ASHBY] = () => Response.json({ jobs: [{ id: 5 }] });
    expect(await fetchAll()).toMatchObject({ errors: 1 });
    expect(company("Ash").lastError).toMatch(/Unexpected data from the board: jobs\[0\]\.id/);
  });

  it("retries once on a server error, but not on a 404", async () => {
    let calls = 0;
    responses[LEVER] = () => (++calls === 1 ? new Response("", { status: 503 }) : Response.json(leverJson));
    responses[ASHBY] = () => new Response("", { status: 404 });
    expect(await fetchAll()).toMatchObject({ errors: 1 });
    expect(requests.filter((url) => url === LEVER)).toHaveLength(2);
    expect(requests.filter((url) => url === ASHBY)).toHaveLength(1);
  });

  it("marks the run as failed when every company fails", async () => {
    responses = {};
    expect(await fetchAll()).toMatchObject({ errors: 3 });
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
    expect(await runFetch(db, { fetchFn }, null)).toMatchObject({ done: 13, errors: 0 });
    expect(most).toBe(3);
  });

  it("refuses to start twice, but recovers from an interrupted run", async () => {
    const first = fetchAll();
    expect(getRunProgress(db, "fetch")).toEqual({ done: 0, total: 3 });
    await expect(fetchAll()).rejects.toThrow(RunAlreadyRunningError);
    await first;

    db.insert(runs)
      .values({ kind: "fetch", status: "running", startedAt: new Date(Date.now() - 60 * 60_000) })
      .run();
    expect(await fetchAll()).toMatchObject({ done: 3 });
    expect(db.select().from(runs).all().map((r) => r.status)).toEqual(["ok", "failed", "ok"]);
  });
});

describe("Adzuna", () => {
  const keys = { appId: "id", appKey: "secret-key" };
  const withAdzuna = (respond: () => Response) => {
    const original = http.fetchFn;
    return runFetch(
      db,
      { ...http, fetchFn: (url) => (String(url).includes("adzuna") ? Promise.resolve(respond()) : original(url)) },
      keys,
    );
  };

  it("links its copy of a job to the company board, and lists the job once", async () => {
    expect(await withAdzuna(() => Response.json(adzunaJson))).toMatchObject({ total: 4, done: 4, errors: 0, warnings: [] });
    const main = job("101");
    expect(job("5001")).toMatchObject({ source: "adzuna", company: "Green Inc.", duplicateOfId: main.id });
    expect(listJobs(db).filter((j) => j.title === "Full-Stack Developer").map((j) => j.id)).toEqual([main.id]);
  });

  it("doesn't close a job that is missing from the next search", async () => {
    await withAdzuna(() => Response.json(adzunaJson));
    expect(await withAdzuna(() => Response.json({ count: 0, results: [] }))).toMatchObject({ closed: 0 });
    expect(job("5002").closedAt).toBeNull();
  });

  it("warns about refused keys without showing them, and keeps the other jobs", async () => {
    const stats = await withAdzuna(() => new Response("", { status: 401 }));
    expect(stats).toMatchObject({ new: 4, errors: 0, adzunaCalls: 1 });
    expect(stats.warnings).toEqual([expect.stringMatching(/Adzuna was stopped for this run.*ADZUNA_APP_ID/)]);
    expect(JSON.stringify(db.select().from(runs).all())).not.toContain("secret-key");
  });

  it("counts calls over all runs and respects the setting", async () => {
    updateSettings(db, { sources: { adzunaMaxCallsPerRun: 2 } }, "ui");
    const many = () => Response.json({ ...adzunaJson, count: 100_000 });
    expect(await withAdzuna(many)).toMatchObject({ adzunaCalls: 2 });
    expect(await withAdzuna(many)).toMatchObject({ adzunaCalls: 2 });
    // Runs from before the counter existed have no number.
    db.insert(runs).values({ kind: "fetch", status: "ok", startedAt: new Date(), stats: { new: 1 } }).run();
    expect(countAdzunaCalls(db)).toBe(4);
  });

  it("makes no call, and gives no warning, when it's turned off", async () => {
    updateSettings(db, { sources: { adzunaEnabled: false } }, "ui");
    expect(await withAdzuna(() => Response.json(adzunaJson))).toMatchObject({ total: 3, adzunaCalls: 0, warnings: [] });
    expect(countAdzunaCalls(db)).toBe(0);
  });
});

describe("a site with a CAPTCHA", () => {
  it("is marked as blocked, without a retry, and left alone for a day", async () => {
    responses[LEVER] = () => new Response("", { status: 429, headers: { "cf-mitigated": "challenge" } });
    expect(await fetchAll()).toMatchObject({ errors: 0, warnings: [expect.stringContaining("Lev is blocked"), NO_ADZUNA] });
    expect(company("Lev")).toMatchObject({ status: "blocked", lastError: "api.lever.co asks for a CAPTCHA" });
    await fetchAll();
    expect(requests.filter((url) => url === LEVER)).toHaveLength(1);

    db.update(companies).set({ blockedAt: new Date(Date.now() - 25 * 60 * 60_000) }).where(eq(companies.name, "Lev")).run();
    responses[LEVER] = () => Response.json(leverJson);
    await fetchAll();
    expect(company("Lev")).toMatchObject({ status: "ok", blockedAt: null });
  });
});

describe("duplicates across sources", () => {
  const { filters } = DEFAULT_SETTINGS;
  const [original] = greenhouse.parse(greenhouseJson, { company: "Acme Inc.", slug: "acme" });
  const fromBoard = original!;
  const copy = { ...fromBoard, source: "adzuna" as const, externalId: "z1", company: "Acme", location: "Toronto, Ontario, Canada" };
  const save = (found: typeof fromBoard) => db.transaction((tx) => saveJobs(tx, [found], filters));

  it("keeps the company board as the main job, whichever came first", () => {
    save(copy);
    save({ ...copy, externalId: "z2", title: "Web Developer" });
    save(fromBoard);
    expect(job("z1").duplicateOfId).toBe(job("101").id);
    expect(job("101").duplicateOfId).toBeNull();
    expect(job("z2").duplicateOfId).toBeNull();
  });

  it("moves my status and application to the main job, so I can't apply twice", () => {
    save(copy);
    db.update(jobs).set({ status: "shortlisted" }).run();
    markApplied(db, job("z1").id, { date: "2026-01-05", note: "" });
    save(fromBoard);
    expect(job("101").status).toBe("shortlisted");
    expect(getApplication(db, job("101").id)).toMatchObject({ status: "applied" });
    for (const id of ["101", "z1"]) {
      expect(() => markApplied(db, job(id).id, { date: "2026-01-06", note: "" })).toThrow(AlreadyAppliedError);
    }
  });
});

it("searches without caring about accents or case", async () => {
  await fetchAll();
  expect(listJobs(db, { search: "MONTREAL full stack" }).map((j) => j.title)).toEqual(["Full-Stack Developer"]);
  expect(listJobs(db, { remote: true })).toHaveLength(2);
  expect(listJobs(db, { status: "skipped" })).toEqual([]);
});
