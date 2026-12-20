import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { APPLICATION_STATUSES, applications, jobs } from "./schema";
import { createTestDb } from "./test-db";

let db: Db;
let jobId: number;

beforeEach(() => {
  db = createTestDb();
  jobId = db
    .insert(jobs)
    .values({
      source: "lever",
      externalId: "1",
      company: "Acme",
      companyKey: "acme",
      title: "Developer",
      url: "https://example.com",
      descriptionText: "",
    })
    .returning()
    .get().id;
});

type Status = (typeof APPLICATION_STATUSES)[number];
const apply = (status: Status) =>
  db.insert(applications).values({ jobId, companyKey: "acme", status }).returning().get();

describe("never apply twice", () => {
  it("lets one application go from dry-run to submitted", () => {
    const { id } = apply("dry_run");
    db.update(applications).set({ status: "submitted" }).where(eq(applications.id, id)).run();
    expect(db.select().from(applications).all()).toMatchObject([{ id, status: "submitted" }]);
  });

  it.each(["submitted", "applied", "interview", "offer", "rejected"] as const)(
    "blocks a second application once the first is %s",
    (status) => {
      apply(status);
      expect(() => apply("submitted")).toThrow(/UNIQUE/);
      expect(() => apply("applied")).toThrow(/UNIQUE/);
    },
  );
});

it("rejects an application for a job that doesn't exist", () => {
  jobId = 999;
  expect(() => apply("prepared")).toThrow(/FOREIGN KEY/);
});
