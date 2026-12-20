import { getDb } from "@jobpilot/core/db";
import { runFetch } from "@jobpilot/core/fetch";
import { getRunProgress, RunAlreadyRunningError } from "@jobpilot/core/runs";

/** Progress of the running fetch, or null. */
export function GET() {
  return Response.json(getRunProgress(getDb(), "fetch"));
}

/**
 * Runs a fetch and answers when it's done. A route rather than a server action,
 * because a server action would block navigation until it finished.
 */
export async function POST(request: Request) {
  // Other websites open in the browser must not be able to start a fetch.
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    return Response.json(await runFetch(getDb()));
  } catch (error) {
    if (!(error instanceof RunAlreadyRunningError)) throw error;
    return Response.json({ error: error.message }, { status: 409 });
  }
}
