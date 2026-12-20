import { existsSync, renameSync } from "node:fs";
import Database from "better-sqlite3";
import { getDbPath } from "../paths";

// Development only. The old file is renamed, not deleted, because it holds the
// history that stops JobPilot from applying twice.
if (process.env.NODE_ENV === "production") {
  throw new Error("db:reset is for development only");
}

const path = getDbPath();
if (existsSync(path)) {
  const sqlite = new Database(path, { timeout: 1000 });
  try {
    // Leaving WAL mode merges the -wal file, and fails if anyone else is connected.
    sqlite.pragma("journal_mode = DELETE");
  } catch (error) {
    console.error("The database is in use. Stop the app, worker and MCP server, then try again.");
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  } finally {
    sqlite.close();
  }
  const backup = `${path}.${new Date().toISOString().replaceAll(":", "-")}.bak`;
  renameSync(path, backup);
  console.log(`Old database kept at: ${backup}`);
}

await import("./migrate");
