"use client";

import { LinkIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readJobLink } from "../actions";
import { showJobScore } from "./score-job";

/**
 * For excerpts: the address of the employer's posting, the page I land on after
 * Apply. JobPilot reads it through the job board's API, or the page's job data.
 */
export function PasteLink({ jobId }: { jobId: number }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [saving, startSaving] = useTransition();

  const save = () =>
    startSaving(async () => {
      try {
        const result = await readJobLink(jobId, url);
        if (!result.ok) return void toast.error(result.error);
        setUrl("");
        toast.success("Full description saved");
        showJobScore(result.scoring);
        if (result.jobId !== jobId) router.push(`/jobs/${result.jobId}`);
      } catch {
        toast.error("Not saved. Check the terminal running JobPilot for the error.");
      }
    });

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label htmlFor="posting-link" className="block text-small font-medium text-foreground">
        Employer&apos;s posting link
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="posting-link"
          type="url"
          inputMode="url"
          placeholder="https://…"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          className="min-w-0 flex-1 basis-60"
        />
        <Button type="submit" size="sm" disabled={saving || url.trim().length === 0} className="self-center">
          <LinkIcon aria-hidden /> {saving ? "Reading and scoring…" : "Get full description"}
        </Button>
      </div>
      <p className="text-small">
        Open Apply on Adzuna, then copy the address of the employer&apos;s page you land on. The job is scored again
        with the full text (about a tenth of a cent).
      </p>
    </form>
  );
}
