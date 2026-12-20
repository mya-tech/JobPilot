import type { Metadata } from "next";
import { EmptyState, Page } from "@/components/page";

export const metadata: Metadata = { title: "Manual queue" };

export default function QueuePage() {
  return (
    <Page title="Manual queue" description="Jobs that are ready for you to apply to yourself.">
      <EmptyState>The queue is empty.</EmptyState>
    </Page>
  );
}
