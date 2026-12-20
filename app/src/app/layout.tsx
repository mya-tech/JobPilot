import { getDb } from "@jobpilot/core/db";
import { listJobs } from "@jobpilot/core/jobs";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Sidebar } from "@/components/sidebar";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: { default: "JobPilot", template: "%s · JobPilot" },
};

// Every page reads the database, so nothing can be rendered at build time.
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const recentJobs = listJobs(getDb())
    .slice(0, 10)
    .map(({ id, title, company }) => ({ id, title, company }));

  return (
    // next-themes sets the class on <html> before React loads.
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" disableTransitionOnChange>
          <div className="min-h-dvh md:pl-65">
            <Sidebar recentJobs={recentJobs} />
            <main className="px-5 py-8 md:px-8 md:py-12">{children}</main>
          </div>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
