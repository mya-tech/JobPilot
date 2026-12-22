import { convert } from "html-to-text";
import { z } from "zod";
import type { JOB_SOURCES } from "../db/schema";
import { detectLanguage, extractYearsRequired } from "../jobs/extract";
import { sanitizeHtmlDescription } from "../tailoring/sanitize";

/** A job in the same shape whatever site it came from. */
export interface NormalizedJob {
  source: (typeof JOB_SOURCES)[number];
  externalId: string;
  company: string;
  title: string;
  /** Several locations are separated by "; ". */
  location: string | null;
  remote: boolean;
  url: string;
  applyUrl: string | null;
  descriptionHtml: string;
  descriptionText: string;
  /** What the sanitizer removed: text a reader can't see. */
  hiddenText: string | null;
  postedAt: Date | null;
  language: "en" | "fr";
  yearsRequired: number | null;
  /** Yearly, or hourly when small. Only Adzuna gives them. */
  salaryMin?: number | null;
  salaryMax?: number | null;
  /** True when Adzuna estimated it because the posting didn't say. */
  salaryPredicted?: boolean;
}

export interface Board {
  /** Company name to save on the jobs. */
  company: string;
  slug: string;
}

/** Each adapter only knows its own API: where to fetch, and how to read the answer. */
export interface Adapter {
  boardUrl: (slug: string) => string;
  /** What the board sends: JSON, or text such as an RSS feed. */
  format?: "json" | "text";
  parse: (data: unknown, board: Board) => NormalizedJob[];
}

/** A job in a list that has no descriptions. */
export type Posting = Pick<NormalizedJob, "externalId" | "title" | "location" | "remote" | "url">;

/** A board whose list has no descriptions, so each job takes one more request. */
export interface ListAdapter {
  listUrl: (slug: string, page: number) => string;
  parseList: (json: unknown, board: Board) => { postings: Posting[]; more: boolean };
  jobUrl: (slug: string, externalId: string) => string;
  parseJob: (json: unknown, board: Board) => NormalizedJob;
}

/** Postings are untrusted: a "javascript:" link must never reach the UI. */
export const webUrl = z.url({ protocol: /^https?$/ });

export const htmlToText = (html: string) =>
  convert(html, {
    wordwrap: false,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      ...["h1", "h2", "h3", "h4", "h5", "h6"].map((selector) => ({
        selector,
        options: { uppercase: false },
      })),
    ],
  }).trim();

/** "2026-11-26" → noon UTC, which is the same day in Toronto. */
export const fromDay = (day: string | null | undefined) => (day ? new Date(`${day.slice(0, 10)}T12:00:00Z`) : null);

export const joinLocations = (locations: (string | null | undefined)[]) =>
  [...new Set(locations.map((l) => l?.trim()).filter(Boolean))].join("; ") || null;

/** Fills in the fields that are worked out the same way for every source. */
export function normalizeJob(
  job: Omit<NormalizedJob, "descriptionText" | "hiddenText" | "language" | "yearsRequired">,
): NormalizedJob {
  // Hidden text is removed before anything else reads the posting.
  const { text: descriptionText, hiddenText } = sanitizeHtmlDescription(job.descriptionHtml);
  return {
    ...job,
    title: job.title.trim(),
    descriptionText,
    hiddenText,
    language: detectLanguage(descriptionText),
    yearsRequired: extractYearsRequired(descriptionText),
  };
}
