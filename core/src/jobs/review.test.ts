import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { getApplication, markApplied, NothingToUndoError, undoApplied } from "../applications/manual";
import type { Db } from "../db/client";
import { applicationEvents, applications, changeLog, jobs } from "../db/schema";
import { createTestDb } from "../db/test-db";
import { updateSettings } from "../settings/store";
import { getJob, listJobs } from "./list";
import { previewFilters, reapplyFilters, reviewJob, skipOldJobs } from "./review";

let db: Db;
beforeEach(() => {
  db = createTestDb();
});

let count = 0;
function addJob(title: string, values: Partial<typeof jobs.$inferInsert> = {}): number {
  const row = { source: "lever" as const, externalId: `x${count++}`, company: "Acme", companyKey: "acme" };
  return db
    .insert(jobs)
    .values({ ...row, title, location: "Toronto", url: "https://example.com", descriptionText: "Text", ...values })
    .returning()
    .get().id;
}
const status = (id: number) => getJob(db, id)?.status;
const excludeKeywords = (words: string[]) =>
  updateSettings(db, { filters: { excludeKeywords: words } }, "ui");
const log = (action: string) => db.select().from(changeLog).where(eq(changeLog.action, action)).all();

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 3_600_000);

describe("re-apply filters", () => {
  it("previews without changing anything, then skips and logs", () => {
    const senior = addJob("Senior Software Engineer");
    const junior = addJob("Software Engineer");
    expect(previewFilters(db).skip.map((job) => job.id)).toEqual([senior]);
    expect(status(senior)).toBe("new");

    expect(reapplyFilters(db, "ui")).toEqual({ skipped: 1, tooOld: 0, restored: 0 });
    expect([status(senior), status(junior)]).toEqual(["filtered", "new"]);
    expect(log("reapply_filters")[0]?.after).toMatchObject({ skipped: [senior], restored: [] });
    expect(listJobs(db).map((job) => job.id)).toEqual([junior]);
    expect(listJobs(db, { status: "filtered" }).map((job) => job.id)).toEqual([senior]);

    // Nothing left to do, so nothing to log.
    expect(reapplyFilters(db, "ui")).toEqual({ skipped: 0, tooOld: 0, restored: 0 });
    expect(log("reapply_filters")).toHaveLength(1);
  });

  it("brings jobs back when the filters are loosened, but not the ones I skipped", () => {
    const byFilter = addJob("Senior Software Engineer");
    const byMe = addJob("Senior Software Developer", { status: "skipped" });
    reapplyFilters(db, "ui");
    excludeKeywords([]);
    expect(reapplyFilters(db, "ui")).toEqual({ skipped: 0, tooOld: 0, restored: 1 });
    expect([status(byFilter), status(byMe)]).toEqual(["new", "skipped"]);
  });

  it("never touches jobs with an application, shortlisted jobs, or jobs I added", () => {
    const applied = addJob("Senior Software Engineer");
    markApplied(db, applied, { date: "2026-01-05", note: "" });
    const draft = addJob("Senior Software Engineer");
    db.insert(applications).values({ jobId: draft, companyKey: "acme", status: "prepared" }).run();
    addJob("Senior Software Engineer", { status: "shortlisted" });
    addJob("Senior Software Engineer", { addedByMe: true });
    addJob("Senior Software Engineer", { source: "manual" });
    addJob("Software Engineer", { status: "shortlisted", postedAt: daysAgo(90) });
    addJob("Software Engineer", { status: "skipped", postedAt: daysAgo(90) });
    const oldApplied = addJob("Software Engineer", { postedAt: daysAgo(90) });
    markApplied(db, oldApplied, { date: "2026-01-05", note: "" });
    expect(previewFilters(db)).toEqual({ skip: [], tooOld: [], restore: [] });
  });

  it("skips jobs older than the maximum age, by posted date or else first seen", () => {
    const fresh = addJob("Software Engineer", { postedAt: daysAgo(10) });
    const old = addJob("Software Engineer", { postedAt: daysAgo(45) });
    const oldUnknown = addJob("Software Engineer", { postedAt: null, firstSeenAt: daysAgo(31) });
    const oldSenior = addJob("Senior Software Engineer", { postedAt: daysAgo(45) });
    const changes = previewFilters(db);
    expect(changes.tooOld.map((job) => job.id)).toEqual([old, oldUnknown]);
    // Failing the filters wins, so loosening the age alone doesn't bring it back.
    expect(changes.skip.map((job) => job.id)).toEqual([oldSenior]);

    expect(reapplyFilters(db, "ui")).toEqual({ skipped: 1, tooOld: 2, restored: 0 });
    expect([status(fresh), status(old), status(oldUnknown)]).toEqual(["new", "too_old", "too_old"]);
    expect(log("reapply_filters")[0]?.after).toMatchObject({ tooOld: [old, oldUnknown] });
    expect(listJobs(db).map((job) => job.id)).toEqual([fresh]);

    updateSettings(db, { filters: { maxJobAgeDays: 60 } }, "ui");
    expect(reapplyFilters(db, "ui")).toEqual({ skipped: 0, tooOld: 0, restored: 2 });
    expect(status(old)).toBe("new");
  });

  it("skips new jobs that got too old after a fetch, and logs it", () => {
    const old = addJob("Software Engineer", { postedAt: daysAgo(45) });
    addJob("Software Engineer", { postedAt: daysAgo(45), status: "shortlisted" });
    addJob("Software Engineer", { postedAt: daysAgo(2) });
    expect(skipOldJobs(db, "ui")).toBe(1);
    expect(status(old)).toBe("too_old");
    expect(log("skip_old_jobs")[0]?.after).toMatchObject({ tooOld: [old] });
    expect(skipOldJobs(db, "ui")).toBe(0);
    expect(log("skip_old_jobs")).toHaveLength(1);
  });

  it("uses the experience limit only when it's on", () => {
    addJob("Software Engineer", { yearsRequired: 8 });
    expect(previewFilters(db).skip).toHaveLength(0);
    updateSettings(db, { filters: { skipAboveYearsEnabled: true } }, "ui");
    expect(previewFilters(db).skip).toHaveLength(1);
  });

  it("lets me take back a skip", () => {
    const id = addJob("Software Engineer");
    reviewJob(db, id, "skipped");
    expect(status(id)).toBe("skipped");
    reviewJob(db, id, "new");
    expect(status(id)).toBe("new");
  });
});

describe("undo applied", () => {
  it("removes the application, keeps a copy in the log, and allows applying again", () => {
    const id = addJob("Software Engineer");
    markApplied(db, id, { date: "2026-01-05", note: "By email" });
    undoApplied(db, id, "ui");
    expect(getApplication(db, id)).toBeUndefined();
    expect(db.select().from(applicationEvents).all()).toEqual([]);
    expect(log("undo_applied")[0]?.before).toMatchObject({
      application: { jobId: id, status: "applied" },
      events: [{ note: "By email" }],
    });
    markApplied(db, id, { date: "2026-01-06", note: "" });
    expect(getApplication(db, id)?.status).toBe("applied");
  });

  it.each([
    { mode: "auto", status: "submitted" },
    { mode: "manual", status: "interview" },
  ] as const)("refuses for $mode applications with status $status", (values) => {
    const id = addJob("Software Engineer");
    db.insert(applications).values({ jobId: id, companyKey: "acme", ...values }).run();
    expect(() => undoApplied(db, id, "ui")).toThrow(NothingToUndoError);
    expect(getApplication(db, id)?.status).toBe(values.status);
  });
});
