import type { Metadata } from "next";
import { EmptyState, Page } from "@/components/page";

export const metadata: Metadata = { title: "Today" };

export default function TodayPage() {
  return (
    <Page title="Today" description="What was applied, and what needs you.">
      <EmptyState>Nothing to show yet.</EmptyState>
    </Page>
  );
}
