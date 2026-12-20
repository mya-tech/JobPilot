import type { Metadata } from "next";
import { EmptyState, Page } from "@/components/page";

export const metadata: Metadata = { title: "Jobs" };

export default function JobsPage() {
  return (
    <Page title="Jobs" description="Every job found, best matches first.">
      <EmptyState>No jobs yet.</EmptyState>
    </Page>
  );
}
