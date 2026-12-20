import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { seedCompanies } from "../companies/seed";
import { getDbPath, getMigrationsDir } from "../paths";
import { openDb } from "./client";

const path = getDbPath();
const db = openDb(path);
migrate(db, { migrationsFolder: getMigrationsDir() });
const seeded = seedCompanies(db);
if (seeded > 0) console.log(`Watchlist: added ${seeded} companies from data/companies.json`);
db.$client.close();
console.log(`Database ready: ${path}`);
