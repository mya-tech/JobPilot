import { getDb } from "@jobpilot/core/db";
import { KnowledgeError } from "@jobpilot/core/knowledge/full";
import { getRunProgress, RunAlreadyRunningError } from "@jobpilot/core/runs";
import { runScoring } from "@jobpilot/core/scoring";
import { UnknownModelError } from "@jobpilot/core/scoring/cost";
import { MissingKeyError } from "@jobpilot/core/scoring/providers";

/** Progress of the running scoring, or null. */
export function GET() {
  return Response.json(getRunProgress(getDb(), "score"));
}

/**
 * Scores every job that needs it, and answers when it's done. Costs money.
 * With ?rescore=1, also the open jobs already scored, after a profile change.
 */
export async function POST(request: Request) {
  // Other websites open in the browser must not be able to spend my money.
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const rescore = new URL(request.url).searchParams.get("rescore") === "1";
    return Response.json(await runScoring(getDb(), { rescore }));
  } catch (error) {
    const expected = [RunAlreadyRunningError, MissingKeyError, KnowledgeError, UnknownModelError];
    if (!expected.some((type) => error instanceof type)) throw error;
    return Response.json({ error: (error as Error).message }, { status: 409 });
  }
}
