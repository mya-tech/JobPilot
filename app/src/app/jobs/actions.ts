"use server";

import { AlreadyAppliedError, markApplied, NothingToUndoError, undoApplied } from "@jobpilot/core/applications";
import { getDb } from "@jobpilot/core/db";
import { type AddedJob, addJobByUrl, type JobDetails, updateManualJob } from "@jobpilot/core/jobs/manual";
import { type FilterChanges, previewFilters, reapplyFilters, retryScore, reviewJob } from "@jobpilot/core/jobs/review";
import { KnowledgeError } from "@jobpilot/core/knowledge/full";
import { estimateScoring, type ScoringEstimate } from "@jobpilot/core/scoring";
import { UnknownModelError } from "@jobpilot/core/scoring/cost";
import { HttpError } from "@jobpilot/core/sources/http";
import { revalidatePath } from "next/cache";
import { z, ZodError } from "zod";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Turns the mistakes I can fix into a message. Anything else is a bug, and is thrown. */
function toError(error: unknown, invalid: (message: string) => string = (message) => message) {
  if (error instanceof ZodError) return { ok: false as const, error: invalid(error.issues[0]?.message ?? "Invalid") };
  const expected = [AlreadyAppliedError, NothingToUndoError, KnowledgeError, UnknownModelError];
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

export async function applyFilters(): Promise<{ skipped: number; restored: number }> {
  const result = reapplyFilters(getDb(), "ui");
  revalidatePath("/", "layout");
  return result;
}

/** Free: nothing about me or the jobs is sent. */
export async function getScoringEstimate(): Promise<Result<{ estimate: ScoringEstimate }>> {
  try {
    return { ok: true, estimate: await estimateScoring(getDb()) };
  } catch (error) {
    if (error instanceof HttpError) {
      return { ok: false, error: "OpenRouter's price list couldn't be read. Is the internet connection working?" };
    }
    return toError(error);
  }
}

export async function retryJobScore(id: number): Promise<void> {
  retryScore(getDb(), id);
  revalidatePath("/", "layout");
}
