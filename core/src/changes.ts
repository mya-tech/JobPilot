import { desc } from "drizzle-orm";
import type { Db } from "./db/client";
import { changeLog } from "./db/schema";

const ACTION_LABELS: Record<string, string> = {
  update_settings: "Saved settings",
  edit_profile: "Edited the profile",
  edit_answers: "Edited an answer",
  edit_stories: "Edited the stories",
  reapply_filters: "Applied the filters again",
  skip_old_jobs: "Skipped old jobs",
  undo_applied: "Undid “applied”",
  shortlist_job: "Shortlisted a job",
  skip_job: "Skipped a job",
};

export interface Change {
  id: number;
  actor: (typeof changeLog.$inferSelect)["actor"];
  action: string;
  /** Readable, e.g. "Saved settings". Unknown actions show as they are logged. */
  label: string;
  /** What changed, in a few words, when it can be told from the row. */
  detail: string | null;
  createdAt: Date;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Top-level keys whose value differs, e.g. "filters, scoring" or "experience". */
function changedKeys(before: unknown, after: unknown): string[] {
  if (!isRecord(before) || !isRecord(after)) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => !key.startsWith("_") && JSON.stringify(before[key]) !== JSON.stringify(after[key]));
}

function describe(action: string, before: unknown, after: unknown): string | null {
  if (action === "update_settings" || action === "edit_profile" || action === "edit_answers") {
    const keys = changedKeys(before, after);
    return keys.length > 0 ? keys.join(", ") : null;
  }
  if (action === "edit_stories" && Array.isArray(before) && Array.isArray(after)) {
    return after.length === before.length ? null : `${before.length} → ${after.length} stories`;
  }
  if ((action === "shortlist_job" || action === "skip_job") && isRecord(after)) {
    return `${String(after.title)} at ${String(after.company)}`;
  }
  if (isRecord(after)) {
    const counts = Object.entries(after)
      .filter(([, value]) => Array.isArray(value) && value.length > 0)
      .map(([key, value]) => `${(value as unknown[]).length} ${key}`);
    return counts.length > 0 ? counts.join(", ") : null;
  }
  return null;
}

/** Newest first. */
export function listChanges(db: Db, limit = 200): Change[] {
  return db
    .select()
    .from(changeLog)
    .orderBy(desc(changeLog.createdAt), desc(changeLog.id))
    .limit(limit)
    .all()
    .map(({ id, actor, action, before, after, createdAt }) => ({
      id,
      actor,
      action,
      label: ACTION_LABELS[action] ?? action.replaceAll("_", " "),
      detail: describe(action, before, after),
      createdAt,
    }));
}
