import { listCompanies } from "@jobpilot/core/companies";
import { getDb } from "@jobpilot/core/db";
import { JOB_SOURCES, JOB_STATUSES } from "@jobpilot/core/db/schema";
import { countAdzunaCalls, getLastFetch } from "@jobpilot/core/fetch";
import { listJobs } from "@jobpilot/core/jobs";
import { getRunProgress } from "@jobpilot/core/runs";
import { getMissingKey } from "@jobpilot/core/scoring/providers";
import { getSettings } from "@jobpilot/core/settings";
import { formatAge } from "@jobpilot/core/time";
import { XIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge, getStatusLabel, JobBadges, Match, Priority } from "@/components/badge";
import { formatLocation } from "@/components/location";
import { describeBySource, SOURCE_LABELS } from "@/components/sources";
import { EmptyState, Page } from "@/components/page";
import { ScoreButton } from "@/components/score-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AddJob } from "./add-job";
import { FetchButton } from "./fetch-button";
import { ReapplyFilters } from "./reapply-filters";

export const metadata: Metadata = { title: "Jobs" };

const PAGE_SIZE = 50;
/** Shorter than the badges, so the filter row fits on one line. */
const FILTER_STATUS_LABELS: Partial<Record<string, string>> = { filtered: "Filtered", too_old: "Too old" };
const STATUSES = [...JOB_STATUSES, "applied"] as const;
// On one row (xl), each select gives up width rather than pushing the row past the edge.
const selectClass = "h-8 shrink-0 rounded-lg border border-input bg-background px-2 text-sm xl:min-w-0 xl:shrink";

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const params = await searchParams;
  const get = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const query = {
    q: get("q"),
    status: get("status"),
    remote: get("remote"),
    source: get("source"),
    type: get("type"),
    open: get("open"),
    sort: get("sort"),
  };

  const db = getDb();
  const jobs = listJobs(db, {
    search: query.q,
    status: STATUSES.find((status) => status === query.status),
    remote: query.remote === "yes" ? true : query.remote === "no" ? false : undefined,
    source: JOB_SOURCES.find((source) => source === query.source),
    closed: query.open === "no",
    internship: query.type === "internship" ? true : query.type === "job" ? false : undefined,
    sort: query.sort === "newest" || query.sort === "match" ? query.sort : "priority",
  });
  const { scoring } = getSettings(db);
  const pages = Math.max(1, Math.ceil(jobs.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(get("page"))) || 1));
  const pageHref = (number: number) => `/jobs?${new URLSearchParams({ ...query, page: String(number) })}`;

  const companies = listCompanies(db);
  const failing = companies.filter((company) => company.status === "error").length;
  const lastFetch = getLastFetch(db);
  const warnings = lastFetch?.warnings ?? [];
  const bySource = describeBySource(lastFetch?.newBySource);
  const adzunaCalls = countAdzunaCalls(db);
  const filtered = Object.values(query).some(Boolean);

  return (
    <Page
      wide
      title="Jobs"
      description="Jobs that match your filters."
      actions={
        <div className="flex flex-wrap gap-2">
          <ReapplyFilters />
          <ScoreButton initial={getRunProgress(db, "score")} missingKey={getMissingKey(getSettings(db).ai)} />
          <FetchButton initial={getRunProgress(db, "fetch")} />
        </div>
      }
    >
      <AddJob />

      {lastFetch && (
        <details className="mt-3 rounded-xl border px-4 py-3 text-sm">
          <summary className="cursor-pointer">
            Last fetch: {lastFetch.new ?? 0} new{bySource && ` (${bySource})`} · {warnings.length}{" "}
            {warnings.length === 1 ? "warning" : "warnings"} · Adzuna calls used: {adzunaCalls}
          </summary>
          {(lastFetch.discovered?.length ?? 0) > 0 && (
            <p className="mt-2 text-muted-foreground">
              Boards found and added to the watchlist: {lastFetch.discovered?.join(", ")}
            </p>
          )}
          {(lastFetch.fromCareerPages ?? 0) > 0 && (
            <p className="mt-2 text-muted-foreground">
              Full descriptions read from careers pages: {lastFetch.fromCareerPages}
            </p>
          )}
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </details>
      )}

      {/* One row on desktop. Short placeholder labels keep it narrow; each select still has a name for screen readers. */}
      <form className="mt-6 flex flex-wrap items-center gap-2 xl:flex-nowrap xl:gap-1.5" role="search">
        <Input
          type="search"
          name="q"
          defaultValue={query.q}
          aria-label="Search"
          placeholder="Title, company or location"
          className="w-full sm:w-64 xl:w-auto xl:min-w-32 xl:flex-1"
        />
        <select name="status" defaultValue={query.status} aria-label="Status" className={selectClass}>
          <option value="">Status</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {FILTER_STATUS_LABELS[status] ?? getStatusLabel(status).replace(/^./, (letter) => letter.toUpperCase())}
            </option>
          ))}
        </select>
        <select name="source" defaultValue={query.source} aria-label="Source" className={selectClass}>
          <option value="">Source</option>
          {JOB_SOURCES.map((source) => (
            <option key={source} value={source}>
              {SOURCE_LABELS[source]}
            </option>
          ))}
        </select>
        <select name="remote" defaultValue={query.remote} aria-label="Remote" className={selectClass}>
          <option value="">Remote?</option>
          <option value="yes">Remote</option>
          <option value="no">Not remote</option>
        </select>
        <select name="type" defaultValue={query.type} aria-label="Internships" className={selectClass}>
          <option value="">All types</option>
          <option value="job">Jobs only</option>
          <option value="internship">Internships</option>
        </select>
        <select name="open" defaultValue={query.open} aria-label="Open or closed" className={selectClass}>
          <option value="">Open</option>
          <option value="no">Closed</option>
        </select>
        <select name="sort" defaultValue={query.sort} aria-label="Sort by" className={selectClass}>
          <option value="">Apply first</option>
          <option value="match">Best match</option>
          <option value="newest">Newest</option>
        </select>
        <Button type="submit" variant="outline" className="shrink-0">
          Search
        </Button>
        {filtered && (
          <Button asChild variant="ghost" size="icon" className="shrink-0">
            <Link href="/jobs" aria-label="Clear filters" title="Clear filters">
              <XIcon aria-hidden />
            </Link>
          </Button>
        )}
      </form>

      <div className="mt-4 mb-2 flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
        <p>
          {jobs.length} {jobs.length === 1 ? "job" : "jobs"}
        </p>
        <Link href="/jobs/companies" className="underline underline-offset-4">
          Watchlist: {companies.length} companies{failing > 0 && `, ${failing} failing`}
        </Link>
      </div>

      {jobs.length === 0 ? (
        <EmptyState>
          {filtered ? "No jobs match this search." : "No jobs yet. Use “Fetch now” to look for some."}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-muted-foreground">
              <tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium sm:[&>th]:px-4">
                <th>Job</th>
                <th className="hidden md:table-cell">Location</th>
                <th className="hidden sm:table-cell">Posted</th>
                <th>Match</th>
                <th title="Match × freshness × watchlist boost × shortlist boost">Priority</th>
                <th className="hidden sm:table-cell">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {jobs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((job) => {
                const location = formatLocation(job);
                const posted = (
                  <>
                    {formatAge(job.postedAt ?? job.firstSeenAt)} ago
                    {job.tier === "priority" && <Badge>Fresh</Badge>}
                  </>
                );
                return (
                  <tr key={job.id} className="relative hover:bg-muted [&>td]:px-3 [&>td]:py-2.5 sm:[&>td]:px-4">
                    <td>
                      {/* The link covers the whole row, so the row is clickable and works with a keyboard. */}
                      <Link href={`/jobs/${job.id}`} className="font-medium after:absolute after:inset-0">
                        {job.title}
                      </Link>
                      <p className="text-muted-foreground">{job.company}</p>
                      {/* On a phone, the hidden columns fold in here. */}
                      <p className="line-clamp-1 text-xs text-muted-foreground md:hidden">{location}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground sm:hidden">
                        {posted}
                        <JobBadges job={job} />
                      </div>
                    </td>
                    <td className="hidden max-w-60 md:table-cell">
                      <p className="line-clamp-2">{location}</p>
                    </td>
                    <td className="hidden sm:table-cell">
                      <p className="flex flex-wrap items-center gap-1.5 whitespace-nowrap">{posted}</p>
                    </td>
                    <td>
                      <Match score={job.fitScore} />
                    </td>
                    <td>
                      <Priority priority={job.priority} match={job.fitScore} scoring={scoring} />
                    </td>
                    <td className="hidden sm:table-cell">
                      <JobBadges job={job} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {page > 1 && (
            <Button asChild variant="outline">
              <Link href={pageHref(page - 1)}>Previous</Link>
            </Button>
          )}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages && (
            <Button asChild variant="outline">
              <Link href={pageHref(page + 1)}>Next</Link>
            </Button>
          )}
        </nav>
      )}
    </Page>
  );
}
