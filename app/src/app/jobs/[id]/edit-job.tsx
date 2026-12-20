"use client";

import type { JobDetails } from "@jobpilot/core/jobs/manual";
import { useId, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { editJob } from "../actions";

/** For jobs saved from a link JobPilot can't read. */
export function EditJob({ jobId, details }: { jobId: number; details: JobDetails }) {
  const id = useId();
  const [saving, startSaving] = useTransition();

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name));
    startSaving(async () => {
      try {
        const result = await editJob(jobId, {
          title: text("title"),
          company: text("company"),
          location: text("location"),
          remote: data.get("remote") === "on",
          description: text("description"),
        });
        if (result.ok) toast.success("Job saved");
        else toast.error(result.error);
      } catch {
        toast.error("Not saved. Check the terminal running JobPilot for the error.");
      }
    });
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {(["title", "company", "location"] as const).map((name) => (
        <div key={name} className="space-y-1.5">
          <Label htmlFor={`${id}-${name}`} className="capitalize">
            {name}
          </Label>
          <Input id={`${id}-${name}`} name={name} required={name !== "location"} defaultValue={details[name]} />
        </div>
      ))}
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="remote" defaultChecked={details.remote} className="size-4 accent-brand" />
        Remote
      </label>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-description`}>Description</Label>
        <Textarea
          id={`${id}-description`}
          name="description"
          defaultValue={details.description}
          placeholder="Paste the job description here, so the job can be scored later"
          className="max-h-96 min-h-32"
        />
      </div>
      <Button type="submit" disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
