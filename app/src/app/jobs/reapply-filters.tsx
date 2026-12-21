"use client";

import type { FilterChanges } from "@jobpilot/core/jobs/review";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { applyFilters, previewFilterChanges } from "./actions";

function JobList({ label, jobs }: { label: string; jobs: FilterChanges["skip"] }) {
  if (jobs.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer text-foreground">
        {jobs.length} {label}
      </summary>
      <ul className="mt-2 max-h-48 list-disc space-y-1 overflow-y-auto pl-5">
        {jobs.map((job) => (
          <li key={job.id}>
            {job.title}, {job.company}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ReapplyFilters() {
  const [preview, setPreview] = useState<FilterChanges | null>(null);
  const [working, startWorking] = useTransition();

  const run = (action: () => Promise<void>) =>
    startWorking(async () => {
      try {
        await action();
      } catch {
        toast.error("This failed. Check the terminal running JobPilot for the error.");
      }
    });

  const open = () =>
    run(async () => {
      const changes = await previewFilterChanges();
      if (changes.skip.length + changes.tooOld.length + changes.restore.length > 0) setPreview(changes);
      else toast.success("Nothing to change. Every job already follows your filters.");
    });

  const apply = () =>
    run(async () => {
      const { skipped, tooOld, restored } = await applyFilters();
      setPreview(null);
      toast.success(`${skipped} skipped, ${tooOld} too old, ${restored} brought back`);
    });

  return (
    <>
      <Button variant="outline" onClick={open} disabled={working}>
        Re-apply filters
      </Button>
      <AlertDialog open={preview !== null} onOpenChange={(isOpen) => !isOpen && setPreview(null)}>
        {preview && (
          <AlertDialogContent title="Re-apply filters">
            <AlertDialogDescription asChild>
              <div className="mt-2 space-y-3 text-small text-muted-foreground">
                <JobList label="to skip (filters)" jobs={preview.skip} />
                <JobList label="to skip (too old)" jobs={preview.tooOld} />
                <JobList label="to bring back" jobs={preview.restore} />
                <p>
                  Nothing is deleted. Jobs you applied to, shortlisted, skipped or added yourself stay as they are.
                </p>
              </div>
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel asChild>
                <Button variant="ghost" disabled={working}>
                  Cancel
                </Button>
              </AlertDialogCancel>
              <Button onClick={apply} disabled={working}>
                {working ? "Applying…" : "Apply"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  );
}
