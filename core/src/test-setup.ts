import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, vi } from "vitest";
import { getRepoRoot } from "./paths";

/**
 * Tests never use my real keys or the network. A key set to "" also stops
 * getEnv from loading the real one from .env.local. Tests set fake keys and pass
 * a fake fetch where they need them.
 */
const KEYS = ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "ADZUNA_APP_ID", "ADZUNA_APP_KEY"];
/**
 * Tests read copies of the example files, never my own data/, and write files
 * (PDFs) to a temporary folder, never to storage/.
 */
const knowledge = mkdtempSync(join(tmpdir(), "jobpilot-knowledge-"));
for (const name of ["profile", "answers", "stories"]) {
  const example = join(getRepoRoot(), "data", `${name}.example.json`);
  copyFileSync(example, join(knowledge, `${name}.json`));
  copyFileSync(example, join(knowledge, `${name}.example.json`));
}
copyFileSync(join(getRepoRoot(), "data", "resume-rules.md"), join(knowledge, "resume-rules.md"));
process.env.JOBPILOT_KNOWLEDGE_DIR = knowledge;
process.env.JOBPILOT_DATA_DIR = mkdtempSync(join(tmpdir(), "jobpilot-storage-"));
beforeEach(() => {
  for (const key of KEYS) process.env[key] = "";
  vi.stubGlobal("fetch", (input: unknown) => {
    throw new Error(`A test tried to reach the network: ${String(input)}`);
  });
});
