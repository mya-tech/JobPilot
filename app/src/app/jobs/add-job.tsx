"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addJob } from "./actions";

export function AddJob() {
  const router = useRouter();
  const [adding, startAdding] = useTransition();

  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get("url"));
    startAdding(async () => {
      try {
        const response = await addJob(url);
        if (!response.ok) {
          toast.error(response.error);
          return;
        }
        const { id, result, problem } = response.job;
        if (result === "added") toast.success("Job added");
        else if (result === "already saved") toast.info("You already have this job");
        else toast.warning("Link saved. Fill in the job details.", { description: problem });
        router.push(`/jobs/${id}`);
      } catch {
        toast.error("Not added. Check the terminal running JobPilot for the error.");
      }
    });
  }

  return (
    <form onSubmit={add} className="flex gap-2 rounded-xl border p-3">
      <Input
        name="url"
        type="url"
        required
        aria-label="Job link"
        placeholder="Found a job elsewhere? Paste its link"
        className="min-w-0 flex-1"
      />
      <Button type="submit" variant="outline" disabled={adding}>
        {adding ? "Adding…" : "Add job"}
      </Button>
    </form>
  );
}
