import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client";
import { type ACTORS, applicationEvents, applications, changeLog, jobs, SENT_STATUSES } from "../db/schema";
import { toDateInput } from "../time";

export class AlreadyAppliedError extends Error {}
export class NothingToUndoError extends Error {}

export const markAppliedSchema = z.strictObject({
  /** A day in Toronto, as YYYY-MM-DD. */
  date: z.iso.date().refine((date) => date <= toDateInput(new Date()), "Can't be in the future"),
  note: z.string().trim().max(2000),
});

/**
 * Records that I applied outside JobPilot. Always on the main job, never on its
 * copy from another source, so it blocks both.
 */
export function markApplied(db: Db, jobId: number, input: unknown): void {
  const { date, note } = markAppliedSchema.parse(input);
  const now = new Date();
  // Noon UTC is the same day in Toronto.
  const submittedAt = date === toDateInput(now) ? now : new Date(`${date}T12:00:00Z`);

  db.transaction(
    (tx) => {
      const clicked = tx.select().from(jobs).where(eq(jobs.id, jobId)).get();
      const job = clicked?.duplicateOfId
        ? tx.select().from(jobs).where(eq(jobs.id, clicked.duplicateOfId)).get()
        : clicked;
      if (!job) throw new Error("This job doesn't exist");
      if (getApplication(tx, job.id)) throw new AlreadyAppliedError("You already applied to this job");

      const values = {
        mode: "manual" as const,
        status: "applied" as const,
        submittedAt,
        manualReason: null,
        // Postings get deleted, so keep what this one said.
        snapshot: {
          title: job.title,
          company: job.company,
          location: job.location,
          url: job.url,
          descriptionText: job.descriptionText,
        },
      };
      // One row per job: reuse the one a dry-run may have left.
      const draft = tx.select().from(applications).where(eq(applications.jobId, job.id)).get();
      const { id } = draft
        ? tx.update(applications).set(values).where(eq(applications.id, draft.id)).returning().get()
        : tx
            .insert(applications)
            .values({ ...values, jobId: job.id, companyKey: job.companyKey })
            .returning()
            .get();
      tx.insert(applicationEvents)
        .values({ applicationId: id, status: "applied", note: note || null, createdAt: submittedAt })
        .run();
    },
    { behavior: "immediate" },
  );
}

/**
 * Fixes a misclick on "Mark as applied". Only for applications I recorded myself:
 * one that JobPilot sent really is with the employer. The change log keeps a copy.
 */
export function undoApplied(db: Db, jobId: number, actor: (typeof ACTORS)[number]): void {
  db.transaction(
    (tx) => {
      const application = tx
        .select()
        .from(applications)
        .where(
          and(eq(applications.jobId, jobId), eq(applications.mode, "manual"), eq(applications.status, "applied")),
        )
        .get();
      if (!application) throw new NothingToUndoError("There is no manual application to undo");
      const events = tx
        .select()
        .from(applicationEvents)
        .where(eq(applicationEvents.applicationId, application.id))
        .all();
      tx.insert(changeLog).values({ actor, action: "undo_applied", before: { application, events } }).run();
      // Its events are deleted with it.
      tx.delete(applications).where(eq(applications.id, application.id)).run();
    },
    { behavior: "immediate" },
  );
}

/** The application that was sent for this job, if any, with its note. */
export const getApplication = (db: Pick<Db, "select">, jobId: number) =>
  db
    .select({
      status: applications.status,
      mode: applications.mode,
      submittedAt: applications.submittedAt,
      note: applicationEvents.note,
    })
    .from(applications)
    .leftJoin(applicationEvents, eq(applicationEvents.applicationId, applications.id))
    .where(and(eq(applications.jobId, jobId), inArray(applications.status, [...SENT_STATUSES])))
    .orderBy(applicationEvents.id)
    .get();
