"use client";

import type { RunProgress } from "@jobpilot/core/runs";
import type { ScoringEstimate, ScoringStats } from "@jobpilot/core/scoring";
import { LoaderCircleIcon, SparklesIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { getScoringEstimate } from "@/app/jobs/actions";
import { formatCost } from "./money";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
} from "./ui/alert-dialog";
import { Button } from "./ui/button";
import { useRun } from "./use-run";

const jobs = (count: number) => `${count} ${count === 1 ? "job" : "jobs"}`;

export function showScoringResult({ ai, free, failed, cost, estimatedCost, stopped }: ScoringStats) {
  const summary = `Scored ${jobs(ai + free)} for ${formatCost(cost)}`;
  if (stopped) toast.warning(summary, { description: `${stopped}.` });
  else if (failed > 0) toast.warning(summary, { description: `${jobs(failed)} got an unusable answer. Score again to retry.` });
  else toast.success(summary, { description: `The estimate was ${formatCost(estimatedCost)}.` });
}

/** Always shows the estimated cost first. Nothing is sent before I confirm. */
export function ScoreButton({ initial, missingKey }: { initial: RunProgress | null; missingKey: string | null }) {
  const { running, progress, start } = useRun("/api/score", initial, showScoringResult);
  const [estimate, setEstimate] = useState<ScoringEstimate | null>(null);
  const [loading, setLoading] = useState(false);

  async function open() {
    setLoading(true);
    try {
      const result = await getScoringEstimate();
      if (!result.ok) toast.error(result.error);
      else if (result.estimate.ai + result.estimate.free === 0) toast.success("Every job is already scored");
      else setEstimate(result.estimate);
    } catch {
      toast.error("The cost couldn't be estimated. Check the terminal running JobPilot for the error.");
    }
    setLoading(false);
  }

  if (missingKey && !running) {
    return (
      <div className="flex flex-col items-end gap-1">
        <Button variant="outline" disabled aria-describedby="score-key">
          <SparklesIcon aria-hidden /> Score jobs
        </Button>
        <p id="score-key" className="max-w-48 text-right text-xs text-muted-foreground">
          Add {missingKey} to .env.local, then reload
        </p>
      </div>
    );
  }
  return (
    <>
      <Button variant="outline" onClick={open} disabled={running || loading}>
        {running ? <LoaderCircleIcon aria-hidden className="animate-spin" /> : <SparklesIcon aria-hidden />}
        {running ? `Scoring…${progress ? ` ${progress.done}/${progress.total}` : ""}` : "Score jobs"}
      </Button>
      <EstimateDialog
        estimate={estimate}
        onCancel={() => setEstimate(null)}
        onConfirm={() => {
          setEstimate(null);
          void start();
        }}
      />
    </>
  );
}

/** The cost, the model and the month's budget, before anything is sent. */
export function EstimateDialog({
  estimate,
  onCancel,
  onConfirm,
  confirmLabel = "Score",
}: {
  estimate: ScoringEstimate | null;
  onCancel: () => void;
  onConfirm: () => void;
  confirmLabel?: string;
}) {
  const left = estimate ? Math.max(0, estimate.budget - estimate.spent) : 0;
  return (
    <AlertDialog open={estimate !== null} onOpenChange={(isOpen) => !isOpen && onCancel()}>
      {estimate && (
        <AlertDialogContent title={`${jobs(estimate.ai)} ≈ ${formatCost(estimate.cost)}`}>
          <AlertDialogDescription asChild>
            <div className="mt-2 space-y-2 text-small text-muted-foreground">
              {estimate.free > 0 && (
                <p>Also, {jobs(estimate.free)} with none of your skills: low score, no AI, free.</p>
              )}
              <p>With {estimate.model}.</p>
              <p>
                Spent this month: {formatCost(estimate.spent)} of {formatCost(estimate.budget)}.
              </p>
              {estimate.cost > left && (
                <p className="text-foreground">That&apos;s over the budget. Scoring stops when it&apos;s reached.</p>
              )}
              {estimate.missingKey && (
                <p className="text-foreground">Add {estimate.missingKey} to .env.local first.</p>
              )}
            </div>
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="ghost">Cancel</Button>
            </AlertDialogCancel>
            <Button disabled={estimate.missingKey !== null} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}
