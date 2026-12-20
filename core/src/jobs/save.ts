import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Db } from "../db/client";
import { jobs } from "../db/schema";
import type { Settings } from "../settings/schema";
import type { NormalizedJob } from "../sources/normalize";
import { toCompanyKey } from "../text";
import { isSameJob } from "./dedupe";
import { matchesFilters } from "./filters";

export interface SaveResult {
  new: number;
  updated: number;
  closed: number;
}

/**
 * Saves one company's whole board: adds new matching jobs, updates known ones and
 * closes those that are gone. `board` has to be the full, unfiltered list, or jobs
 * would be closed only because a filter changed.
 */
export function saveBoard(
  db: Db,
  { company, source }: Pick<NormalizedJob, "company" | "source">,
  board: NormalizedJob[],
  filters: Settings["filters"],
  now = new Date(),
): SaveResult {
  const companyKey = toCompanyKey(company);

  return db.transaction(
    (tx) => {
      const result: SaveResult = { new: 0, updated: 0, closed: 0 };
      const known = new Map(
        tx
          .select()
          .from(jobs)
          .where(and(eq(jobs.companyKey, companyKey), eq(jobs.source, source)))
          .all()
          .map((row) => [row.externalId, row]),
      );
      const fromOtherSources = tx
        .select({ id: jobs.id, title: jobs.title, location: jobs.location })
        .from(jobs)
        .where(
          and(
            eq(jobs.companyKey, companyKey),
            ne(jobs.source, source),
            isNull(jobs.duplicateOfId),
            isNull(jobs.closedAt),
          ),
        )
        .all();

      for (const job of board) {
        const row = known.get(job.externalId);
        if (row) {
          known.delete(job.externalId);
          const changed =
            row.closedAt !== null ||
            (Object.keys(job) as (keyof NormalizedJob)[]).some(
              (key) => JSON.stringify(row[key]) !== JSON.stringify(job[key]),
            );
          if (!changed) continue;
          // firstSeenAt and my own status are left alone.
          tx.update(jobs).set({ ...job, closedAt: null }).where(eq(jobs.id, row.id)).run();
          result.updated++;
        } else if (matchesFilters(job, filters)) {
          const duplicateOfId = fromOtherSources.find((other) => isSameJob(job, other))?.id;
          const ats = source === "adzuna" || source === "manual" ? null : source;
          tx.insert(jobs).values({ ...job, companyKey, ats, duplicateOfId, firstSeenAt: now }).run();
          result.new++;
        }
      }

      const gone = [...known.values()].filter((row) => row.closedAt === null).map((row) => row.id);
      tx.update(jobs).set({ closedAt: now }).where(inArray(jobs.id, gone)).run();
      result.closed = gone.length;
      return result;
    },
    { behavior: "immediate" },
  );
}
