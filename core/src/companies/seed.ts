import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Db } from "../db/client";
import { ATS, companies } from "../db/schema";
import { getRepoRoot } from "../paths";
import { detectAts } from "../sources/detect";
import { webUrl } from "../sources/normalize";
import { toCompanyKey } from "../text";

export const companiesFileSchema = z.array(
  z.strictObject({
    name: z.string().min(1),
    careersUrl: webUrl,
    boost: z.number().positive().default(1),
    /** Only needed when it can't be read from the careers URL or page. */
    ats: z.enum(ATS).optional(),
  }),
);

const readCompaniesFile = (): unknown =>
  JSON.parse(readFileSync(join(getRepoRoot(), "data", "companies.json"), "utf8"));

/** Fills an empty watchlist from companies.json. After that, the database is what counts. */
export function seedCompanies(db: Db, file: () => unknown = readCompaniesFile): number {
  if (db.select().from(companies).limit(1).get()) return 0;
  const rows = companiesFileSchema.parse(file()).map(({ ats, ...company }) => ({
    ...company,
    companyKey: toCompanyKey(company.name),
    // Still unknown after this? The next fetch looks for it on the careers page.
    ...(ats ? { ats } : detectAts(company.careersUrl)),
  }));
  if (rows.length > 0) db.insert(companies).values(rows).run();
  return rows.length;
}
