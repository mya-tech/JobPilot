"use client";

import { cn } from "cn";
import { BriefcaseIcon, HistoryIcon, InboxIcon, PlayIcon, SettingsIcon, SunIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";

const NAV = [
  { href: "/today", label: "Today", icon: SunIcon },
  { href: "/jobs", label: "Jobs", icon: BriefcaseIcon },
  { href: "/queue", label: "Manual queue", icon: InboxIcon },
  { href: "/history", label: "History", icon: HistoryIcon },
  { href: "/profile", label: "Profile", icon: UserIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

/** A fixed column on desktop, a top bar with scrollable links on small screens. */
export function Sidebar({ recentJobs }: { recentJobs: { id: number; title: string; company: string }[] }) {
  const pathname = usePathname();

  return (
    <aside className="sticky top-0 z-10 flex flex-col gap-3 border-b bg-sidebar p-3 md:fixed md:inset-y-0 md:left-0 md:w-65 md:gap-5 md:border-r md:border-b-0">
      <div className="flex items-center justify-between gap-3 md:flex-col md:items-stretch">
        <Link href="/today" className="rounded-lg px-3 py-1 text-lg font-semibold">
          JobPilot
        </Link>
        <Button variant="outline" disabled>
          <PlayIcon aria-hidden /> Run now
        </Button>
      </div>

      <nav aria-label="Main" className="-mx-1 flex gap-1 overflow-x-auto p-1 md:flex-col">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm hover:bg-sidebar-accent",
                active && "bg-sidebar-accent font-medium",
              )}
            >
              <Icon aria-hidden className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>

      <section aria-labelledby="recent-jobs" className="hidden min-h-0 overflow-y-auto px-3 text-sm md:block">
        <h2 id="recent-jobs" className="font-medium text-muted-foreground">
          Recent jobs
        </h2>
        {recentJobs.length === 0 && <p className="mt-1 text-muted-foreground">No jobs yet.</p>}
        <ul className="-mx-3 mt-1">
          {recentJobs.map((job) => (
            <li key={job.id}>
              <Link
                href={`/jobs/${job.id}`}
                title={`${job.title} at ${job.company}`}
                className="block truncate rounded-lg px-3 py-1.5 hover:bg-sidebar-accent"
              >
                {job.title}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}
