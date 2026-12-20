import type { Metadata } from "next";
import { EmptyState, Page } from "@/components/page";

export const metadata: Metadata = { title: "Profile" };

export default function ProfilePage() {
  return (
    <Page title="Profile" description="The facts JobPilot can use about you.">
      <EmptyState>No profile loaded yet.</EmptyState>
    </Page>
  );
}
