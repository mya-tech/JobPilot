import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { boardSearches, companies, jobs } from "../db/schema";
import { createTestDb } from "../db/test-db";
import bambooJob from "../sources/fixtures/bamboohr-job.json";
import { getFullDescription, readCareerPages } from "./full";
import { getJob } from "./list";
import { isJobPartial } from "./partial";
import { saveJobs } from "./save";

const page = readFileSync(new URL("../sources/fixtures/jobposting.html", import.meta.url), "utf8");
const NOW = new Date("2026-12-20T12:00:00Z");

let db: Db;
let requests: string[];
let pages: Record<string, () => Response>;
const http = {
  retryDelayMs: 0,
  fetchFn: async (url: string | URL | Request) => {
    requests.push(String(url));
    return pages[String(url)]?.() ?? new Response("Not found", { status: 404 });
  },
};

beforeEach(() => {
  db = createTestDb();
  requests = [];
  pages = {};
});

function addAdzunaJob(company: string, title: string, location = "Montréal, QC") {
  return db
    .insert(jobs)
    .values({
      source: "adzuna",
      externalId: `adz-${title}`,
      company,
      companyKey: company.toLowerCase(),
      title,
      location,
      url: "https://www.adzuna.ca/land/ad/1",
      applyUrl: "https://www.adzuna.ca/land/ad/1",
      descriptionText: "A short excerpt…",
      firstSeenAt: NOW,
      fitScore: 60,
      fitDetails: { method: "ai", confidence: "low" } as never,
    })
    .returning()
    .get();
}

describe("full description from a pasted link", () => {
  it("reads a known job board through its API and makes its job the main one", async () => {
    const adzuna = addAdzunaJob("YuJa", "Junior Software Developer", "Toronto, ON");
    pages["https://yuja.bamboohr.com/careers/533/detail"] = () => Response.json(bambooJob);
    const result = await getFullDescription(db, adzuna.id, "https://yuja.bamboohr.com/careers/533?source=aWQ9MTA%3D", http);

    expect(result.via).toBe("board");
    const main = getJob(db, result.jobId)!;
    expect(main).toMatchObject({ source: "bamboohr", company: "YuJa", url: "https://acme.bamboohr.com/careers/533" });
    expect(getJob(db, adzuna.id)?.duplicateOfId).toBe(main.id);
    expect(db.select().from(companies).get()).toMatchObject({ companyKey: "yuja", ats: "bamboohr", slug: "yuja" });
    expect(db.select().from(boardSearches).get()).toMatchObject({ result: "found" });
    // One request: no robots.txt or page for an API.
    expect(requests).toEqual(["https://yuja.bamboohr.com/careers/533/detail"]);
  });

  it("reads any other page's JobPosting data, and a fetch keeps it", async () => {
    const adzuna = addAdzunaJob("Acme", "Développeur Full-Stack");
    pages["https://careers.acme.com/jobs/42"] = () => new Response(page);
    const result = await getFullDescription(db, adzuna.id, "https://careers.acme.com/jobs/42", http);

    expect(result).toEqual({ jobId: adzuna.id, via: "page" });
    const job = db.select().from(jobs).where(eq(jobs.id, adzuna.id)).get()!;
    expect(job).toMatchObject({
      descriptionUrl: "https://careers.acme.com/jobs/42",
      applyUrl: "https://careers.acme.com/jobs/42",
      language: "fr",
      yearsRequired: 2,
    });
    expect(job.descriptionText).toMatch(/^Rejoignez notre équipe/);
    expect(isJobPartial(job)).toBe(false);

    // Adzuna sends the excerpt again: the full description and the employer's link stay.
    db.transaction((tx) =>
      saveJobs(tx, [
        {
          source: "adzuna",
          externalId: adzuna.externalId,
          company: "Acme",
          title: "Développeur Full-Stack",
          location: "Montréal, QC",
          remote: false,
          url: "https://www.adzuna.ca/land/ad/1",
          applyUrl: "https://www.adzuna.ca/land/ad/2",
          descriptionHtml: "",
          descriptionText: "A short excerpt…",
          hiddenText: null,
          postedAt: null,
          language: "en",
          yearsRequired: null,
        },
      ], null),
    );
    expect(db.select().from(jobs).where(eq(jobs.id, adzuna.id)).get()).toMatchObject({
      descriptionText: job.descriptionText,
      applyUrl: "https://careers.acme.com/jobs/42",
    });
  });

  it("says so when the page has no description", async () => {
    const adzuna = addAdzunaJob("Acme", "Developer");
    pages["https://careers.acme.com/jobs/7"] = () => new Response("<html>Apply here</html>");
    await expect(getFullDescription(db, adzuna.id, "https://careers.acme.com/jobs/7", http)).rejects.toThrow(
      /Paste the description instead/,
    );
  });

  it("refuses Adzuna's own link without opening it", async () => {
    const adzuna = addAdzunaJob("Acme", "Developer");
    await expect(getFullDescription(db, adzuna.id, "https://www.adzuna.ca/land/ad/1", http)).rejects.toThrow(
      /employer's own page/,
    );
    expect(requests).toEqual([]);
  });

  it("refuses something that isn't a web address", async () => {
    const adzuna = addAdzunaJob("Acme", "Developer");
    await expect(getFullDescription(db, adzuna.id, "javascript:alert(1)", http)).rejects.toThrow();
  });
});

