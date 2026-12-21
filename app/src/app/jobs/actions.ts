"use server";

import { AlreadyAppliedError, markApplied, NothingToUndoError, undoApplied } from "@jobpilot/core/applications";
import { getDb } from "@jobpilot/core/db";
import { getJob } from "@jobpilot/core/jobs";
import { FullDescriptionError, getFullDescription } from "@jobpilot/core/jobs/full";
import { type AddedJob, addJobByUrl, type JobDetails, pasteDescription, updateManualJob } from "@jobpilot/core/jobs/manual";
import { type FilterChanges, previewFilters, reapplyFilters, retryScore, reviewJob } from "@jobpilot/core/jobs/review";
import { KnowledgeError } from "@jobpilot/core/knowledge/full";
import { RunAlreadyRunningError } from "@jobpilot/core/runs";
import { estimateScoring, runScoring, type ScoringEstimate } from "@jobpilot/core/scoring";
import { UnknownModelError } from "@jobpilot/core/scoring/cost";
import { MissingKeyError } from "@jobpilot/core/scoring/providers";
import { HttpError } from "@jobpilot/core/sources/http";
import { revalidatePath } from "next/cache";
import { z, ZodError } from "zod";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Turns the mistakes I can fix into a message. Anything else is a bug, and is thrown. */
function toError(error: unknown, invalid: (message: string) => string = (message) => message) {
  if (error instanceof ZodError) return { ok: false as const, error: invalid(error.issues[0]?.message ?? "Invalid") };
  if (error instanceof HttpError) {
    return { ok: false as const, error: "OpenRouter's price list couldn't be read. Is the internet connection working?" };
  }
  const expected = [
    AlreadyAppliedError,
    NothingToUndoError,
    KnowledgeError,
    UnknownModelError,
    MissingKeyError,
    RunAlreadyRunningError,
    FullDescriptionError,
  ];
  if (expected.some((type) => error instanceof type)) {
    return { ok: false as const, error: (error as Error).message };
  }
  throw error;
}

export async function addJob(url: string): Promise<Result<{ job: AddedJob }>> {
  try {
    const job = await addJobByUrl(getDb(), url);
    revalidatePath("/", "layout");
    return { ok: true, job };
  } catch (error) {
    return toError(error, () => "Paste a full link, starting with https://");
  }
}

export async function editJob(id: number, details: JobDetails): Promise<Result> {
  try {
    updateManualJob(getDb(), id, details);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    return toError(error);
  }
}

export async function markJobApplied(id: number, date: string, note: string): Promise<Result> {
  try {
    markApplied(getDb(), id, { date, note });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    return toError(error);
  }
}

export async function undoJobApplied(id: number): Promise<Result> {
  try {
    undoApplied(getDb(), id, "ui");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (error) {
    return toError(error);
  }
}

const reviewStatus = z.enum(["new", "shortlisted", "skipped"]);

export async function setJobStatus(id: number, status: z.infer<typeof reviewStatus>): Promise<void> {
  reviewJob(getDb(), id, reviewStatus.parse(status));
  revalidatePath("/", "layout");
}

export async function previewFilterChanges(): Promise<FilterChanges> {
  return previewFilters(getDb());
}

export async function applyFilters(): Promise<{ skipped: number; tooOld: number; restored: number }> {
  const result = reapplyFilters(getDb(), "ui");
  revalidatePath("/", "layout");
  return result;
}

/** Free: nothing about me or the jobs is sent. */
export async function getScoringEstimate(): Promise<Result<{ estimate: ScoringEstimate }>> {
  try {
    return { ok: true, estimate: await estimateScoring(getDb()) };
  } catch (error) {
    return toError(error);
  }
}

export async function retryJobScore(id: number): Promise<void> {
  retryScore(getDb(), id);
  revalidatePath("/", "layout");
}

export interface JobScore {
  score: number | null;
  cost: number;
  /** Why it wasn't scored, e.g. the monthly budget. */
  stopped: string | null;
}

/** Scores one job by the AI, whatever its status. Costs about a tenth of a cent. */
async function scoreOne(id: number): Promise<JobScore> {
  const db = getDb();
  const stats = await runScoring(db, { jobIds: [id], force: true });
  return {
    score: stats.ai > 0 ? (getJob(db, id)?.fitScore ?? null) : null,
    cost: stats.cost,
    stopped:
      stats.total === 0
        ? "This job has no description to score"
        : stats.failed > 0
          ? "The AI gave an unusable answer twice"
          : stats.stopped,
  };
}

export async function scoreJob(id: number): Promise<Result<JobScore>> {
  try {
    const result = await scoreOne(z.number().int().parse(id));
    revalidatePath("/", "layout");
    return { ok: true, ...result };
  } catch (error) {
    return toError(error);
  }
}

/** Saves the full description, then scores the job with it. A scoring problem doesn't undo the save. */
export async function pasteJobDescription(
  id: number,
  text: string,
): Promise<Result<{ scoring: Result<JobScore> }>> {
  try {
    pasteDescription(getDb(), z.number().int().parse(id), text);
  } catch (error) {
    return toError(error);
  }
  revalidatePath("/", "layout");
  return { ok: true, scoring: await scoreJob(id) };
}

/**
 * Gets the full description from the employer's posting link, then scores the job
 * with it. `jobId` is the job to show: a job board's own copy becomes the main one.
 */
export async function readJobLink(
  id: number,
  url: string,
): Promise<Result<{ jobId: number; scoring: Result<JobScore> }>> {
  let jobId: number;
  try {
    ({ jobId } = await getFullDescription(getDb(), z.number().int().parse(id), url));
  } catch (error) {
    return toError(error, () => "Paste a full link, starting with https://");
  }
  revalidatePath("/", "layout");
  return { ok: true, jobId, scoring: await scoreJob(jobId) };
}
