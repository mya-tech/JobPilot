import { getDb } from "@jobpilot/core/db";
import { runFetch } from "@jobpilot/core/fetch";
import { getRunProgress, RunAlreadyRunningError } from "@jobpilot/core/runs";
import { scoreAfterFetch } from "@jobpilot/core/scoring";

/** True while the new jobs of a fetch started here are being scored. */
let scoringNewJobs = false;

/** Progress of the running fetch, then of the scoring of its new jobs, or null. */
export function GET() {
  const db = getDb();
  const fetching = getRunProgress(db, "fetch");
  if (fetching || !scoringNewJobs) return Response.json(fetching);
  const scoring = getRunProgress(db, "score");
  return Response.json(scoring && { ...scoring, label: "Scoring" });
}

/**
 * Runs a fetch, scores its new jobs if Settings say so, and answers when both are
 * done. A route rather than a server action, because a server action would block
 * navigation until it finished.
 */
export async function POST(request: Request) {
  // Other websites open in the browser must not be able to start a fetch, or spend money.
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const db = getDb();
  try {
    const stats = await runFetch(db);
    scoringNewJobs = true;
    try {
      return Response.json({ ...stats, scoring: await scoreAfterFetch(db, [...stats.newJobIds, ...stats.rescoreJobIds]) });
    } finally {
      scoringNewJobs = false;
    }
  } catch (error) {
    if (!(error instanceof RunAlreadyRunningError)) throw error;
    return Response.json({ error: error.message }, { status: 409 });
  }
}
