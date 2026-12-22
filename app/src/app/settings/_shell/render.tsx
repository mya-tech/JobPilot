import { type Change, listChanges } from "@jobpilot/core/changes";
import { type CompanyStatus, listCompanies } from "@jobpilot/core/companies";
import { getDb } from "@jobpilot/core/db";
import { countAdzunaCalls } from "@jobpilot/core/fetch";
import { listBackups } from "@jobpilot/core/knowledge/edit";
import { KnowledgeError, loadAnswers, loadFullProfile, loadStories } from "@jobpilot/core/knowledge/full";
import { findGaps, type Gap } from "@jobpilot/core/knowledge/gaps";
import { getMonthlySpendByKind } from "@jobpilot/core/scoring/cost";
import { getSettings } from "@jobpilot/core/settings";
import { formatDateTime } from "@jobpilot/core/time";
import Link from "next/link";
import { Badge } from "@/components/badge";
import { formatCost } from "@/components/money";
import { EmptyState, Page } from "@/components/page";
import { Row, Rows } from "@/components/rows";
import { UsageBar } from "@/components/usage-bar";
import { AnswersSection } from "../_profile/answers";
import { BasicsSection } from "../_profile/basics";
import { AwardsSection, EducationSection, ExperienceSection, ProjectsSection, SummariesSection } from "../_profile/items";
import { SkillsSection } from "../_profile/skills";
import { StoriesSection } from "../_profile/stories";
import {
  AiSettings,
  BudgetSettings,
  DiscoverySettings,
  EmailSettings,
  FiltersSettings,
  LimitsSettings,
  MatchSettings,
  SourcesSettings,
} from "../_settings/pages";
import { ThemeSetting } from "../_settings/theme";
import { RemoveCompany } from "../_watchlist/remove-company";
import { findPage, gapHref, type SettingsPageInfo } from "./nav";

/** One broken file shouldn't hide the others, so its error is shown instead. */
function tryLoad<T>(load: () => T): { data?: T; error?: string } {
  try {
    return { data: load() };
  } catch (error) {
    if (error instanceof KnowledgeError) return { error: error.message };
    throw error;
  }
}

export function loadKnowledge() {
  const profile = tryLoad(() => loadFullProfile());
  const answers = tryLoad(() => loadAnswers());
  const stories = tryLoad(() => loadStories());
  return {
    profile: profile.data,
    answers: answers.data,
    stories: stories.data,
    errors: [profile.error, answers.error, stories.error].filter((e) => e !== undefined),
    gaps: findGaps({ profile: profile.data, answers: answers.data, stories: stories.data }),
  };
}

/** Where Profile opens: Gaps while there are any, since they're what to do next. */
export const getProfileDefault = (gaps: Gap[]) => (gaps.length > 0 ? "profile/gaps" : "profile/basics");
/** Where Settings opens. */
export const SETTINGS_DEFAULT = "job-search/filters";

/** The default page of an area as its content, for /settings and /settings/profile. */
export function DefaultPageContent({ path }: { path: string }) {
  const [group = "", slug = ""] = path.split("/");
  const page = findPage(group, slug);
  return page ? <SettingsPageContent page={page} /> : null;
}

function FileErrors({ errors }: { errors: string[] }) {
  return errors.map((error) => (
    <p key={error} role="alert" className="mb-8 rounded-2xl border border-destructive/40 p-5 text-small break-words whitespace-pre-wrap text-destructive">
      {error}
    </p>
  ));
}

/** The content of one settings page, under its title. */
export function SettingsPageContent({ page }: { page: SettingsPageInfo }) {
  return (
    <Page title={page.title} description={page.description}>
      <Content page={page} />
    </Page>
  );
}