describe("careers page fallback", () => {
  it("fills an Adzuna excerpt from the careers page of a watchlist company without a job board", async () => {
    db.insert(companies)
      .values({ name: "Acme", companyKey: "acme", ats: "other", careersUrl: "https://careers.acme.com/jobs" })
      .run();
    const adzuna = addAdzunaJob("Acme Inc.", "Développeur Full-Stack");
    db.update(jobs).set({ companyKey: "acme inc" }).where(eq(jobs.id, adzuna.id)).run();
    pages["https://careers.acme.com/jobs"] = () => new Response(page);

    const result = await readCareerPages(db, http, NOW);
    expect(result).toEqual({ read: 1, filled: [adzuna.id], warnings: [] });
    // Its own page isn't there, so the careers page's text is used.
    expect(db.select().from(jobs).where(eq(jobs.id, adzuna.id)).get()?.descriptionUrl).toBe(
      "https://careers.acme.com/jobs",
    );

    // Read at most weekly, unless a new job came.
    requests = [];
    addAdzunaJob("Acme Inc.", "Designer");
    await readCareerPages(db, http, new Date(NOW.getTime() + 3_600_000));
    expect(requests).toEqual([]);
  });

  it("opens the job's own page when the careers page only has a short text", async () => {
    db.insert(companies)
      .values({ name: "Acme", companyKey: "acme", ats: "other", careersUrl: "https://careers.acme.com/jobs" })
      .run();
    const adzuna = addAdzunaJob("Acme", "Développeur Full-Stack");
    pages["https://careers.acme.com/jobs"] = () => new Response(page);
    pages["https://careers.acme.com/jobs/42"] = () => new Response(page);
    await readCareerPages(db, http, NOW);
    expect(db.select().from(jobs).where(eq(jobs.id, adzuna.id)).get()?.descriptionUrl).toBe(
      "https://careers.acme.com/jobs/42",
    );
    // robots.txt is checked before each page (outside tests, it is kept for an hour).
    expect(requests.filter((url) => url.endsWith("robots.txt"))).toHaveLength(2);
  });

  it("leaves companies with a job board to the fetch", async () => {
    db.insert(companies).values({ name: "Acme", companyKey: "acme", ats: "lever", slug: "acme" }).run();
    addAdzunaJob("Acme", "Développeur Full-Stack");
    expect(await readCareerPages(db, http, NOW)).toMatchObject({ read: 0 });
    expect(requests).toEqual([]);
  });
});
