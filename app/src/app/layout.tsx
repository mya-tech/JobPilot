import { getDb } from "@jobpilot/core/db";
import { listJobs } from "@jobpilot/core/jobs";
import { KnowledgeError, loadFullProfile } from "@jobpilot/core/knowledge/full";
import { isMissing } from "@jobpilot/core/knowledge/schema";
import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import { AppShell } from "@/components/sidebar";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "JobPilot", template: "%s · JobPilot" },
};

// Every page reads the database, so nothing can be rendered at build time.
export const dynamic = "force-dynamic";

/** My name for the profile row, or null while the profile is missing or broken. */
function getProfileName(): string | null {
  try {
    const { basics } = loadFullProfile();
    const name = isMissing(basics.preferredName) ? basics.name : basics.preferredName;
    return isMissing(name) ? null : (name ?? null);
  } catch (error) {
    if (error instanceof KnowledgeError) return null;
    throw error;
  }
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const recentJobs = listJobs(getDb())
    .slice(0, 10)
    .map(({ id, title, company }) => ({ id, title, company }));

  return (
    // next-themes sets the class on <html> before React loads.
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" disableTransitionOnChange>
          <AppShell recentJobs={recentJobs} name={getProfileName()}>
            {children}
          </AppShell>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
