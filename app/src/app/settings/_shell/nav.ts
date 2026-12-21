import {
  AlignLeftIcon,
  ArchiveIcon,
  BookOpenIcon,
  BriefcaseIcon,
  CircleAlertIcon,
  CompassIcon,
  CpuIcon,
  EyeIcon,
  FolderGit2Icon,
  GaugeIcon,
  GraduationCapIcon,
  IdCardIcon,
  ListFilterIcon,
  type LucideIcon,
  MailIcon,
  MessageSquareTextIcon,
  RssIcon,
  ScrollTextIcon,
  ShieldCheckIcon,
  SunMoonIcon,
  WalletIcon,
  WrenchIcon,
} from "lucide-react";

export interface SettingsPageInfo {
  group: string;
  slug: string;
  title: string;
  /** The muted line under the title. */
  description: string;
  icon: LucideIcon;
  /** Names of the settings on the page, for the sidebar search. */
  keywords: string[];
}

export interface SettingsGroup {
  slug: string;
  title: string;
  pages: SettingsPageInfo[];
}

const page = (group: string, slug: string, title: string, icon: LucideIcon, description: string, keywords: string[] = []) => ({
  group,
  slug,
  title,
  icon,
  description,
  keywords,
});

export const SETTINGS_GROUPS: SettingsGroup[] = [
  {
    slug: "profile",
    title: "Profile",
    pages: [
      page("profile", "gaps", "Gaps", CircleAlertIcon, "What's still missing or risky. Click one to open its field.", ["to fill", "todo", "missing"]),
      page("profile", "basics", "Basics & links", IdCardIcon, "Who you are and how employers reach you.", ["name", "email", "phone", "location", "linkedin", "github", "portfolio", "languages"]),
      page("profile", "summaries", "Summaries", AlignLeftIcon, "The short paragraph at the top of a resume. One is picked per job.", ["summary"]),
      page("profile", "experience", "Experience", BriefcaseIcon, "Jobs, internships and freelance work. Bullets are the facts a resume is built from.", ["jobs", "bullets", "metrics", "company"]),
      page("profile", "projects", "Projects", FolderGit2Icon, "Things you built. A repo link makes them easy to check.", ["repo", "stack", "demo", "bullets"]),
      page("profile", "skills", "Skills", WrenchIcon, "Strong: used often, could teach it. Working: used in real work. Light: tried it.", ["frameworks", "ai", "cloud", "devops", "databases", "tools", "level"]),
      page("profile", "education", "Education", GraduationCapIcon, "Schools, programs, courses and awards.", ["school", "coursework", "gpa", "status", "awards", "honours"]),
      page("profile", "answers", "Answers", MessageSquareTextIcon, "Replies to the usual form questions, in English and French. A form that asks one left empty goes to the manual queue.", ["eeo", "salary", "start date", "french", "english", "sponsorship"]),
      page("profile", "stories", "Stories", BookOpenIcon, "Situation, task, action, result. Used for “tell us about a time…” questions.", ["star", "situation", "task", "action", "result"]),
    ],
  },
  {
    slug: "job-search",
    title: "Job search",
    pages: [
      page("job-search", "filters", "Filters", ListFilterIcon, "Which jobs are kept. Changes apply to the next fetch.", ["job titles", "locations", "excluded keywords", "years of experience", "maximum job age"]),
      page("job-search", "sources", "Sources & Adzuna", RssIcon, "Where jobs come from: company job boards, Adzuna, and the ones you add.", ["adzuna", "calls per fetch"]),
      page("job-search", "discovery", "Discovery", CompassIcon, "For Adzuna jobs, JobPilot looks for the company's own job board to read the full description.", ["company boards", "per fetch"]),
      page("job-search", "watchlist", "Watchlist", EyeIcon, "Companies whose job boards are read on every fetch.", ["companies", "boost", "ats"]),
    ],
  },
  {
    slug: "scoring",
    title: "Scoring",
    pages: [
      page("scoring", "ai", "AI provider & models", CpuIcon, "Used to score jobs. The key goes in .env.local.", ["provider", "openrouter", "anthropic", "model", "requests at the same time"]),
      page("scoring", "match", "Match & priority", GaugeIcon, "Priority = match × freshness weight × watchlist boost, × 1.3 if you shortlisted the job.", ["minimum match score", "high priority", "medium priority", "freshness", "weight", "score after fetch"]),
      page("scoring", "budget", "Budget & usage", WalletIcon, "What scoring costs this month. It stops when the budget is reached.", ["monthly budget", "spend", "cost"]),
    ],
  },
  {
    slug: "application",
    title: "Application",
    pages: [
      page("application", "theme", "Theme", SunMoonIcon, "Light, dark, or the same as your system.", ["dark", "light", "appearance"]),
      page("application", "limits", "Limits & auto-submit", ShieldCheckIcon, "How many applications go out, and which sites may be sent without you.", ["daily cap", "per company", "auto-submit", "greenhouse", "lever", "ashby", "dry-run"]),
      page("application", "emails", "Emails", MailIcon, "The morning digest and instant alerts.", ["digest", "instant", "notifications"]),
    ],
  },
  {
    slug: "data",
    title: "Data",
    pages: [
      page("data", "backups", "Backups", ArchiveIcon, "A copy of each file is kept before every save from the Profile pages. The last 20 per file.", ["restore", "profile.json"]),
      page("data", "changes", "Change log", ScrollTextIcon, "Everything changed by you, the worker or Claude, newest first.", ["history", "log", "actor"]),
    ],
  },
];

export const ALL_PAGES = SETTINGS_GROUPS.flatMap((group) => group.pages);

export const findPage = (group: string, slug: string) => ALL_PAGES.find((p) => p.group === group && p.slug === slug);

export const pageHref = (p: Pick<SettingsPageInfo, "group" | "slug">) => `/settings/${p.group}/${p.slug}`;

/** Gap targets are "<section>/<id>". This is the Profile page that edits each section. */
export function gapHref(target: string): string {
  const [section] = target.split("/");
  const slug =
    section === "basics" || section === "languages" ? "basics" : section === "awards" ? "education" : (section ?? "basics");
  return `/settings/profile/${slug}#${target}`;
}

/** Profile and Settings are two areas with the same look: each sidebar shows only its own groups. */
export type Area = "profile" | "settings";
export const areaOf = (group: string): Area => (group === "profile" ? "profile" : "settings");
export const AREAS: Record<Area, { title: string; href: string }> = {
  profile: { title: "Profile", href: "/settings/profile" },
  settings: { title: "Settings", href: "/settings" },
};
