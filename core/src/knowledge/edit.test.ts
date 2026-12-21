/* eslint-disable @typescript-eslint/no-explicit-any -- the tests read raw JSON */
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { changeLog } from "../db/schema";
import { listChanges } from "../changes";
import { createTestDb } from "../db/test-db";
import {
  deleteProfileItem,
  deleteStory,
  type EditOptions,
  KnowledgeValidationError,
  listBackups,
  MAX_BACKUPS,
  moveProfileItem,
  saveAnswer,
  saveBasics,
  saveProfileItem,
  saveSkills,
  saveStory,
} from "./edit";
import { getGapTarget } from "./gaps";
import { getKnowledgeDir, loadAnswers, loadFullProfile, loadStories } from "./load";
import { getUsableProfile } from "./usable";

// Runs on copies of the committed example files, never on my real data.
let dir: string;
let db: Db;
let options: EditOptions;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "jobpilot-"));
  for (const name of ["profile", "answers", "stories"]) {
    copyFileSync(join(getKnowledgeDir(), `${name}.example.json`), join(dir, `${name}.json`));
  }
  db = createTestDb();
  options = { dir, backupDir: join(dir, "backups"), now: new Date("2026-12-21T10:00:00Z") };
});
afterEach(() => rmSync(dir, { recursive: true }));

const raw = (name: string): any => JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));
const acme = () => loadFullProfile(dir).experience.find((e) => e.id === "exp-acme")!;
const backups = () => readdirSync(join(dir, "backups")).sort();

function refused(save: () => unknown): KnowledgeValidationError {
  try {
    save();
  } catch (error) {
    if (error instanceof KnowledgeValidationError) return error;
    throw error;
  }
  throw new Error("Expected the save to be refused");
}

describe("bullet ids", () => {
  it("gives a new bullet the next id, and keeps the others", () => {
    const job = acme();
    saveProfileItem(db, "experience", { ...job, bullets: [...job.bullets, { text: "Shipped a new feature." }] }, options);
    expect(acme().bullets.map((b) => b.id)).toEqual(["acme-1", "acme-2", "acme-3"]);
  });

  it("keeps the id when a bullet is edited or moved", () => {
    const job = acme();
    const [first, second] = job.bullets;
    saveProfileItem(db, "experience", { ...job, bullets: [second, { ...first!, text: "Rebuilt the portal." }] }, options);
    expect(acme().bullets.map((b) => [b.id, b.text])).toEqual([
      ["acme-2", second!.text],
      ["acme-1", "Rebuilt the portal."],
    ]);
  });

  it("never reuses the id of a deleted bullet", () => {
    const job = acme();
    saveProfileItem(db, "experience", { ...job, bullets: [job.bullets[0]] }, options);
    saveProfileItem(db, "experience", { ...acme(), bullets: [...acme().bullets, { text: "New one." }] }, options);
    // An old tailored resume may still point at acme-2, so it must not mean something else now.
    expect(acme().bullets.map((b) => b.id)).toEqual(["acme-1", "acme-3"]);
    deleteProfileItem(db, "experience", "exp-acme", options);
    const id = saveProfileItem(db, "experience", { company: "Acme", title: "Dev", start: "2024-01", end: null, bullets: [] }, options);
    expect(id).toBe("exp-acme-2");
  });

  it("refuses an id the item didn't have", () => {
    const job = acme();
    const error = refused(() =>
      saveProfileItem(db, "experience", { ...job, bullets: [{ id: "todo-1", text: "Stolen." }] }, options),
    );
    expect(error.issues).toEqual([{ path: "bullets.0", message: expect.stringContaining("Unknown bullet") }]);
    expect(acme().bullets.map((b) => b.id)).toEqual(["acme-1", "acme-2"]);
  });

  it("names a new item from its company, and its bullets after it", () => {
    const id = saveProfileItem(
      db,
      "experience",
      { company: "Énergie Nord", title: "Developer", start: "2026-01", end: null, bullets: [{ text: "Built things." }] },
      options,
    );
    expect(id).toBe("exp-energie-nord");
    const job = loadFullProfile(dir).experience.at(-1)!;
    expect(job.bullets.map((b) => b.id)).toEqual(["energie-nord-1"]);
  });

  it("doesn't let two items share an id", () => {
    const input = { company: "Acme Inc.", title: "Dev", start: "2024-01", end: "2024-06", bullets: [] };
    expect(saveProfileItem(db, "experience", input, options)).toBe("exp-acme-inc");
    expect(saveProfileItem(db, "experience", input, options)).toBe("exp-acme-inc-2");
  });
});

