import { existsSync } from "node:fs";
import { join } from "node:path";
import { getRepoRoot } from "./paths";

/** Reads a variable from the environment or .env.local. Empty counts as missing. */
export function getEnv(name: string): string | undefined {
  const file = join(getRepoRoot(), ".env.local");
  // Variables that are already set win over the file.
  if (existsSync(file)) process.loadEnvFile(file);
  return process.env[name]?.trim() || undefined;
}
