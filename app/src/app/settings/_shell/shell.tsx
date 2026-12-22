"use client";

import { cn } from "@/lib/utils";
import { ArrowLeftIcon, SearchIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { LAST_APP_PAGE_KEY } from "@/components/sidebar";
import { ALL_PAGES, type Area, AREAS, areaOf, pageHref, SETTINGS_GROUPS, type SettingsPageInfo } from "./nav";

/** Shown as small pills next to a page name, e.g. { "profile/gaps": "28" }. */
export type NavCounts = Record<string, string>;

const row =
  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-body outline-none hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50";

const noSubscribe = () => () => {};
/** The app page I came from, so "Back to app" returns there. */
const useLastAppPage = () =>
  useSyncExternalStore(noSubscribe, () => sessionStorage.getItem(LAST_APP_PAGE_KEY) ?? "/today", () => "/today");

function matches(page: SettingsPageInfo, query: string): string | null | false {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  if (page.title.toLowerCase().includes(q)) return null;
  return page.keywords.find((keyword) => keyword.includes(q)) ?? false;
}

function SettingsNav({ area, counts, current }: { area: Area; counts: NavCounts; current: string | null }) {
  const [query, setQuery] = useState("");
  const backHref = useLastAppPage();
  // Only this area's groups, but a search looks through both, so nothing is out of reach.
  const searching = query.trim() !== "";
  const groups = SETTINGS_GROUPS.filter((group) => searching || areaOf(group.slug) === area).map((group) => ({
    ...group,
    pages: group.pages.flatMap((page) => {
      const match = matches(page, query);
      return match === false ? [] : [{ page, match }];
    }),
  })).filter((group) => group.pages.length > 0);

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 px-2 pt-2.5 pb-2">
        <Link href={backHref} className={row}>
          <ArrowLeftIcon aria-hidden className="size-[18px] stroke-[1.75]" />
          Back to app
        </Link>
        <label className="relative block">
          <span className="sr-only">Search profile and settings</span>
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-9 w-full rounded-full border border-input bg-background pr-3 pl-9 text-body outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 dark:bg-secondary/60"
          />
        </label>
      </div>
      <nav aria-label="Settings" className="min-h-0 flex-1 overflow-y-auto px-2 pb-6">
        {groups.length === 0 && <p className="px-2.5 py-2 text-small text-muted-foreground">Nothing matches “{query}”.</p>}
        {groups.map((group) => (
          <section key={group.slug} aria-labelledby={`group-${group.slug}`} className="pt-5">
            <h2 id={`group-${group.slug}`} className="px-2.5 pb-1.5 text-small text-muted-foreground">
              {group.title}
            </h2>
            <ul className="space-y-px">
              {group.pages.map(({ page, match }) => {
                const key = `${page.group}/${page.slug}`;
                const active = current === key;
                const Icon = page.icon;
                return (
                  <li key={key}>
                    <Link href={pageHref(page)} aria-current={active ? "page" : undefined} className={cn(row, active && "bg-sidebar-accent font-medium")}>
                      <Icon aria-hidden className="size-[18px] shrink-0 stroke-[1.75]" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{page.title}</span>
                        {match && <span className="block truncate text-xs font-normal text-muted-foreground">{match}</span>}
                      </span>
                      {counts[key] && (
                        <span className="shrink-0 rounded-full bg-secondary px-2 py-px text-xs font-normal text-muted-foreground tabular-nums">
                          {counts[key]}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </nav>
    </div>
  );
}

/**
 * Replaces the app sidebar under /settings. Profile (/settings/profile) and
 * Settings (/settings) are two areas: each sidebar lists only its own pages. On a
 * phone, each area's home is its list, and its pages link back to it.
 */
export function SettingsShell({
  counts,
  defaults,
  children,
}: {
  counts: NavCounts;
  /** The page each area's home shows on a wide screen, e.g. "profile/gaps". */
  defaults: Record<Area, string>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [group, slug] = pathname.split("/").slice(2);
  const area = areaOf(group ?? "");
  const isIndex = pathname === AREAS[area].href;
  const current = isIndex ? defaults[area] : group && slug ? `${group}/${slug}` : null;
  const title = ALL_PAGES.find((p) => `${p.group}/${p.slug}` === current)?.title;

  return (
    <div className="min-h-dvh md:pl-65">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-65 border-r bg-sidebar md:block">
        <SettingsNav area={area} counts={counts} current={current} />
      </aside>

      {/* Phone: the list is the area's first screen. */}
      {isIndex && (
        <div className="bg-sidebar md:hidden">
          <h1 className="px-5 pt-6 text-title font-normal">{AREAS[area].title}</h1>
          <SettingsNav area={area} counts={counts} current={null} />
        </div>
      )}
      {!isIndex && (
        <div className="sticky top-0 z-20 flex items-center gap-1 border-b bg-background/90 px-2 py-1.5 backdrop-blur md:hidden">
          <Link href={AREAS[area].href} className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-body hover:bg-secondary">
            <ArrowLeftIcon aria-hidden className="size-[18px]" />
            {AREAS[area].title}
          </Link>
          {title && <span className="truncate text-muted-foreground">· {title}</span>}
        </div>
      )}

      <main className={cn("px-5 py-8 sm:px-8 md:py-14", isIndex && "hidden md:block")}>{children}</main>
    </div>
  );
}
