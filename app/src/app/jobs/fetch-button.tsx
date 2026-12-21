"use client";

import type { FetchStats } from "@jobpilot/core/fetch";
import type { RunProgress } from "@jobpilot/core/runs";
import type { AutoScoring } from "@jobpilot/core/scoring";
import { LoaderCircleIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRun } from "@/components/use-run";

import { formatCost } from "@/components/money";
import { describeBySource } from "@/components/sources";

/** "· 12 scored for $0.01", or why they weren't. */
function describeScoring(scoring: AutoScoring | null) {
  if (!scoring) return "";
  if ("skipped" in scoring) return ` · ${scoring.skipped}`;
  const { ai, free, stopped, cost } = scoring.stats;
  return ` · ${ai + free} scored for ${formatCost(cost)}${stopped ? ` (${stopped})` : ""}`;
}

function showResult(result: FetchStats & { scoring: AutoScoring | null }) {
  const errors = `${result.errors} ${result.errors === 1 ? "error" : "errors"}`;
  const tooOld = result.tooOld > 0 ? `, ${result.tooOld} too old` : "";
  const bySource = describeBySource(result.newBySource);
  const discovered =
    result.discovered.length > 0
      ? ` · ${result.discovered.length} ${result.discovered.length === 1 ? "board" : "boards"} found: ${result.discovered.join(", ")}`
      : "";
  const pages =
    (result.fromCareerPages ?? 0) > 0 ? ` · ${result.fromCareerPages} full descriptions from careers pages` : "";
  const summary = `${result.new} new${bySource && ` (${bySource})`}, ${result.updated} updated, ${result.closed} closed${tooOld}, ${errors}${discovered}${pages}${describeScoring(result.scoring)}`;
  if (result.errors > 0) toast.warning(summary, { description: "See the watchlist for details." });
  else if (result.warnings.length > 0) toast.success(summary, { description: result.warnings.at(-1) });
  else toast.success(summary);
}

export function FetchButton({ initial }: { initial: RunProgress | null }) {
  const { running, progress, start } = useRun("/api/fetch", initial, showResult);
  return (
    <Button onClick={() => void start()} disabled={running}>
      {running ? <LoaderCircleIcon aria-hidden className="animate-spin" /> : <RefreshCwIcon aria-hidden />}
      {running ? `${progress?.label ?? "Fetching"}…${progress ? ` ${progress.done}/${progress.total}` : ""}` : "Fetch now"}
    </Button>
  );
}