describe("validation", () => {
  it("refuses invalid input with field paths, and saves nothing", () => {
    const before = readFileSync(join(dir, "profile.json"), "utf8");
    const error = refused(() => saveProfileItem(db, "experience", { ...acme(), start: "2026-13" }, options));
    expect(error.issues).toEqual([{ path: "start", message: "Use YYYY-MM, e.g. 2026-04" }]);
    expect(readFileSync(join(dir, "profile.json"), "utf8")).toBe(before);
    expect(db.select().from(changeLog).all()).toEqual([]);
  });

  it("refuses an item that makes the whole file invalid, relative to the item", () => {
    const error = refused(() => saveProfileItem(db, "experience", { ...acme(), start: "2026-05", end: "2026-01" }, options));
    expect(error.issues).toEqual([{ path: "end", message: "Is before the start" }]);
  });

  it("refuses unknown fields and missing required ones", () => {
    expect(refused(() => saveProfileItem(db, "summaries", { text: "Hi", exlude: true }, options)).issues[0]!.path).toBe("");
    expect(refused(() => saveBasics(db, { ...loadFullProfile(dir).basics, name: "" }, options)).issues[0]!.path).toBe("name");
  });

  it("refuses an answer that isn't one of the options", () => {
    const answers = loadAnswers(dir);
    const [key] = Object.entries(answers).find(([, a]) => a.options)!;
    const error = refused(() => saveAnswer(db, key, { en: "Maybe", fr: "" }, options));
    expect(error.issues[0]).toMatchObject({ path: "en", message: expect.stringContaining("Must be one of") });
  });

  it("refuses editing an item that was deleted meanwhile", () => {
    const job = acme();
    deleteProfileItem(db, "experience", "exp-acme", options);
    expect(refused(() => saveProfileItem(db, "experience", job, options)).issues[0]!.message).toContain("no longer exists");
  });
});

