"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { markJobApplied } from "../actions";

/** `today` comes from the server, as the date in Toronto. */
export function MarkApplied({ jobId, today }: { jobId: number; today: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [saving, startSaving] = useTransition();

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startSaving(async () => {
      try {
        const result = await markJobApplied(jobId, String(data.get("date")), String(data.get("note")));
        if (result.ok) toast.success("Marked as applied");
        else toast.error(result.error);
      } catch {
        toast.error("Not saved. Check the terminal running JobPilot for the error.");
      }
    });
  }

  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        Mark as applied
      </Button>
    );
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-small text-muted-foreground">
        For a job you applied to yourself. JobPilot will never apply to it again.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-date`}>Date you applied</Label>
        <Input id={`${id}-date`} name="date" type="date" required max={today} defaultValue={today} className="w-44" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-note`}>Note (optional)</Label>
        <Textarea id={`${id}-note`} name="note" maxLength={2000} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
