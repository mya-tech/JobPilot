import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { getRepoRoot } from "../paths";
import { answersSchema, profileSchema, storiesSchema } from "./schema";

/** A problem in one of my files, with a message that says how to fix it. */
export class KnowledgeError extends Error {}

export const getKnowledgeDir = () => join(getRepoRoot(), "data");

function load<T extends z.ZodType>(dir: string, name: string, schema: T): z.output<T> {
  const path = join(dir, `${name}.json`);
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new KnowledgeError(
      `${path} is missing. Copy ${name}.example.json to ${name}.json and fill it in with your own data.`,
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new KnowledgeError(`${path} is not valid JSON: ${(error as Error).message}`);
  }

  const result = schema.safeParse(json);
  if (result.success) return result.data;
  const problems = result.error.issues.map(
    ({ path: at, message }) => `- ${z.core.toDotPath(at) || "file"}: ${message}`,
  );
  throw new KnowledgeError(`${path} has errors:\n${problems.join("\n")}`);
}

/**
 * The whole profile, including excluded items and TODOs. Only for the Profile
 * page. Anything that writes to an employer uses getUsableProfile() instead.
 */
export const loadFullProfile = (dir = getKnowledgeDir()) => load(dir, "profile", profileSchema);
export const loadAnswers = (dir = getKnowledgeDir()) => load(dir, "answers", answersSchema);
export const loadStories = (dir = getKnowledgeDir()) => load(dir, "stories", storiesSchema);
