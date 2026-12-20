import { getDb } from "@jobpilot/core/db";
import { KnowledgeError } from "@jobpilot/core/knowledge/full";
import { getRunProgress, RunAlreadyRunningError } from "@jobpilot/core/runs";
import { MissingKeyError, runScoring } from "@jobpilot/core/scoring";

/** Progress of the running scoring, or null. */
export function GET() {
  return Response.json(getRunProgress(getDb(), "score"));
}

/** Scores every job that needs it, and answers when it's done. Costs money. */
export async function POST(request: Request) {
  // Other websites open in the browser must not be able to spend my money.
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    return Response.json(await runScoring(getDb()));
  } catch (error) {
    const expected = [RunAlreadyRunningError, MissingKeyError, KnowledgeError];
    if (!expected.some((type) => error instanceof type)) throw error;
    return Response.json({ error: (error as Error).message }, { status: 409 });
  }
}