function Content({ page }: { page: SettingsPageInfo }) {
  const db = getDb();
  if (page.group === "profile") {
    const { profile, answers, stories, errors, gaps } = loadKnowledge();
    const body = (() => {
      switch (page.slug) {
        case "gaps":
          return <GapsList gaps={gaps} />;
        case "basics":
          return profile && <BasicsSection basics={profile.basics} languages={profile.languages} />;
        case "summaries":
          return profile && <SummariesSection summaries={profile.summaries} />;
        case "experience":
          return profile && <ExperienceSection experience={profile.experience} />;
        case "projects":
          return profile && <ProjectsSection projects={profile.projects} />;
        case "skills":
          return profile && <SkillsSection skills={profile.skills} />;
        case "education":
          return (
            profile && (
              <div className="space-y-12">
                <EducationSection education={profile.education} />
                <AwardsSection awards={profile.awards} />
              </div>
            )
          );
        case "answers":
          return answers && <AnswersSection answers={answers} />;
        case "stories":
          return stories && <StoriesSection stories={stories} />;
      }
    })();
    return (
      <>
        <FileErrors errors={errors} />
        {body}
      </>
    );
  }

  const settings = getSettings(db);
  switch (`${page.group}/${page.slug}`) {
    case "job-search/filters":
      return <FiltersSettings initial={settings} />;
    case "job-search/sources":
      return (
        <div className="space-y-12">
          <Rows title="Where jobs come from">
            <Row label="Company job boards" description="Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, BambooHR and Teamtailor, for the companies in the Watchlist.">
              <Link href="/settings/job-search/watchlist" className="text-small">
                Watchlist
              </Link>
            </Row>
            <Row label="Jobs you add" description="By link or by pasting the description, on the Jobs page." />
            <Row label="Adzuna calls used" description="All fetches so far. Your Adzuna plan limits the total.">
              <span className="text-muted-foreground tabular-nums">{countAdzunaCalls(db)}</span>
            </Row>
          </Rows>
          <SourcesSettings initial={settings} />
        </div>
      );
    case "job-search/discovery": {
      const companies = listCompanies(db);
      const discovered = companies.filter((c) => c.discoveredAt).length;
      return (
        <div className="space-y-12">
          <DiscoverySettings initial={settings} />
          <Rows title="So far">
            <Row label="Companies found from Adzuna jobs" description="Added to the Watchlist, and read on every fetch.">
              <span className="text-muted-foreground tabular-nums">{discovered}</span>
            </Row>
          </Rows>
        </div>
      );
    }
    case "job-search/watchlist":
      return <Watchlist />;
    case "scoring/ai":
      return <AiSettings initial={settings} />;
    case "scoring/match":
      return <MatchSettings initial={settings} />;
    case "scoring/budget": {
      const { scoring: onScoring, chat: onChat, tailoring: onTailoring, total: spent } = getMonthlySpendByKind(db);
      const budget = settings.scoring.monthlyBudget;
      return (
        <div className="space-y-12">
          <Rows title="This month">
            <div className="space-y-3 py-4">
              <div className="flex items-baseline justify-between gap-4">
                <span>Spent this month</span>
                <span className="text-small text-muted-foreground tabular-nums">
                  {formatCost(spent)} of {formatCost(budget)}
                </span>
              </div>
              <UsageBar value={spent} max={budget} label="Monthly budget used" />
              <p className="text-small text-muted-foreground tabular-nums">
                Scoring {formatCost(onScoring)} · Chat {formatCost(onChat)} · Tailoring {formatCost(onTailoring)}
              </p>
              <p className="text-small text-muted-foreground">
                {budget > 0 && spent >= budget
                  ? "The budget is reached. Scoring, the chat and tailoring start again on the 1st, or raise the budget."
                  : `${formatCost(Math.max(0, budget - spent))} left. Resets on the 1st, Toronto time.`}
              </p>
            </div>
          </Rows>
          <BudgetSettings initial={settings} />
        </div>
      );
    }
    case "application/theme":
      return <ThemeSetting />;
    case "application/limits":
      return <LimitsSettings initial={settings} />;
    case "application/emails":
      return <EmailSettings initial={settings} />;
    case "data/backups":
      return <Backups />;
    case "data/changes":
      return <ChangeLog changes={listChanges(db)} />;
  }
  return null;
}

const GAP_GROUPS: { kind: Gap["kind"]; title: string; hint: string }[] = [
  { kind: "excluded-name", title: "Excluded names still mentioned", hint: "Reword these before applying anywhere." },
  { kind: "todo", title: "To fill", hint: "Left out of resumes until they're filled in." },
  { kind: "repo", title: "Missing repo links", hint: "Or turn on “No public repo” in the project." },
  { kind: "answer", title: "Empty answers", hint: "A form that asks one of these goes to the manual queue." },
  { kind: "story", title: "Unfilled stories", hint: "Used for “tell us about a time…” questions." },
];

