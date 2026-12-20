import { getDb } from "@jobpilot/core/db";
import { getSettings } from "@jobpilot/core/settings";
import type { Metadata } from "next";
import { Page } from "@/components/page";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Page title="Settings" description="Changes apply to the next run.">
      <SettingsForm initial={getSettings(getDb())} />
    </Page>
  );
}
