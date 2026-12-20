/* eslint-disable @typescript-eslint/no-explicit-any -- the tests edit raw JSON, including into invalid shapes */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findGaps } from "./gaps";
import { getKnowledgeDir, loadAnswers, loadFullProfile, loadStories } from "./load";
import { getUsableProfile } from "./usable";

// Runs on copies of the committed example files, never on my real data.
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "jobpilot-"));
  for (const name of ["profile", "answers", "stories"]) {
    copyFileSync(join(getKnowledgeDir(), `${name}.example.json`), join(dir, `${name}.json`));
  }
});
afterEach(() => rmSync(dir, { recursive: true }));

function edit(name: string, change: (data: any) => void) {
  const path = join(dir, `${name}.json`);
  const data = JSON.parse(readFileSync(path, "utf8"));
  change(data);
  writeFileSync(path, JSON.stringify(data));
}
const editProfile = (change: (profile: any) => void) => edit("profile", change);

describe("loading", () => {
  it("loads valid files, including TODOs and an excluded job with no dates", () => {
    const profile = loadFullProfile(dir);
    expect(profile.experience.map((e) => e.company)).toEqual(["Acme Inc.", "Hidden Corp"]);
    expect(profile).not.toHaveProperty("_meta");
    expect(profile.skills).not.toHaveProperty("_review");
    expect(Object.keys(loadAnswers(dir))).toContain("work_authorization");
    expect(loadStories(dir)).toHaveLength(6);
  });

  it("says which file is missing and how to create it", () => {
    rmSync(join(dir, "profile.json"));
    expect(() => loadFullProfile(dir)).toThrow(/profile\.json is missing\. Copy profile\.example\.json/);
  });

  it("reports broken JSON", () => {
    writeFileSync(join(dir, "stories.json"), "[{");
    expect(() => loadStories(dir)).toThrow(/stories\.json is not valid JSON/);
  });

  it("rejects a bullet id used twice, even in different sections", () => {
    editProfile((p) => (p.projects[0].bullets[0].id = "acme-1"));
    expect(() => loadFullProfile(dir)).toThrow(
      /projects\[0\]\.bullets\[0\]\.id: Duplicate id "acme-1", already used at experience\[0\]\.bullets\[0\]/,
    );
  });

  it.each([
    ["skill level", (p: any) => (p.skills.ai[0].level = "expert"), /skills\.ai\[0\]\.level/],
    ["month", (p: any) => (p.experience[0].start = "2025-13"), /experience\[0\]\.start: Use YYYY-MM/],
    ["missing end date", (p: any) => delete p.experience[0].end, /end: Required\. Use null for Present/],
    ["end before start", (p: any) => (p.experience[0].end = "2020-01"), /Is before the start/],
    ["misspelled exclude", (p: any) => (p.projects[0].exlude = true), /exlude/],
    ["education status", (p: any) => (p.education[0].status = "done"), /education\[0\]\.status/],
  ])("rejects an invalid %s", (_name, change, message) => {
    editProfile(change);
    expect(() => loadFullProfile(dir)).toThrow(message);
  });

  it("only accepts listed options as an answer", () => {
    edit("answers", (a) => (a.eeo_gender.answer.en = "Prefer not to say"));
    expect(loadAnswers(dir).eeo_gender?.answer.en).toBe("Prefer not to say");
    edit("answers", (a) => (a.eeo_gender.answer.en = "n/a"));
    expect(() => loadAnswers(dir)).toThrow(/eeo_gender\.answer\.en: Must be one of/);
  });
});

describe("getUsableProfile", () => {
  it("never returns excluded items, internal notes or TODOs", () => {
    const secret = "SECRET";
    editProfile((p) => {
      const exclude = true;
      p.languages.push({ name: secret, level: "x", exclude });
      p.summaries.push({ id: "s", text: secret, exclude });
      p.education[0].coursework.push({ name: secret, exclude });
      p.education.push({ id: "e", school: secret, credential: secret, exclude });
      p.projects.push({ id: "p", name: secret, bullets: [{ id: "pb", text: secret }], exclude });
      p.projects[0].bullets.push({ id: "pb2", text: secret, exclude });
      for (const group of ["languages", "frameworks", "ai", "cloudDevops", "databasesTools"]) {
        p.skills[group].push({ name: secret, level: "strong", exclude });
      }
      p.awards.push({ id: "a", text: secret, exclude });
      p.experience[0].note = secret;
      p.experience[0]._private = secret;
      p.experience[0].bullets.push({ id: "t", text: "TODO" });
    });
    const output = JSON.stringify(getUsableProfile(dir));
    expect(output).not.toMatch(/SECRET|Hidden Corp|should never be used|TODO|exclude|note/);
  });

  it("keeps the usable facts, with their ids and variants", () => {
    const { experience, education } = getUsableProfile(dir);
    expect(experience).toEqual([
      {
        id: "exp-acme",
        company: "Acme Inc.",
        title: "Junior Developer",
        location: undefined,
        start: "2025-05",
        end: null,
        bullets: [
          {
            id: "acme-1",
            text: "Rebuilt 10 pages of the customer portal in React.",
            tags: ["react", "frontend"],
            metrics: ["10 pages"],
            variants: ["Rebuilt the customer portal (10 pages) in React."],
          },
        ],
      },
    ]);
    expect(education[0]?.status).toBeUndefined();
  });

  it("doesn't turn an unfilled end date into Present", () => {
    editProfile((p) => (p.experience[0].end = "TODO"));
    expect(getUsableProfile(dir).experience[0]?.end).toBeUndefined();
  });
});

describe("findGaps", () => {
  const gaps = () =>
    findGaps({ profile: loadFullProfile(dir), answers: loadAnswers(dir), stories: loadStories(dir) });
  const texts = (kind: string) => gaps().filter((g) => g.kind === kind).map((g) => g.text);

  it("lists TODOs, missing repos, empty answers and unfilled stories", () => {
    // Nothing from the excluded job, although its title is a TODO.
    expect(texts("todo")).toEqual([
      "education › Example College › status",
      "experience › Acme Inc. › location",
    ]);
    expect(texts("repo")).toEqual(["Todo API"]);
    expect(texts("answer")).toHaveLength(Object.keys(loadAnswers(dir)).length);
    expect(texts("story")).toHaveLength(6);
    expect(texts("excluded-name")).toEqual([]);
  });

  it("accepts null as 'no public repo'", () => {
    editProfile((p) => (p.projects[0].repo = null));
    expect(texts("repo")).toEqual([]);
  });

  it("names the language an answer is missing in", () => {
    edit("answers", (a) => (a.start_date.answer.en = "January 2027"));
    expect(texts("answer")).toContain("When can you start? (French)");
  });

  it("warns when an excluded name is still mentioned somewhere", () => {
    editProfile((p) => (p.summaries[0].text = "Developer at HIDDEN corp."));
    edit("stories", (s) => (s[0].action = "Led Hidden Corp's launch."));
    expect(texts("excluded-name")).toEqual([
      '"Hidden Corp" appears in profile › summaries › sum-fullstack › text',
      '"Hidden Corp" appears in stories › story-1 › action',
    ]);
  });

  it("doesn't count internal notes as a mention", () => {
    editProfile((p) => (p.experience[0].note = "Never name Hidden Corp."));
    expect(texts("excluded-name")).toEqual([]);
  });
});
