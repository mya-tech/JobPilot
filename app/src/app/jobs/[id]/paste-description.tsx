"use client";

import { ClipboardPasteIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { pasteJobDescription } from "../actions";
import { showJobScore } from "./score-job";

/**
 * For excerpts: I copy the full text from the posting myself. JobPilot never
 * opens Adzuna's redirect pages to get it.
 */
export function PasteDescription({ jobId }: { jobId: number }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [saving, startSaving] = useTransition();

  const save = () =>
    startSaving(async () => {
      try {
        const result = await pasteJobDescription(jobId, text);
        if (!result.ok) return void toast.error(result.error);
        setOpen(false);
        setText("");
        toast.success("Description saved");
        showJobScore(result.scoring);
      } catch {
        toast.error("Not saved. Check the terminal running JobPilot for the error.");
      }
    });

  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <ClipboardPasteIcon aria-hidden /> Paste full description
      </Button>
    );
  }
  return (
    <div className="w-full space-y-2">
      <label htmlFor="pasted-description" className="text-small font-medium">
        Full description, copied from the posting
      </label>
      <Textarea
        id="pasted-description"
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="max-h-96 min-h-40"
        autoFocus
      />
      <p className="text-small text-muted-foreground">
        It replaces the excerpt, and the job is scored again with it (about a tenth of a cent).
      </p>
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={saving || text.trim().length === 0}>
          {saving ? "Saving and scoring…" : "Save and score"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
