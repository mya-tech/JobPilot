import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { seedCompanies } from "../companies/seed";
import { getDbPath, getMigrationsDir } from "../paths";
import { resanitizeJobs } from "../tailoring/resanitize";
import { openDb } from "./client";

const path = getDbPath();
const db = openDb(path);
migrate(db, { migrationsFolder: getMigrationsDir() });
const seeded = seedCompanies(db);
if (seeded > 0) console.log(`Watchlist: added ${seeded} companies from data/companies.json`);
const cleaned = resanitizeJobs(db);
if (cleaned > 0) console.log(`Removed hidden text from ${cleaned} job descriptions`);
db.$client.close();
console.log(`Database ready: ${path}`);
