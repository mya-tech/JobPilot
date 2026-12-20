"use server";

import { AlreadyAppliedError, markApplied } from "@jobpilot/core/applications";
import { getDb } from "@jobpilot/core/db";
import { type AddedJob, addJobByUrl, type JobDetails, updateManualJob } from "@jobpilot/core/jobs/manual";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Turns the mistakes I can fix into a message. Anything else is a bug, and is thrown. */
function toError(error: unknown, invalid: (message: string) => string = (message) => message) {
  if (error instanceof ZodError) return { ok: false as const, error: invalid(error.issues[0]?.message ?? "Invalid") };
  if (error instanceof AlreadyAppliedError) return { ok: false as const, error: error.message };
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
