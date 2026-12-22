"use client";

import { cn } from "@/lib/utils";
import {
  BriefcaseIcon,
  EllipsisIcon,
  HistoryIcon,
  InboxIcon,
  MenuIcon,
  PanelLeftIcon,
  PencilIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
  SunIcon,
  Trash2Icon,
  UserIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import { toast } from "sonner";
import { deleteChatAction, renameChatAction } from "@/app/chat/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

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
    <Link href="/" className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-lg font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      {/* The app's own icon, the same as the tab's. */}
      <svg viewBox="0 0 32 32" aria-hidden className="size-6 rounded-md">
        <rect width="32" height="32" rx="8" className="fill-foreground" />
        <path d="M24 8 7 15l7 3 3 7z" className="fill-background" />
      </svg>
      JobPilot
    </Link>
  );
}

type RecentChat = { id: number; title: string };

const menuItem =
  "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-body outline-none data-highlighted:bg-secondary [&_svg]:size-4";

/** A chat under "Recent", with a menu to rename or delete it. */
function ChatRow({ chat, active, onNavigate }: { chat: RecentChat; active: boolean; onNavigate?: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const rename = (title: string) =>
    startTransition(async () => {
      setRenaming(false);
      if (title.trim() === chat.title || !title.trim()) return;
      const { error } = await renameChatAction(chat.id, title);
      if (error) toast.error(error);
    });
  const remove = () =>
    startTransition(async () => {
      setConfirming(false);
      await deleteChatAction(chat.id);
      if (active) router.push("/");
    });

  if (renaming) {
    return (
      <input
        aria-label="Chat name"
        defaultValue={chat.title}
        autoFocus
        maxLength={100}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) => rename(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setRenaming(false);
        }}
        className="w-full rounded-lg border bg-background px-2.5 py-1.5 text-body outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      />
    );
  }

  return (
    <div className={cn("group relative rounded-lg hover:bg-sidebar-accent", active && "bg-sidebar-accent", pending && "opacity-50")}>
      <Link
        href={`/chat/${chat.id}`}
        onClick={onNavigate}
        title={chat.title}
        aria-current={active ? "page" : undefined}
        className={cn(row, "block truncate py-1.5 pr-9 hover:bg-transparent")}
      >
        {chat.title}
      </Link>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger
          aria-label={`Options for ${chat.title}`}
          className="absolute top-1/2 right-1 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:opacity-100 max-md:opacity-100 [&_svg]:size-4"
        >
          <EllipsisIcon aria-hidden />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            className="z-50 min-w-40 rounded-2xl border bg-popover p-1.5 text-popover-foreground shadow-lg"
          >
            <DropdownMenu.Item className={menuItem} onSelect={() => setRenaming(true)}>
              <PencilIcon aria-hidden />
              Rename
            </DropdownMenu.Item>
            <DropdownMenu.Item className={cn(menuItem, "text-destructive")} onSelect={() => setConfirming(true)}>
              <Trash2Icon aria-hidden />
              Delete
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent title="Delete chat?">
          <AlertDialogDescription className="mt-2 text-small text-muted-foreground">
            “{chat.title}” and its messages will be deleted. Jobs and settings aren&apos;t affected.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="ghost">Cancel</Button>
            </AlertDialogCancel>
            <Button variant="destructive" onClick={remove}>
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

interface SidebarProps {
  recentChats: RecentChat[];
  /** From my profile, for the row at the bottom. */
  name: string | null;
}

function SidebarContent({
  recentChats,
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
        <Link
          href="/"
          onClick={onClose}
          aria-current={pathname === "/" ? "page" : undefined}
          className={cn(row, pathname === "/" && "bg-sidebar-accent font-medium")}
        >
          <SquarePenIcon aria-hidden className="size-[18px] stroke-[1.75]" />
          New chat
        </Link>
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
        {recentChats.length === 0 && <p className="px-2.5 text-muted-foreground/70">No chats yet</p>}
        <ul className="space-y-px">
          {recentChats.map((chat) => (
            <li key={chat.id}>
              <ChatRow chat={chat} active={pathname === `/chat/${chat.id}`} onNavigate={onClose} />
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
  const isChat = pathname === "/" || pathname.startsWith("/chat/");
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

      {/* A chat fills the screen, with its own scrolling and composer. */}
      <main className={isChat ? undefined : "px-5 py-8 sm:px-8 md:py-14"}>{children}</main>
    </div>
  );
}
