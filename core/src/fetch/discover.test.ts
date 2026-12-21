import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { boardSearches, companies, jobs } from "../db/schema";
import { createTestDb } from "../db/test-db";
import { getJob, listJobs } from "../jobs/list";
import { DEFAULT_SETTINGS } from "../settings/schema";
import greenhouseJson from "../sources/fixtures/greenhouse.json";
import bambooJob from "../sources/fixtures/bamboohr-job.json";
import bambooList from "../sources/fixtures/bamboohr-list.json";
import leverJson from "../sources/fixtures/lever.json";
import { discoverBoards, getSlugCandidates, removeDiscoveredCompany, RETRY_NOT_FOUND_AFTER_MS } from "./discover";

const NOW = new Date("2026-12-20T12:00:00Z");
const filters = DEFAULT_SETTINGS.filters;
const greenhouse = (slug: string) => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
const lever = (slug: string) => `https://api.lever.co/v0/postings/${slug}?mode=json`;

let db: Db;
let requests: string[];
/** Boards that exist. Any other URL is a 404, like the real APIs for an unknown name. */
let boards: Record<string, unknown>;
const http = {
  retryDelayMs: 0,
  fetchFn: async (url: string | URL | Request) => {
    requests.push(String(url));
    const board = boards[String(url)];
    return board ? Response.json(board) : new Response("Not found", { status: 404 });
  },
};

beforeEach(() => {
  db = createTestDb();
  requests = [];
  boards = {};
});

let count = 0;
function addAdzunaJob(company: string, title: string, location = "Toronto, Ontario"): number {
  return db
    .insert(jobs)
    .values({
      source: "adzuna",
      externalId: `adz-${count++}`,
      company,
      companyKey: company.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/ (inc|corp)$/, ""),
      title,
      location,
      url: "https://www.adzuna.ca/land/ad/1",
      descriptionText: "A short excerpt of the posting…",
      firstSeenAt: NOW,
    })
    .returning()
    .get().id;
}
const discover = (now = NOW) => discoverBoards(db, filters, http, now);
const search = (key: string) => db.select().from(boardSearches).where(eq(boardSearches.companyKey, key)).get();

describe("slug candidates", () => {
  it.each([
    ["Viv Technologies Inc.", ["vivtechnologies", "viv-technologies", "viv"]],
    ["Lev", ["lev"]],
    ["Canadian Imperial Bank of Commerce", ["canadianimperialbankofcommerce", "canadian-imperial-bank-of-commerce", "cibc"]],
    ["Gigi", ["gigi"]],
    ["XTM International", ["xtminternational", "xtm-international", "xtm"]],
  ])("guesses %s → %j", (name, slugs) => expect(getSlugCandidates(name)).toEqual(slugs));
});

