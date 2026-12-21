"use client";

import { cn } from "cn";
import {
  BriefcaseIcon,
  HistoryIcon,
  InboxIcon,
  MenuIcon,
  PanelLeftIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
  SunIcon,
  UserIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

const NAV = [
  { href: "/today", label: "Today", icon: SunIcon },
  { href: "/jobs", label: "Jobs", icon: BriefcaseIcon },
  { href: "/queue", label: "Manual queue", icon: InboxIcon },
  { href: "/history", label: "History", icon: HistoryIcon },
  { href: "/settings/profile", label: "Profile", icon: UserIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

/** The last page outside /settings, for its "Back to app" link. Kept for this tab only. */
export const LAST_APP_PAGE_KEY = "jobpilot:last-app-page";

const COLLAPSED_KEY = "jobpilot:sidebar-collapsed";

/** Whether I closed the sidebar, kept in this browser. Other tabs follow along. */
const collapsedStore = {
  subscribe(onChange: () => void) {
    window.addEventListener("storage", onChange);
    window.addEventListener(COLLAPSED_KEY, onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener(COLLAPSED_KEY, onChange);
    };
  },
  get: () => localStorage.getItem(COLLAPSED_KEY) === "1",
  set(value: boolean) {
    localStorage.setItem(COLLAPSED_KEY, value ? "1" : "0");
    window.dispatchEvent(new Event(COLLAPSED_KEY));
  },
};
const row = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-body outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50";
const iconButton =
  "inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-[18px]";

function Logo() {
  return (
    <Link href="/today" className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-lg font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      {/* The app's own icon, the same as the tab's. */}
      <svg viewBox="0 0 32 32" aria-hidden className="size-6 rounded-md">
        <rect width="32" height="32" rx="8" className="fill-foreground" />
        <path d="M24 8 7 15l7 3 3 7z" className="fill-background" />
      </svg>
      JobPilot
    </Link>
  );
}

interface SidebarProps {
  recentJobs: { id: number; title: string; company: string }[];
  /** From my profile, for the row at the bottom. */
  name: string | null;
}

function SidebarContent({
  recentJobs,
  name,
  onCollapse,
  onClose,
}: SidebarProps & { onCollapse?: () => void; onClose?: () => void }) {
  const pathname = usePathname();
  const initials = (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-2 pt-2.5 pb-2">
        <Logo />
        <div className="flex">
          <Link href="/jobs#search" aria-label="Search jobs" title="Search jobs" className={iconButton} onClick={onClose}>
            <SearchIcon aria-hidden />
          </Link>
          {onCollapse && (
            <button type="button" aria-label="Close sidebar" title="Close sidebar" className={iconButton} onClick={onCollapse}>
              <PanelLeftIcon aria-hidden />
            </button>
          )}
          {onClose && (
            <button type="button" aria-label="Close menu" className={iconButton} onClick={onClose}>
              <XIcon aria-hidden />
            </button>
          )}
        </div>
      </div>

      <nav aria-label="Main" className="space-y-px px-2 pt-2">
        {/* Chats with JobPilot come later. */}
        <button
          type="button"
          disabled
          title="Coming later"
          className={cn(row, "cursor-default bg-sidebar-accent/70 hover:bg-sidebar-accent/70")}
        >
          <SquarePenIcon aria-hidden className="size-[18px]" />
          New chat
          <span className="ml-auto text-xs text-muted-foreground">Soon</span>
        </button>
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              onClick={onClose}
              aria-current={active ? "page" : undefined}
              className={cn(row, active && "bg-sidebar-accent font-medium")}
            >
              <Icon aria-hidden className="size-[18px] stroke-[1.75]" />
              {label}
            </Link>
          );
        })}
      </nav>

      <section aria-labelledby="recent" className="mt-7 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <h2 id="recent" className="px-2.5 pb-1.5 text-body text-muted-foreground">
          Recent
        </h2>
        {recentJobs.length === 0 && <p className="px-2.5 text-muted-foreground/70">No jobs yet</p>}
        <ul className="space-y-px">
          {recentJobs.map((job) => (
            <li key={job.id}>
              <Link
                href={`/jobs/${job.id}`}
                onClick={onClose}
                title={`${job.title} at ${job.company}`}
                aria-current={pathname === `/jobs/${job.id}` ? "page" : undefined}
                className={cn(row, "block truncate py-1.5", pathname === `/jobs/${job.id}` && "bg-sidebar-accent")}
              >
                {job.title}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="border-t p-2">
        <Link href="/settings/profile" onClick={onClose} className={cn(row, "gap-3 py-2")}>
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground"
          >
            {initials || <UserIcon className="size-4" />}
          </span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate">{name ?? "Your profile"}</span>
            <span className="block text-small text-muted-foreground">Profile</span>
          </span>
        </Link>
      </div>
    </div>
  );
}

/**
 * A 260px column on desktop that can be closed, and a drawer behind a menu button
 * on small screens.
 */
export function AppShell({ children, ...props }: SidebarProps & { children: React.ReactNode }) {
  const collapsed = useSyncExternalStore(collapsedStore.subscribe, collapsedStore.get, () => false);
  const pathname = usePathname();
  // The drawer belongs to the page it was opened on, so going to another page closes it.
  const [drawerPage, setDrawerPage] = useState<string | null>(null);
  const drawer = drawerPage === pathname;
  const setDrawer = (open: boolean) => setDrawerPage(open ? pathname : null);

  const inSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  useEffect(() => {
    if (!inSettings) sessionStorage.setItem(LAST_APP_PAGE_KEY, pathname);
  }, [inSettings, pathname]);

  useEffect(() => {
    if (!drawer) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && setDrawerPage(null);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [drawer]);

  const collapse = collapsedStore.set;
  // The settings area has its own sidebar.
  if (inSettings) return children;

  return (
    <div className={cn("min-h-dvh", !collapsed && "md:pl-65")}>
      {/* Desktop */}
      <aside
        className={cn("fixed inset-y-0 left-0 z-20 hidden w-65 border-r bg-sidebar md:block", collapsed && "md:hidden")}
      >
        <SidebarContent {...props} onCollapse={() => collapse(true)} />
      </aside>
      {collapsed && (
        <div className="fixed top-2.5 left-2.5 z-20 hidden items-center gap-1 md:flex">
          <button type="button" aria-label="Open sidebar" title="Open sidebar" className={iconButton} onClick={() => collapse(false)}>
            <PanelLeftIcon aria-hidden />
          </button>
          <Logo />
        </div>
      )}

      {/* Phone and tablet */}
      <div className="sticky top-0 z-20 flex items-center gap-1 border-b bg-background/90 px-2 py-1.5 backdrop-blur md:hidden">
        <button
          type="button"
          aria-label="Open menu"
          aria-expanded={drawer}
          className={iconButton}
          onClick={() => setDrawer(true)}
        >
          <MenuIcon aria-hidden />
        </button>
        <Logo />
      </div>
      {drawer && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
          <aside role="dialog" aria-modal="true" aria-label="Menu" className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-sidebar shadow-xl">
            <SidebarContent {...props} onClose={() => setDrawer(false)} />
          </aside>
        </div>
      )}

      <main className="px-5 py-8 sm:px-8 md:py-14">{children}</main>
    </div>
  );
}
