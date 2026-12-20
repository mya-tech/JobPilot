import type { Metadata } from "next";
import { EmptyState, Page } from "@/components/page";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage() {
  return (
    <Page title="History" description="Everything that was sent to employers.">
      <EmptyState>No applications yet.</EmptyState>
    </Page>
  );
}
