import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { getDbPath, getMigrationsDir } from "../paths";
import { openDb } from "./client";

const path = getDbPath();
const db = openDb(path);
migrate(db, { migrationsFolder: getMigrationsDir() });
db.$client.close();
console.log(`Database ready: ${path}`);
