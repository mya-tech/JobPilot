"use client";

import type { FetchStats } from "@jobpilot/core/fetch";
import type { RunProgress } from "@jobpilot/core/runs";
import { LoaderCircleIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useRun } from "@/components/use-run";

function showResult(result: FetchStats) {
  const summary = `${result.new} new, ${result.updated} updated, ${result.closed} closed, ${result.errors} ${result.errors === 1 ? "error" : "errors"}`;
  if (result.errors > 0) toast.warning(summary, { description: "See the watchlist for details." });
  else if (result.warnings.length > 0) toast.success(summary, { description: result.warnings.at(-1) });
  else toast.success(summary);
}

export function FetchButton({ initial }: { initial: RunProgress | null }) {
  const { running, progress, start } = useRun("/api/fetch", initial, showResult);
  return (
    <Button onClick={start} disabled={running}>
      {running ? <LoaderCircleIcon aria-hidden className="animate-spin" /> : <RefreshCwIcon aria-hidden />}
      {running ? `Fetching…${progress ? ` ${progress.done}/${progress.total}` : ""}` : "Fetch now"}
    </Button>
  );
}
