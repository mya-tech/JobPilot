import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getEnv } from "./env";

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
  return resolve(getRepoRoot(), getEnv("JOBPILOT_DATA_DIR") ?? "storage");
}

export const getDbPath = () => join(getDataDir(), "jobpilot.db");
export const getMigrationsDir = () => join(getRepoRoot(), "core", "drizzle");
