"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { setJobStatus } from "@/app/jobs/actions";
import { Button } from "./ui/button";

type Status = Parameters<typeof setJobStatus>[1];
const DONE = { new: "Moved back to new", shortlisted: "Shortlisted", skipped: "Skipped" };

/** Shortlist and Skip, with an undo. A button that wouldn't change anything takes the choice back. */
export function ReviewButtons({ jobId, status, title }: { jobId: number; status: string; title: string }) {
  const [saving, startSaving] = useTransition();

  const save = (next: Status, undo?: Status) =>
    startSaving(async () => {
      try {
        await setJobStatus(jobId, next);
        toast.success(DONE[next], {
          description: title,
          action: undo && { label: "Undo", onClick: () => save(undo) },
        });
      } catch {
        toast.error("Not saved. Check the terminal running JobPilot for the error.");
      }
    });

  const before: Status = status === "shortlisted" || status === "skipped" ? status : "new";
  return (
    <>
      {status !== "shortlisted" && (
        <Button size="sm" variant="outline" disabled={saving} onClick={() => save("shortlisted", before)}>
          Shortlist
        </Button>
      )}
      {status !== "skipped" && status !== "filtered" && status !== "too_old" && (
        <Button size="sm" variant="ghost" disabled={saving} onClick={() => save("skipped", before)}>
          Skip
        </Button>
      )}
      {status !== "new" && (
        <Button size="sm" variant="ghost" disabled={saving} onClick={() => save("new")}>
          Back to new
        </Button>
      )}
    </>
  );
}
