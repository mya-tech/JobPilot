import { and, eq, isNull, ne } from "drizzle-orm";
import type { Db } from "../db/client";
import { jobs } from "../db/schema";
import { sanitizeHtmlDescription } from "./sanitize";

/**
 * Cleans descriptions saved before the sanitizer existed. Only jobs where hidden
 * content is found change, so it's cheap to run on every migrate. Pasted
 * descriptions are left alone: their HTML is the old excerpt.
 */
export function resanitizeJobs(db: Db): number {
  const rows = db
    .select({ id: jobs.id, html: jobs.descriptionHtml })
    .from(jobs)
    .where(and(isNull(jobs.hiddenText), eq(jobs.descriptionByMe, false), ne(jobs.descriptionHtml, "")))
    .all();
  let changed = 0;
  for (const row of rows) {
    if (!row.html) continue;
    const { text, hiddenText } = sanitizeHtmlDescription(row.html);
    if (hiddenText === null) continue;
    db.update(jobs).set({ descriptionText: text, hiddenText }).where(eq(jobs.id, row.id)).run();
    changed++;
  }
  return changed;
}
