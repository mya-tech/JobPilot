"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { undoJobApplied } from "../actions";

export function UndoApplied({ jobId }: { jobId: number }) {
  const [saving, startSaving] = useTransition();

  const undo = () =>
    startSaving(async () => {
      try {
        const result = await undoJobApplied(jobId);
        if (result.ok) toast.success("No longer marked as applied");
        else toast.error(result.error);
      } catch {
        toast.error("Not saved. Check the terminal running JobPilot for the error.");
      }
    });

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" className="mt-3" disabled={saving}>
          {saving ? "Undoing…" : "Undo applied"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent title="Undo applied?">
        <AlertDialogDescription className="mt-2 text-small text-muted-foreground">
          Only do this if you didn&apos;t apply. The date and note are removed, and JobPilot may suggest or apply to this
          job again.
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="ghost">Cancel</Button>
          </AlertDialogCancel>
          <AlertDialogCancel asChild>
            <Button variant="destructive" onClick={undo}>
              Undo applied
            </Button>
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
