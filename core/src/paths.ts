import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The repo root, found from this file's location. Never uses process.cwd():
 * the app, worker and MCP server all start from different folders.
 */
export function getRepoRoot(): string {
  const start = dirname(fileURLToPath(import.meta.url));
  for (let dir = start; ; dir = dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).name === "jobpilot") {
      return dir;
    }
    if (dir === dirname(dir)) throw new Error(`JobPilot repo root not found above ${start}`);
  }
}

/** Where the database, PDFs and screenshots live. */
export function getDataDir(): string {
  const root = getRepoRoot();
  const envFile = join(root, ".env.local");
  // Variables that are already set win over the file.
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return resolve(root, process.env.JOBPILOT_DATA_DIR || "storage");
}

export const getDbPath = () => join(getDataDir(), "jobpilot.db");
export const getMigrationsDir = () => join(getRepoRoot(), "core", "drizzle");
