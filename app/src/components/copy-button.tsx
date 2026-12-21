"use client";

import { CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Copies plain text, e.g. a description to paste into a cover letter tool. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  }
  return (
    <Button size="sm" variant="ghost" onClick={copy} disabled={!text}>
      <CopyIcon aria-hidden /> {label}
    </Button>
  );
}
