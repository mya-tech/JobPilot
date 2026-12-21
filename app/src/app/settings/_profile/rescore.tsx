"use client";

import type { RunProgress } from "@jobpilot/core/runs";
import type { ScoringEstimate, ScoringStats } from "@jobpilot/core/scoring";
import { LoaderCircleIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EstimateDialog, showScoringResult } from "@/components/score-button";
import { Button } from "@/components/ui/button";
import { useRun } from "@/components/use-run";
import { getRescoreEstimate } from "./actions";
import { IconButton, useProfileChanged } from "./fields";

/**
 * After a profile save: offers to score the open jobs again, against the new
 * profile. Never starts by itself: the cost is shown first.
 */
export function RescoreBar({ initial }: { initial: RunProgress | null }) {
  const { changed, setChanged } = useProfileChanged();
  const { running, progress, start } = useRun<ScoringStats>("/api/score", initial, showScoringResult);
  const [estimate, setEstimate] = useState<ScoringEstimate | null>(null);
  const [loading, setLoading] = useState(false);

  if (!changed && !running) return null;

  async function open() {
    setLoading(true);
    try {
      const result = await getRescoreEstimate();
      if (!result.ok) toast.error(result.error);
      else if (result.estimate.ai + result.estimate.free === 0) {
        toast.success("No open jobs to score again");
        setChanged(false);
      } else setEstimate(result.estimate);
    } catch {
      toast.error("The cost couldn't be estimated. Check the terminal running JobPilot for the error.");
    }
    setLoading(false);
  }

  return (
    <div
      role="status"
      className="sticky bottom-4 z-20 mt-8 flex items-center justify-between gap-3 rounded-full border bg-popover py-2 pr-2 pl-5 shadow-field"
    >
      <p className="min-w-0 text-small">
        {running
          ? `Scoring…${progress ? ` ${progress.done}/${progress.total}` : ""}`
          : "Profile changed: re-score jobs?"}
      </p>
      <div className="flex shrink-0 items-center gap-1">
        {running ? (
          <LoaderCircleIcon aria-hidden className="mr-3 size-4 animate-spin text-muted-foreground" />
        ) : (
          <>
            <Button size="sm" onClick={open} disabled={loading}>
              {loading ? "Estimating…" : "Re-score…"}
            </Button>
            <IconButton label="Not now" onClick={() => setChanged(false)}>
              <XIcon />
            </IconButton>
          </>
        )}
      </div>
      <EstimateDialog
        estimate={estimate}
        confirmLabel="Score again"
        onCancel={() => setEstimate(null)}
        onConfirm={() => {
          setEstimate(null);
          setChanged(false);
          void start("/api/score?rescore=1");
        }}
      />
    </div>
  );
}
