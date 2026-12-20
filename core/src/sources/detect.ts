import type { ATS } from "../db/schema";

export interface DetectedAts {
  ats: (typeof ATS)[number];
  slug?: string;
  /** Workday only, with its server number: "cibc.wd3". */
  tenant?: string;
  site?: string;
}

const SLUG_PATTERNS = [
  ["greenhouse", /\bgreenhouse\.io\/embed\/job_board(?:\/js)?\?for=([\w-]+)/i],
  ["greenhouse", /\b(?:job-)?boards\.greenhouse\.io\/(?!embed\b)([\w-]+)/i],
  ["greenhouse", /\bboards-api\.greenhouse\.io\/v1\/boards\/([\w-]+)/i],
  ["lever", /\bjobs\.lever\.co\/([\w-]+)/i],
  ["lever", /\bapi\.lever\.co\/v0\/postings\/([\w-]+)/i],
  ["ashby", /\bjobs\.ashbyhq\.com\/([\w.-]+)/i],
  ["ashby", /\bapi\.ashbyhq\.com\/posting-api\/job-board\/([\w.-]+)/i],
] as const;

const WORKDAY = /\b([\w-]+\.wd\d+)\.myworkdayjobs\.com(?:\/[a-z]{2}-[A-Z]{2})?(?:\/([\w-]+))?/;

/** Finds the ATS in a careers URL, or in the HTML of a careers page that links to it. */
export function detectAts(text: string): DetectedAts | null {
  for (const [ats, pattern] of SLUG_PATTERNS) {
    const slug = pattern.exec(text)?.[1];
    if (slug) return { ats, slug };
  }
  const workday = WORKDAY.exec(text);
  return workday ? { ats: "workday", tenant: workday[1], site: workday[2] } : null;
}
