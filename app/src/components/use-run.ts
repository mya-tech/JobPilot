"use client";

import type { RunProgress } from "@jobpilot/core/runs";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/**
 * Starts a long run through its route and follows its progress. `initial` is set
 * when one was already running as the page loaded.
 */
export function useRun<Stats extends object>(url: string, initial: RunProgress | null, onDone: (stats: Stats) => void) {
  const router = useRouter();
  const [running, setRunning] = useState(initial !== null);
  const [progress, setProgress] = useState(initial);
  /** While my own request runs, a gap between two steps (fetch, then scoring) isn't the end. */
  const posting = useRef(false);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(async () => {
      try {
        const latest: RunProgress | null = await (await fetch(url)).json();
        setProgress(latest);
        if (latest || posting.current) return;
        setRunning(false);
        router.refresh();
      } catch {
        // The app is restarting. The next tick tries again.
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [running, router, url]);

  /** `postUrl` starts a variant of the run, e.g. with a query string. Progress is still read from `url`. */
  async function start(postUrl = url) {
    posting.current = true;
    setRunning(true);
    setProgress(null);
    try {
      const result: Stats | { error: string } = await (await fetch(postUrl, { method: "POST" })).json();
      if ("error" in result) toast.error(result.error);
      else onDone(result);
    } catch {
      toast.error("This failed. Check the terminal running JobPilot for the error.");
    }
    posting.current = false;
    setRunning(false);
    router.refresh();
  }

  return { running, progress, start };
}