describe("board discovery", () => {
  it("finds the company's board, uses its job, and adds it to the watchlist", async () => {
    const adzuna = addAdzunaJob("Lev", "Junior Software Engineer");
    boards[lever("lev")] = leverJson;
    const result = await discover();

    expect(result).toMatchObject({ searched: 1, discovered: ["Lev"] });
    // Every job site at once for the name, and nothing more once one board matched.
    expect(requests).toHaveLength(8);
    expect(requests).toContain(lever("lev"));
    const company = db.select().from(companies).where(eq(companies.companyKey, "lev")).get();
    expect(company).toMatchObject({ ats: "lever", slug: "lev", boost: 1, discoveredAt: NOW });

    // The board's job is the main one now, with the full description and the real link.
    const board = db.select().from(jobs).where(eq(jobs.source, "lever")).all();
    expect(board.map((job) => job.title)).toEqual(["Junior Software Engineer"]); // the manager job fails the filters
    expect(getJob(db, adzuna)?.duplicateOfId).toBe(board[0]?.id);
    expect(board[0]?.url).toContain("jobs.lever.co");
    expect(listJobs(db).map((job) => job.source)).toEqual(["lever"]);
    expect(result.newIds).toEqual([board[0]?.id]);
    expect(search("lev")).toMatchObject({ result: "found", foundKey: "lev" });

    // On the watchlist now, so it isn't searched again.
    requests = [];
    expect(await discover()).toMatchObject({ searched: 0 });
    expect(requests).toEqual([]);
  });

  it("ignores a board with the same name that doesn't have the job", async () => {
    addAdzunaJob("Green", "Data Analyst");
    boards[greenhouse("green")] = greenhouseJson;
    expect(await discover()).toMatchObject({ searched: 1, discovered: [] });
    expect(db.select().from(companies).all()).toEqual([]);
    expect(db.select().from(jobs).where(eq(jobs.source, "greenhouse")).all()).toEqual([]);
    expect(search("green")).toMatchObject({ result: "not_found" });
  });

  it("remembers a company without a board, and tries again after 30 days", async () => {
    addAdzunaJob("Viv Technologies Inc.", "Full Stack JavaScript Developer");
    await discover();
    expect(requests).toHaveLength(24); // 3 names × 8 job sites
    requests = [];
    await discover(new Date(NOW.getTime() + 29 * 24 * 3_600_000));
    expect(requests).toEqual([]);
    await discover(new Date(NOW.getTime() + RETRY_NOT_FOUND_AFTER_MS + 3_600_000));
    expect(requests).toHaveLength(24);
  });

  it("matches a long name to a watchlist company by its initials, without any request", async () => {
    db.insert(companies).values({ name: "CIBC", companyKey: "cibc", ats: "workday", tenant: "cibc.wd3", site: "search" }).run();
    const board = db
      .insert(jobs)
      .values({
        source: "workday",
        externalId: "cibc.wd3/R1",
        company: "CIBC",
        companyKey: "cibc",
        title: "Java Application Developer",
        location: "Toronto, ON",
        url: "https://cibc.wd3.myworkdayjobs.com/search/job/R1",
        descriptionText: "The full description.",
      })
      .returning()
      .get().id;
    const adzuna = addAdzunaJob("Canadian Imperial Bank of Commerce", "Java Application Developer");
    await discover();
    expect(requests).toEqual([]);
    expect(getJob(db, adzuna)).toMatchObject({ duplicateOfId: board, companyKey: "cibc" });
  });

  it("never opens Adzuna's redirect links", async () => {
    addAdzunaJob("Lev", "Junior Software Engineer");
    await discover();
    expect(requests.some((url) => url.includes("adzuna"))).toBe(false);
  });

  it("lets me remove a discovered company for good", async () => {
    addAdzunaJob("Lev", "Junior Software Engineer");
    boards[lever("lev")] = leverJson;
    await discover();
    const company = db.select().from(companies).where(eq(companies.companyKey, "lev")).get()!;
    removeDiscoveredCompany(db, company.id);
    expect(db.select().from(companies).all()).toEqual([]);
    expect(search("lev")?.result).toBe("removed");
    // A new Adzuna job from it doesn't bring it back.
    addAdzunaJob("Lev", "Junior Software Engineer II");
    requests = [];
    await discover(new Date(NOW.getTime() + 2 * RETRY_NOT_FOUND_AFTER_MS));
    expect(requests).toEqual([]);
  });

  it("finds a board whose list has no descriptions, and loads only the jobs it needs", async () => {
    const adzuna = addAdzunaJob("Acme", "Junior Software Developer");
    boards["https://acme.bamboohr.com/careers/list"] = bambooList;
    boards["https://acme.bamboohr.com/careers/533/detail"] = bambooJob;
    expect(await discover()).toMatchObject({ discovered: ["Acme"] });

    expect(db.select().from(companies).get()).toMatchObject({
      ats: "bamboohr",
      slug: "acme",
      careersUrl: "https://acme.bamboohr.com/careers",
    });
    const main = db.select().from(jobs).where(eq(jobs.source, "bamboohr")).get()!;
    expect(getJob(db, adzuna)?.duplicateOfId).toBe(main.id);
    expect(main.descriptionText).toContain("We build video tools.");
    // The account executive job is never loaded.
    expect(requests.filter((url) => url.includes("/detail"))).toEqual(["https://acme.bamboohr.com/careers/533/detail"]);
  });

  it("searches at most the maximum number of companies per fetch, the rest next time", async () => {
    for (const name of ["Alpha", "Beta", "Gamma"]) addAdzunaJob(name, "Developer");
    expect(await discoverBoards(db, filters, http, NOW, 2)).toMatchObject({ searched: 2 });
    expect(await discoverBoards(db, filters, http, NOW, 2)).toMatchObject({ searched: 1 });
    expect(await discoverBoards(db, filters, http, NOW, 0)).toMatchObject({ searched: 0 });
  });

  it("only removes discovered companies", () => {
    const { id } = db.insert(companies).values({ name: "Mine", companyKey: "mine" }).returning().get();
    expect(() => removeDiscoveredCompany(db, id)).toThrow("Only discovered companies");
  });
});

describe("matching across sources", () => {
  const board = (titles: string[]) =>
    titles.map((text, i) => ({
      id: `e-${i}`,
      text,
      hostedUrl: `https://jobs.lever.co/emb/e-${i}`,
      applyUrl: `https://jobs.lever.co/emb/e-${i}/apply`,
      createdAt: NOW.getTime(),
      categories: { location: "Toronto, ON", commitment: "Full-time" },
      workplaceType: "hybrid",
      descriptionPlain: "The full description. ".repeat(50),
      description: `<p>${"The full description. ".repeat(50)}</p>`,
      lists: [],
      additionalPlain: "",
      additional: "",
    }));

  it("links a title with extra words to the one board job it contains", async () => {
    const adzuna = addAdzunaJob("Emb", "Software Engineer II - NodeJs");
    boards[lever("emb")] = board(["Software Engineer II", "Senior Software Engineer", "Engineering Manager"]);
    expect(await discover()).toMatchObject({ discovered: ["Emb"] });
    const main = db.select().from(jobs).where(eq(jobs.title, "Software Engineer II")).get()!;
    expect(getJob(db, adzuna)?.duplicateOfId).toBe(main.id);
    expect(main.descriptionText).toContain("The full description.");
  });

  it("doesn't guess when two board jobs could be the one", async () => {
    addAdzunaJob("Emb", "Software Engineer");
    boards[lever("emb")] = board(["Software Engineer, Payments", "Software Engineer, Data"]);
    expect(await discover()).toMatchObject({ discovered: [] });
    expect(search("emb")?.result).toBe("not_found");
  });

  it("keeps different levels and cities apart", async () => {
    addAdzunaJob("Emb", "Senior Software Engineer II");
    addAdzunaJob("Emb", "Software Engineer II", "Vancouver, BC");
    boards[lever("emb")] = board(["Software Engineer II"]);
    expect(await discover()).toMatchObject({ discovered: [] });
  });
});
