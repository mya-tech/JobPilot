import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { getMigrationsDir } from "../paths";
import { openDb } from "./client";

/** A fresh in-memory database with the real migrations applied. */
export function createTestDb() {
  const db = openDb(":memory:");
  migrate(db, { migrationsFolder: getMigrationsDir() });
  return db;
}
