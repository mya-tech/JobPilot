import { convert } from "html-to-text";
import { z } from "zod";
import type { JOB_SOURCES } from "../db/schema";
import { detectLanguage, extractYearsRequired } from "../jobs/extract";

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
  postedAt: Date | null;
  language: "en" | "fr";
  yearsRequired: number | null;
}

export interface Board {
  /** Company name to save on the jobs. */
  company: string;
  slug: string;
}

/** Each adapter only knows its own API: where to fetch, and how to read the answer. */
export interface Adapter {
  boardUrl: (slug: string) => string;
  parse: (json: unknown, board: Board) => NormalizedJob[];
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

export const joinLocations = (locations: (string | null | undefined)[]) =>
  [...new Set(locations.map((l) => l?.trim()).filter(Boolean))].join("; ") || null;

/** Fills in the fields that are worked out the same way for every source. */
export function normalizeJob(
  job: Omit<NormalizedJob, "descriptionText" | "language" | "yearsRequired">,
): NormalizedJob {
  const descriptionText = htmlToText(job.descriptionHtml);
  return {
    ...job,
    title: job.title.trim(),
    descriptionText,
    language: detectLanguage(descriptionText),
    yearsRequired: extractYearsRequired(descriptionText),
  };
}
