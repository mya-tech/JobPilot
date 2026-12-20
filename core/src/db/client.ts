import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { getDbPath } from "../paths";
import * as schema from "./schema";

export function openDb(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  // The app, worker and MCP server share this file. busy_timeout comes first
  // because switching to WAL can itself have to wait for a lock.
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return drizzle(sqlite, { schema });
}

export type Db = ReturnType<typeof openDb>;

// Kept on globalThis so Next's hot reload doesn't open a new connection each time.
const globalStore = globalThis as typeof globalThis & { jobpilotDb?: Db };

export function getDb(): Db {
  return (globalStore.jobpilotDb ??= openDb(getDbPath()));
}
