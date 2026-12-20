"use client";

import type { FetchStats } from "@jobpilot/core/fetch";
import { LoaderCircleIcon, RefreshCwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type Progress = { done: number; total: number } | null;

/** `initial` is set when a fetch was already running as the page loaded. */
export function FetchButton({ initial }: { initial: Progress }) {
  const router = useRouter();
  const [running, setRunning] = useState(initial !== null);
  const [progress, setProgress] = useState<Progress>(initial);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      try {
        const latest: Progress = await (await fetch("/api/fetch")).json();
        setProgress(latest);
        if (latest) return;
        setRunning(false);
        router.refresh();
      } catch {
        // The app is restarting. The next tick tries again.
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [running, router]);

  async function start() {
    setRunning(true);
    setProgress(null);
    try {
      const response = await fetch("/api/fetch", { method: "POST" });
      const result: FetchStats | { error: string } = await response.json();
      if ("error" in result) {
        toast.error(result.error);
      } else {
        const summary = `${result.new} new, ${result.updated} updated, ${result.closed} closed, ${result.errors} ${result.errors === 1 ? "error" : "errors"}`;
        if (result.errors > 0) toast.warning(summary, { description: "See the watchlist for details." });
        else if (result.warnings.length > 0) toast.success(summary, { description: result.warnings.at(-1) });
        else toast.success(summary);
      }
    } catch {
      toast.error("The fetch failed. Check the terminal running JobPilot for the error.");
    }
    setRunning(false);
    router.refresh();
  }

  return (
    <Button onClick={start} disabled={running}>
      {running ? <LoaderCircleIcon aria-hidden className="animate-spin" /> : <RefreshCwIcon aria-hidden />}
      {running ? `Fetching…${progress ? ` ${progress.done}/${progress.total}` : ""}` : "Fetch now"}
    </Button>
  );
}
