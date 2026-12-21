import { beforeEach, vi } from "vitest";

/**
 * Tests never use my real keys or the network. A key set to "" also stops
 * getEnv from loading the real one from .env.local. Tests set fake keys and pass
 * a fake fetch where they need them.
 */
const KEYS = ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "ADZUNA_APP_ID", "ADZUNA_APP_KEY"];
/** Tests find the example files in data/, wherever my own files are. */
process.env.JOBPILOT_KNOWLEDGE_DIR = "";
beforeEach(() => {
  for (const key of KEYS) process.env[key] = "";
  vi.stubGlobal("fetch", (input: unknown) => {
    throw new Error(`A test tried to reach the network: ${String(input)}`);
  });
});
