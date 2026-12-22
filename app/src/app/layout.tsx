import { listChats } from "@jobpilot/core/chat";
import { getDb } from "@jobpilot/core/db";
import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import { getProfileNames } from "@/components/profile-name";
import { AppShell } from "@/components/sidebar";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "JobPilot", template: "%s · JobPilot" },
};

// Every page reads the database, so nothing can be rendered at build time.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const recentChats = listChats(getDb(), 30).map(({ id, title }) => ({ id, title }));

  return (
    // next-themes sets the class on <html> before React loads.
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" disableTransitionOnChange>
          <AppShell recentChats={recentChats} name={getProfileNames()?.full ?? null}>
            {children}
          </AppShell>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
