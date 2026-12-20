import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { changeLog, settings } from "../db/schema";
import { createTestDb } from "../db/test-db";
import { DEFAULT_SETTINGS } from "./schema";
import { getSettings, updateSettings } from "./store";

let db: Db;
beforeEach(() => {
  db = createTestDb();
});

const save = (data: unknown) =>
  db.insert(settings).values({ id: 1, data, updatedAt: new Date() }).run();

describe("getSettings", () => {
  it("returns valid defaults on an empty database, with auto-submit off", () => {
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
    expect(Object.values(getSettings(db).autoSubmit)).toEqual([false, false, false]);
  });

  it("fills settings missing from the saved row with defaults", () => {
    save({ caps: { dailyCap: 5 } });
    expect(getSettings(db)).toEqual({
      ...DEFAULT_SETTINGS,
      caps: { ...DEFAULT_SETTINGS.caps, dailyCap: 5 },
    });
  });

  it("drops saved settings that no longer exist", () => {
    save({ oldSection: { a: 1 }, caps: { oldKey: 1 } });
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
  });

  it("throws when a saved value is invalid", () => {
    save({ caps: { dailyCap: "lots" } });
    expect(() => getSettings(db)).toThrow();
  });
});

describe("updateSettings", () => {
  it("changes only the patched values and keeps earlier changes", () => {
    updateSettings(db, { caps: { dailyCap: 10 } }, "ui");
    updateSettings(db, { autoSubmit: { lever: true } }, "mcp");
    expect(getSettings(db)).toEqual({
      ...DEFAULT_SETTINGS,
      caps: { ...DEFAULT_SETTINGS.caps, dailyCap: 10 },
      autoSubmit: { ...DEFAULT_SETTINGS.autoSubmit, lever: true },
    });
  });

  it("replaces lists instead of merging them", () => {
    updateSettings(db, { filters: { excludeKeywords: ["manager"] } }, "ui");
    expect(getSettings(db).filters.excludeKeywords).toEqual(["manager"]);
  });

  it.each([
    ["unknown section", { cap: { dailyCap: 1 } }],
    ["unknown key", { caps: { dailyCapp: 1 } }],
    ["wrong type", { caps: { dailyCap: "1" } }],
    ["hardMax below dailyCap", { caps: { dailyCap: 50 } }],
    ["tier limits out of order", { freshness: { importantMaxHours: 10 } }],
    ["invalid time", { emails: { digestTime: "25:00" } }],
  ])("rejects %s and saves nothing", (_name, patch) => {
    expect(() => updateSettings(db, patch, "ui")).toThrow();
    expect(db.select().from(settings).all()).toEqual([]);
    expect(db.select().from(changeLog).all()).toEqual([]);
  });

  it("logs who changed what", () => {
    updateSettings(db, { scoring: { minFitScore: 70 } }, "mcp");
    expect(db.select().from(changeLog).all()).toMatchObject([
      {
        actor: "mcp",
        action: "update_settings",
        before: { scoring: { minFitScore: 60 } },
        after: { scoring: { minFitScore: 70 } },
      },
    ]);
  });
});
