import { describe, expect, it } from "vitest";
import { ashby } from "./ashby";
import ashbyJson from "./fixtures/ashby.json";
import greenhouseJson from "./fixtures/greenhouse.json";
import leverJson from "./fixtures/lever.json";
import { greenhouse } from "./greenhouse";
import { lever } from "./lever";

const board = { company: "Acme", slug: "acme" };

describe("greenhouse", () => {
  const jobs = greenhouse.parse(greenhouseJson, board);

  it("normalizes a job and unescapes its HTML", () => {
    expect(jobs[0]).toEqual({
      source: "greenhouse",
      externalId: "101",
      hiddenText: null,
      company: "Acme",
      title: "Full-Stack Developer",
      location: "Montréal, Quebec, Canada; Toronto, ON",
      remote: false,
      url: "https://job-boards.greenhouse.io/acme/jobs/101",
      applyUrl: "https://job-boards.greenhouse.io/acme/jobs/101",
      descriptionHtml:
        "<div><h2>About us</h2><p>We're building tools for the <strong>R&amp;D</strong> world.</p>\n<ul><li>3+ years of experience with React</li></ul></div>",
      descriptionText: expect.stringMatching(
        /^About us\s+We're building tools for the R&D world\.\s+\* 3\+ years of experience with React$/,
      ),
      postedAt: new Date("2026-12-01T20:40:27Z"),
      language: "en",
      yearsRequired: 3,
    });
  });

  it("handles a French remote job with no date", () => {
    expect(jobs[1]).toMatchObject({ remote: true, postedAt: null, language: "fr", yearsRequired: 2 });
  });
});

describe("lever", () => {
  it("joins all locations and puts the requirement lists in the description", () => {
    const [job] = lever.parse(leverJson, board);
    expect(job).toMatchObject({
      externalId: "aaaa-1",
      title: "Junior Software Engineer",
      location: "Toronto, ON; Montréal, QC",
      remote: false,
      applyUrl: "https://jobs.lever.co/acme/aaaa-1/apply",
      postedAt: new Date(1796244665187),
      yearsRequired: 0,
    });
    expect(job?.descriptionText).toMatch(/planet\.[^]*Skills & tools[^]*SQL[^]*Equal opportunity/);
  });
});

describe("ashby", () => {
  it("normalizes listed jobs and skips unlisted ones", () => {
    const jobs = ashby.parse(ashbyJson, board);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      externalId: "bbbb-1",
      location: "Toronto; New York",
      remote: true,
      postedAt: new Date("2026-08-25T16:50:40.110Z"),
    });
  });

  it("rejects a link that isn't a web address", () => {
    const json = structuredClone(ashbyJson);
    json.jobs[0]!.jobUrl = "javascript:alert(1)";
    expect(() => ashby.parse(json, board)).toThrow();
  });
});
