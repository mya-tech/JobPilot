import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { pageHref, SETTINGS_GROUPS } from "../_shell/nav";
import { DefaultPageContent, getProfileDefault, loadKnowledge } from "../_shell/render";

type Params = { params: Promise<{ group: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { group } = await params;
  return { title: group === "profile" ? "Profile" : "Settings" };
}

/**
 * /settings/profile is the Profile area's home: its default page on a wide screen,
 * its list on a phone. Any other group alone opens its first page.
 */
export default async function SettingsGroup({ params }: Params) {
  const { group } = await params;
  if (group === "profile") return <DefaultPageContent path={getProfileDefault(loadKnowledge().gaps)} />;
  const first = SETTINGS_GROUPS.find((g) => g.slug === group)?.pages[0];
  if (!first) notFound();
  redirect(pageHref(first));
}
