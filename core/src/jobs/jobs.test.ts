import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../settings/schema";
import { isSameJob } from "./dedupe";
import { detectLanguage, extractYearsRequired } from "./extract";
import { matchesFilters } from "./filters";

const matches = (title: string, location: string | null = "Toronto", remote = false) =>
  matchesFilters({ title, location, remote }, DEFAULT_SETTINGS.filters);

describe("title filter", () => {
  it.each([
    "Software Engineer, New Grad",
    "Software Engineering Intern",
    "Software Development Engineer in Test",
    "Full-Stack Developer",
    "Front End Developer",
    "AI/ML Platform Engineer",
    "Java Developer",
    "Ingénieur(e) logiciel",
    "Développeur web",
    "Développeur ou développeuse IA",
  ])("keeps %s", (title) => expect(matches(title)).toBe(true));

  it.each([
    "Accountant",
    "Mechanical Engineer",
    "Web3 Developer Advocate",
    "Développeur des affaires",
    "Senior Software Engineer",
    "Sr. Software Engineer",
    "Staff Software Engineer",
    "Software Engineer, Tech Lead",
    "Principal Software Engineer",
    "Director, Software Engineering",
    "Software Engineering Manager",
  ])("rejects %s", (title) => expect(matches(title)).toBe(false));
});

it("only looks for excluded keywords in the title, not in the description", () => {
  const job = {
    title: "Software Developer",
    location: "Toronto",
    remote: false,
    descriptionText: "You report to a senior manager and work with the lead, staff and principal engineers.",
  };
  expect(matchesFilters(job, DEFAULT_SETTINGS.filters)).toBe(true);
});

describe("location filter", () => {
  it.each<[string, boolean]>([
    ["Toronto, ON, Canada", false],
    ["San Francisco; Toronto", false],
    ["Montreal (Province of Quebec, Canada)", false],
    ["MONTRÉAL, QC", false],
    ["Ville de Québec (Province de Québec, Canada)", false],
    ["Québec, QC", false],
    ["Remote (United States | Canada)", false],
    ["Distributed - Canada", false],
    ["Canada", false],
    ["Ontario", true],
  ])("keeps %s (remote: %s)", (location, remote) => {
    expect(matches("Software Engineer", location, remote)).toBe(true);
  });

  it.each<[string | null, boolean]>([
    ["Vancouver, British Columbia, Canada", false],
    ["Sherbrooke, Quebec, Canada", false],
    ["Remote - US", true],
    ["Remote in Spain; Vancouver, Canada", false],
    ["Remote", true],
    [null, true],
  ])("rejects %s (remote: %s)", (location, remote) => {
    expect(matches("Software Engineer", location, remote)).toBe(false);
  });
});

describe("extractYearsRequired", () => {
  it.each<[string, number | null]>([
    ["3+ years of experience in software", 3],
    ["3-5 years of professional experience", 3],
    ["Experience: at least five (5) years", 5],
    ["0-2 years of general work experience", 0],
    ["5+ years of software experience\n2+ years of experience with React", 5],
    ["3 à 5 ans d'expérience en développement", 3],
    ["2 années d’expérience", 2],
    ["Founded 12 years ago. Great experience for customers", null],
    ["You get 4 weeks of vacation", null],
    ["Over 100 years of experience", null],
    ["New graduates welcome", null],
  ])("%s → %s", (text, expected) => expect(extractYearsRequired(text)).toBe(expected));
});

it("tells French from English", () => {
  expect(detectLanguage("Vous allez travailler avec les équipes dans une entreprise")).toBe("fr");
  expect(detectLanguage("You will work with the team in Montréal")).toBe("en");
});

describe("isSameJob", () => {
  const job = (title: string, location: string | null = "Toronto, ON") => ({ title, location });

  it("matches the same job written a little differently", () => {
    expect(
      isSameJob(job("Software Developer, Payments"), job("Software Developer - Payments", "Toronto, Ontario, Canada")),
    ).toBe(true);
    expect(
      isSameJob(
        job("Software Developer", "Kitchener, Toronto, Winnipeg, Canada Remote"),
        job("Software Developer", "Toronto, Ontario, Canada"),
      ),
    ).toBe(true);
    expect(isSameJob(job("Web Developer", "Remote - Canada"), job("Web Developer", "Canada"))).toBe(true);
  });

  it("knows North York and East York are in Toronto", () => {
    expect(isSameJob(job("AI Engineer", "East York, Toronto, Ontario, Canada"), job("AI Engineer", "North York, Ontario"))).toBe(
      true,
    );
  });

  it.each([
    ["another level", job("Senior Software Engineer, Cloud Data Platform Team")],
    ["another team", job("Software Engineer, Payments")],
    ["the same province only", job("Software Engineer, Cloud Data Platform Team", "Ottawa, ON")],
    ["another city", job("Software Engineer, Cloud Data Platform Team", "Montréal, QC")],
  ])("doesn't match %s", (_name, other) => {
    expect(isSameJob(job("Software Engineer, Cloud Data Platform Team"), other)).toBe(false);
  });
});