describe("saving", () => {
  it("backs up the file first, and keeps the last 20", () => {
    saveBasics(db, { ...loadFullProfile(dir).basics, location: "Montréal, QC" }, options);
    expect(backups()).toEqual(["profile-2026-12-21T10-00-00-000Z.json"]);
    // The backup is the file as it was before.
    expect(JSON.parse(readFileSync(join(dir, "backups", backups()[0]!), "utf8")).basics.location).toBe("Toronto, ON");

    for (let i = 1; i <= MAX_BACKUPS + 3; i++) {
      saveBasics(db, { ...loadFullProfile(dir).basics, location: `City ${i}` }, { ...options, now: new Date(Date.UTC(2027, 0, i)) });
    }
    saveStory(db, { ...loadStories(dir)[0]!, title: "A story" }, options);
    const files = backups();
    expect(files.filter((f) => f.startsWith("profile-"))).toHaveLength(MAX_BACKUPS);
    expect(files.filter((f) => f.startsWith("stories-"))).toHaveLength(1);
    expect(files).not.toContain("profile-2026-12-21T10-00-00-000Z.json");

    const listed = listBackups(join(dir, "backups"));
    expect(listed).toHaveLength(MAX_BACKUPS + 1);
    expect(listed[0]).toMatchObject({ file: "profile", savedAt: new Date(Date.UTC(2027, 0, MAX_BACKUPS + 3)) });
    expect(listed.at(-1)).toMatchObject({ file: "stories", savedAt: options.now });
  });

  it("logs each save with the file before and after", () => {
    saveBasics(db, { ...loadFullProfile(dir).basics, location: "Montréal, QC" }, options);
    expect(listChanges(db)).toMatchObject([{ actor: "ui", label: "Edited the profile", detail: "basics" }]);
    const [row] = db.select().from(changeLog).all();
    expect(row).toMatchObject({ actor: "ui", action: "edit_profile" });
    expect((row!.before as any).basics.location).toBe("Toronto, ON");
    expect((row!.after as any).basics.location).toBe("Montréal, QC");
  });

  it("keeps my _notes", () => {
    const file = raw("profile");
    file.experience[0]._why = "Keep this first.";
    writeFileSync(join(dir, "profile.json"), JSON.stringify(file));
    saveProfileItem(db, "experience", { ...acme(), title: "Developer" }, options);
    expect(raw("profile")._meta).toBeDefined();
    expect(raw("profile").experience[0]).toMatchObject({ _why: "Keep this first.", title: "Developer" });
  });

  it("moves and deletes items", () => {
    const ids = () => loadFullProfile(dir).experience.map((e) => e.id);
    moveProfileItem(db, "experience", "exp-hidden", -1, options);
    expect(ids()).toEqual(["exp-hidden", "exp-acme"]);
    moveProfileItem(db, "experience", "exp-hidden", -1, options);
    expect(ids()).toEqual(["exp-hidden", "exp-acme"]);
    deleteProfileItem(db, "experience", "exp-hidden", options);
    expect(ids()).toEqual(["exp-acme"]);
  });

  it("adds and deletes stories", () => {
    const id = saveStory(db, { title: "Fixed prod", situation: "s", task: "t", action: "a", result: "r" }, options);
    expect(id).toBe(`story-${loadStories(dir).length}`);
    deleteStory(db, id, options);
    expect(loadStories(dir).map((s) => s.id)).not.toContain(id);
  });

  it("saves skills by group", () => {
    const { skills } = loadFullProfile(dir);
    saveSkills(db, { ...skills, ai: [...skills.ai, { name: "RAG", level: "light" }] }, options);
    expect(loadFullProfile(dir).skills.ai.at(-1)).toEqual({ name: "RAG", level: "light", exclude: false });
  });

  it("saves both languages of an answer", () => {
    saveAnswer(db, "start_date", { en: "January 2027", fr: "Janvier 2027" }, options);
    expect(loadAnswers(dir).start_date!.answer).toEqual({ en: "January 2027", fr: "Janvier 2027" });
  });
});

describe("excluded items", () => {
  it("never reach getUsableProfile(), whatever is saved", () => {
    const job = acme();
    saveProfileItem(db, "experience", { ...job, exclude: true }, options);
    saveProfileItem(db, "projects", { name: "Secret tool", stack: ["Go"], repo: null, exclude: true, bullets: [{ text: "Secret work." }] }, options);
    const id = saveProfileItem(db, "summaries", { text: "Hidden summary.", exclude: true }, options);
    const { skills } = loadFullProfile(dir);
    saveSkills(db, { ...skills, ai: [{ name: "SecretSkill", level: "strong", exclude: true }] }, options);

    const usable = JSON.stringify(getUsableProfile(dir));
    for (const text of ["exp-acme", "Secret tool", "Secret work", id, "Hidden summary", "SecretSkill", job.bullets[0]!.text]) {
      expect(usable).not.toContain(text);
    }
  });
});

describe("gap targets", () => {
  it("point at the row that edits the field", () => {
    expect(getGapTarget(["experience", "exp-acme", "bullets", "acme-1", "text"])).toBe("experience/exp-acme");
    expect(getGapTarget(["basics", "links", "github"])).toBe("basics/github");
    expect(getGapTarget(["basics", "phone"])).toBe("basics/phone");
    expect(getGapTarget(["skills", "ai", "0", "name"])).toBe("skills/ai");
    expect(getGapTarget(["languages", "0", "level"])).toBe("languages");
  });
});
