"use server";

import { getDb } from "@jobpilot/core/db";
import { KnowledgeError } from "@jobpilot/core/knowledge/full";
import { UnknownModelError } from "@jobpilot/core/scoring/cost";
import { MissingKeyError, ProviderError } from "@jobpilot/core/scoring/providers";
import {
  addCoverLetter,
  editResumeLine,
  estimateTailoring,
  LineRejectedError,
  TailoringError,
  tailorResume,
} from "@jobpilot/core/tailoring";
import { revalidatePath } from "next/cache";
import { z } from "zod";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string; problems?: string[] };
export type TailorEstimate = Awaited<ReturnType<typeof estimateTailoring>>;

const id = z.number().int().positive();
const EXPECTED = [TailoringError, MissingKeyError, ProviderError, UnknownModelError, KnowledgeError];

/** A message for the problems I can act on. Anything else is a bug and stays a crash. */
function toError(error: unknown): { ok: false; error: string; problems?: string[] } {
  if (error instanceof LineRejectedError) {
    return { ok: false, error: "It says more than its source, so it wasn't saved.", problems: error.problems };
  }
  if (error instanceof z.ZodError) return { ok: false, error: error.issues[0]?.message ?? "Invalid input" };
  if (EXPECTED.some((type) => error instanceof type)) return { ok: false, error: (error as Error).message };
  throw error;
}

export async function getTailorEstimate(jobId: number): Promise<Result<{ estimate: TailorEstimate }>> {
  try {
    return { ok: true, estimate: await estimateTailoring(getDb(), id.parse(jobId)) };
  } catch (error) {
    return toError(error);
  }
}

/** Costs money: the tailoring model writes the resume, then checks every line against my profile. */
export async function tailorResumeAction(
  jobId: number,
): Promise<Result<{ status: "ready" | "failed"; issues: string[]; pdf: boolean; cost: number }>> {
  try {
    const version = await tailorResume(getDb(), id.parse(jobId));
    return {
      ok: true,
      status: version.status,
      issues: version.issues,
      pdf: version.pdfPath !== null,
      cost: version.cost,
    };
  } catch (error) {
    return toError(error);
  } finally {
    revalidatePath("/", "layout");
  }
}

export async function addCoverLetterAction(versionId: number): Promise<Result> {
  try {
    await addCoverLetter(getDb(), id.parse(versionId));
    return { ok: true };
  } catch (error) {
    return toError(error);
  } finally {
    // A rejected letter still cost something.
    revalidatePath("/", "layout");
  }
}

/** My edit to one line. Checked against its source, then saved as a new version with a new PDF. */
export async function editResumeLineAction(
  versionId: number,
  sourceId: string,
  text: string,
): Promise<Result<{ versionId: number; pdf: boolean }>> {
  try {
    const version = await editResumeLine(getDb(), id.parse(versionId), {
      sourceId: z.string().min(1).parse(sourceId),
      text: z.string().parse(text),
    });
    return { ok: true, versionId: version.id, pdf: version.pdfPath !== null };
  } catch (error) {
    return toError(error);
  } finally {
    revalidatePath("/", "layout");
  }
}
