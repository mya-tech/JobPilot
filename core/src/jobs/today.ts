import { inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { applications, SENT_STATUSES } from "../db/schema";
import { getMonthlySpend } from "../scoring/cost";
import { getSettings } from "../settings/store";
import { getWeekStart, toDateInput } from "../time";
import { listJobs } from "./list";

const TOP = 10;

/** Everything on the Today page. "Unreviewed" jobs are open, not applied to, and still "new". */
export function getToday(db: Db, now = new Date()) {
  const { minFitScore, monthlyBudget } = getSettings(db).scoring;
  const unreviewed = listJobs(db, { status: "new" }, now);
  const scored = unreviewed.filter((job) => job.fitScore !== null);
  const weekStart = getWeekStart(now);
  const sent = db
    .select({ submittedAt: applications.submittedAt })
    .from(applications)
    .where(inArray(applications.status, [...SENT_STATUSES]))
    .all();

  return {
    newPriority: unreviewed.filter((job) => job.tier === "priority").length,
    aboveThreshold: scored.filter((job) => (job.fitScore ?? 0) >= minFitScore).length,
    minFitScore,
    appliedThisWeek: sent.filter((a) => a.submittedAt && toDateInput(a.submittedAt) >= weekStart).length,
    spentThisMonth: getMonthlySpend(db, now),
    monthlyBudget,
    unscored: unreviewed.filter((job) => job.fitScore === null && job.fitDetails?.method !== "failed").length,
    /** Jobs I want and haven't applied to yet. They come first. */
    shortlisted: listJobs(db, { status: "shortlisted" }, now),
    top: scored.slice(0, TOP),
  };
}
