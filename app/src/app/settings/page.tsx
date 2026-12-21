import type { Metadata } from "next";
import { DefaultPageContent, SETTINGS_DEFAULT } from "./_shell/render";

export const metadata: Metadata = { title: "Settings" };

/**
 * Settings opens on Filters. On a phone, only the list of settings shows here
 * (see SettingsShell).
 */
export default function SettingsIndex() {
  return <DefaultPageContent path={SETTINGS_DEFAULT} />;
}
