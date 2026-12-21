"use client";

import { SparklesIcon } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { formatCost } from "@/components/money";
import { Button } from "@/components/ui/button";
import { scoreJob } from "../actions";

/** Shows what one scoring gave, for this button and for a pasted description. */
export function showJobScore(result: Awaited<ReturnType<typeof scoreJob>>) {
  if (!result.ok) toast.error(result.error);
  else if (result.score === null) toast.warning(`Not scored: ${result.stopped ?? "unknown reason"}`);
  else toast.success(`Scored ${result.score}/100 for ${formatCost(result.cost)}`);
}

export function ScoreJob({ jobId, scored }: { jobId: number; scored: boolean }) {
  const [scoring, startScoring] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={scoring}
      onClick={() =>
        startScoring(async () => {
          try {
            showJobScore(await scoreJob(jobId));
          } catch {
            toast.error("This failed. Check the terminal running JobPilot for the error.");
          }
        })
      }
    >
      <SparklesIcon aria-hidden />
      {scoring ? "Scoring…" : scored ? "Score again" : "Score this job"}
    </Button>
  );
}
