"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { retryJobScore } from "../actions";

export function RetryScore({ jobId }: { jobId: number }) {
  const [saving, startSaving] = useTransition();
  return (
    <Button
      variant="outline"
      className="mt-3"
      disabled={saving}
      onClick={() =>
        startSaving(async () => {
          try {
            await retryJobScore(jobId);
            toast.success("It will be scored in the next run");
          } catch {
            toast.error("Not saved. Check the terminal running JobPilot for the error.");
          }
        })
      }
    >
      Try again
    </Button>
  );
}