function GapsList({ gaps }: { gaps: Gap[] }) {
  if (gaps.length === 0) return <EmptyState>Nothing missing. Every field is filled in.</EmptyState>;
  return (
    <div className="space-y-12">
      {GAP_GROUPS.map(({ kind, title, hint }) => {
        const items = gaps.filter((gap) => gap.kind === kind);
        if (items.length === 0) return null;
        return (
          <Rows key={kind} title={`${title} (${items.length})`} description={hint}>
            {items.map(({ text, target }) =>
              target ? (
                <Link key={text} href={gapHref(target)} className="block py-3 text-small break-words text-foreground no-underline hover:bg-secondary/50">
                  {text}
                </Link>
              ) : (
                <p key={text} className="py-3 text-small break-words">
                  {text}
                </p>
              ),
            )}
          </Rows>
        );
      })}
    </div>
  );
}

// Failing companies first, then the ones that can't be fetched yet.
const ORDER: Record<CompanyStatus, number> = { error: 0, blocked: 1, "adapter pending": 2, "not fetched yet": 3, ok: 4 };

function Watchlist() {
  const companies = listCompanies(getDb()).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const count = (status: CompanyStatus) => companies.filter((company) => company.status === status).length;
  const discovered = companies.filter((company) => company.discoveredAt).length;
  return (
    <>
      <p className="mb-6 text-small text-muted-foreground">
        {companies.length} companies, {discovered} found by JobPilot from Adzuna jobs. {count("adapter pending")} use a job site
        JobPilot can&apos;t read yet, and {count("blocked")} ask for a CAPTCHA.
      </p>
      <div className="-mx-2 overflow-x-auto sm:mx-0">
        <table className="w-full text-left text-small">
          <thead className="border-b text-xs text-muted-foreground">
            <tr className="[&>th]:px-2 [&>th]:py-3 [&>th]:font-normal">
              <th>Company</th>
              <th>Job site</th>
              <th>Boost</th>
              <th>Last fetched</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {companies.map((company) => (
              <tr key={company.id} className="align-top [&>td]:px-2 [&>td]:py-4">
                <td>
                  {company.careersUrl ? (
                    <a href={company.careersUrl} target="_blank" rel="noreferrer" className="font-medium text-foreground underline-offset-4 hover:underline">
                      {company.name}
                    </a>
                  ) : (
                    company.name
                  )}
                </td>
                <td className="text-muted-foreground capitalize">{company.ats ?? "Unknown"}</td>
                <td className="text-muted-foreground">×{company.boost}</td>
                <td className="whitespace-nowrap text-muted-foreground">
                  {company.lastFetchedAt ? formatDateTime(company.lastFetchedAt) : "Never"}
                </td>
                <td>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    <Badge>{company.status}</Badge>
                    {company.discoveredAt && <Badge>discovered</Badge>}
                    {company.discoveredAt && <RemoveCompany id={company.id} name={company.name} />}
                  </span>
                  {company.status === "error" && <p className="mt-1 text-destructive">{company.lastError}</p>}
                  {company.status === "blocked" && (
                    <p className="mt-1 text-muted-foreground">Check its site yourself, and add jobs by link.</p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const kilobytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

function Backups() {
  const backups = listBackups();
  if (backups.length === 0) return <EmptyState>No backups yet. One is made before each save from the Profile pages.</EmptyState>;
  return (
    <Rows description="In storage/backups. To restore one, copy it over the file of the same name in data/.">
      {backups.map((backup) => (
        <Row key={backup.name} label={`${backup.file}.json`} description={`Replaced on ${formatDateTime(backup.savedAt)}`}>
          <span className="text-small text-muted-foreground">{kilobytes(backup.bytes)}</span>
        </Row>
      ))}
    </Rows>
  );
}

const ACTOR_LABELS: Record<Change["actor"], string> = { ui: "You", worker: "Worker", mcp: "Claude" };

function ChangeLog({ changes }: { changes: Change[] }) {
  if (changes.length === 0) return <EmptyState>Nothing changed yet.</EmptyState>;
  return (
    <Rows>
      {changes.map((change) => (
        <Row
          key={change.id}
          label={change.label}
          description={change.detail ? <span className="break-words">{change.detail}</span> : undefined}
        >
          <span className="inline-flex flex-wrap items-center justify-end gap-2 text-small text-muted-foreground">
            <Badge>{ACTOR_LABELS[change.actor]}</Badge>
            <span className="whitespace-nowrap">{formatDateTime(change.createdAt)}</span>
          </span>
        </Row>
      ))}
    </Rows>
  );
}
