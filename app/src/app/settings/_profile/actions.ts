"use server";

import { getDb } from "@jobpilot/core/db";
import {
  deleteProfileItem,
  deleteStory,
  type FieldIssue,
  KnowledgeValidationError,
  LIST_SECTIONS,
  moveProfileItem,
  moveStory,
  saveAnswer,
  saveBasics,
  saveLanguages,
  saveProfileItem,
  saveSkills,
  saveStory,
} from "@jobpilot/core/knowledge/edit";
import { KnowledgeError } from "@jobpilot/core/knowledge/full";
import { estimateScoring, type ScoringEstimate } from "@jobpilot/core/scoring";
import { UnknownModelError } from "@jobpilot/core/scoring/cost";
import { HttpError } from "@jobpilot/core/sources/http";
import { revalidatePath } from "next/cache";
import { z } from "zod";

export type SaveResult = { ok: true; id?: string } | { ok: false; error: string; issues: FieldIssue[] };

const section = z.enum(LIST_SECTIONS);
const id = z.string().min(1);
const offset = z.union([z.literal(-1), z.literal(1)]);

/**
 * Field problems come back to the form. A broken file comes back as a message.
 * Anything else is a bug, and is thrown. The whole layout is refreshed: the sidebar
 * shows my name, and the Gaps panel has to follow.
 */
function save(write: () => string | void): SaveResult {
  try {
    const savedId = write();
    revalidatePath("/", "layout");
    return savedId ? { ok: true, id: savedId } : { ok: true };
  } catch (error) {
    if (error instanceof KnowledgeValidationError) {
      return { ok: false, error: "Not saved. Fix the fields in red.", issues: error.issues };
    }
    if (error instanceof KnowledgeError || error instanceof z.ZodError) {
      return { ok: false, error: error.message, issues: [] };
    }
    throw error;
  }
}

export async function saveItem(kind: unknown, item: unknown): Promise<SaveResult> {
  return save(() => saveProfileItem(getDb(), section.parse(kind), item));
}

export async function deleteItem(kind: unknown, itemId: unknown): Promise<SaveResult> {
  return save(() => deleteProfileItem(getDb(), section.parse(kind), id.parse(itemId)));
}

export async function moveItem(kind: unknown, itemId: unknown, by: unknown): Promise<SaveResult> {
  return save(() => moveProfileItem(getDb(), section.parse(kind), id.parse(itemId), offset.parse(by)));
}

export async function saveBasicsAction(basics: unknown): Promise<SaveResult> {
  return save(() => saveBasics(getDb(), basics));
}

export async function saveLanguagesAction(languages: unknown): Promise<SaveResult> {
  return save(() => saveLanguages(getDb(), languages));
}

export async function saveSkillsAction(skills: unknown): Promise<SaveResult> {
  return save(() => saveSkills(getDb(), skills));
}

export async function saveAnswerAction(key: unknown, answer: unknown): Promise<SaveResult> {
  return save(() => saveAnswer(getDb(), id.parse(key), answer));
}

export async function saveStoryAction(story: unknown): Promise<SaveResult> {
  return save(() => saveStory(getDb(), story));
}

export async function deleteStoryAction(storyId: unknown): Promise<SaveResult> {
  return save(() => deleteStory(getDb(), id.parse(storyId)));
}

export async function moveStoryAction(storyId: unknown, by: unknown): Promise<SaveResult> {
  return save(() => moveStory(getDb(), id.parse(storyId), offset.parse(by)));
}

/** Free: nothing about me or the jobs is sent. */
export async function getRescoreEstimate(): Promise<{ ok: true; estimate: ScoringEstimate } | { ok: false; error: string }> {
  try {
    return { ok: true, estimate: await estimateScoring(getDb(), undefined, undefined, { rescore: true }) };
  } catch (error) {
    if (error instanceof HttpError) {
      return { ok: false, error: "OpenRouter's price list couldn't be read. Is the internet connection working?" };
    }
    if (error instanceof KnowledgeError || error instanceof UnknownModelError) return { ok: false, error: error.message };
    throw error;
  }
}
