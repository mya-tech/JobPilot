import { and, desc, eq } from "drizzle-orm";
import type { Db } from "./db/client";
import { type RUN_KINDS, runs } from "./db/schema";

type RunKind = (typeof RUN_KINDS)[number];

/** A run older than this was interrupted, e.g. the laptop went to sleep. */
export const STALE_AFTER_MS = 15 * 60_000;

export class RunAlreadyRunningError extends Error {}

/** What a run must keep in its stats to show its progress. */
export interface RunProgress {
  total: number;
  done: number;
  /** What is going on, when a route reports another kind of run. */
  label?: string;
}

/** Takes the write lock, so two processes can't both start the same kind of run. */
export function startRun(db: Db, kind: RunKind, stats: RunProgress): number {
  return db.transaction(
    (tx) => {
      const running = tx
        .select()
        .from(runs)
        .where(and(eq(runs.kind, kind), eq(runs.status, "running")))
        .all();
      for (const run of running) {
        if (Date.now() - run.startedAt.getTime() < STALE_AFTER_MS) {
          throw new RunAlreadyRunningError("This is already running");
        }
        tx.update(runs)
          .set({ status: "failed", error: "Interrupted", finishedAt: new Date() })
          .where(eq(runs.id, run.id))
          .run();
      }
      return tx
        .insert(runs)
        .values({ kind, startedAt: new Date(), status: "running", stats })
        .returning({ id: runs.id })
        .get().id;
    },
    { behavior: "immediate" },
  );
}

/** Progress of the run that is going on now, whoever started it. */
export function getRunProgress(db: Db, kind: RunKind): RunProgress | null {
  const run = db.select().from(runs).where(eq(runs.kind, kind)).orderBy(desc(runs.id)).limit(1).get();
  if (run?.status !== "running" || Date.now() - run.startedAt.getTime() > STALE_AFTER_MS) return null;
  const { done, total } = run.stats as RunProgress;
  return { done, total };
}
