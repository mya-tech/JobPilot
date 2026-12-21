import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findPage } from "../../_shell/nav";
import { SettingsPageContent } from "../../_shell/render";

type Params = { params: Promise<{ group: string; page: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { group, page } = await params;
  return { title: findPage(group, page)?.title ?? "Settings" };
}

export default async function SettingsPage({ params }: Params) {
  const { group, page } = await params;
  const info = findPage(group, page);
  if (!info) notFound();
  return <SettingsPageContent page={info} />;
}
