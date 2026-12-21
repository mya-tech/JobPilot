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
import { FreshTag, getStatusLabel, JobBadges, Match, Priority } from "@/components/badge";
import { Chip, Chips } from "@/components/chips";
import { formatLocation } from "@/components/location";
import { describeBySource, SOURCE_LABELS } from "@/components/sources";
import { EmptyState, Page } from "@/components/page";
import { ScoreButton } from "@/components/score-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { AddJob } from "./add-job";
import { FetchButton } from "./fetch-button";
import { ReapplyFilters } from "./reapply-filters";

export const metadata: Metadata = { title: "Jobs" };

const PAGE_SIZE = 50;
/** Shorter than the badges, so the filter row fits on one line. */
const FILTER_STATUS_LABELS: Partial<Record<string, string>> = { filtered: "Filtered", too_old: "Too old" };
const STATUSES = [...JOB_STATUSES, "applied"] as const;
// On one row (lg), each select gives up width rather than pushing the row past the edge.
const selectWrapper = "lg:min-w-0 lg:shrink";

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
  const statusHref = (status: string) => {
    const params = new URLSearchParams(Object.entries({ ...query, status }).filter(([, value]) => value));
    return `/jobs${params.size > 0 ? `?${params}` : ""}`;
  };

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
        <div className="flex flex-wrap items-start gap-2">
          <ReapplyFilters />
          <ScoreButton initial={getRunProgress(db, "score")} missingKey={getMissingKey(getSettings(db).ai)} />
          <FetchButton initial={getRunProgress(db, "fetch")} />
        </div>
      }
    >
      <AddJob />

      {lastFetch && (
        <details className="mt-4 rounded-2xl border px-5 py-3.5 text-small">
          <summary className="cursor-pointer text-muted-foreground marker:text-muted-foreground">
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

      <form className="mt-10 space-y-4" role="search">
        <Input
          id="search"
          type="search"
          name="q"
          defaultValue={query.q}
          aria-label="Search"
          placeholder="Search by title, company or location"
        />
        {query.status && <input type="hidden" name="status" value={query.status} />}
        {/* One row on desktop; each select still has a name for screen readers. */}
        <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
          <Select name="source" defaultValue={query.source} aria-label="Source" wrapperClassName={selectWrapper}>
            <option value="">All sources</option>
            {JOB_SOURCES.map((source) => (
              <option key={source} value={source}>
                {SOURCE_LABELS[source]}
              </option>
            ))}
          </Select>
          <Select name="remote" defaultValue={query.remote} aria-label="Remote" wrapperClassName={selectWrapper}>
            <option value="">Remote or not</option>
            <option value="yes">Remote</option>
            <option value="no">Not remote</option>
          </Select>
          <Select name="type" defaultValue={query.type} aria-label="Internships" wrapperClassName={selectWrapper}>
            <option value="">All types</option>
            <option value="job">Jobs only</option>
            <option value="internship">Internships</option>
          </Select>
          <Select name="open" defaultValue={query.open} aria-label="Open or closed" wrapperClassName={selectWrapper}>
            <option value="">Open</option>
            <option value="no">Closed</option>
          </Select>
          <Select name="sort" defaultValue={query.sort} aria-label="Sort by" wrapperClassName={selectWrapper}>
            <option value="">Apply first</option>
            <option value="match">Best match</option>
            <option value="newest">Newest</option>
          </Select>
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
        </div>
      </form>

      <div className="mt-5">
        <Chips label="Status">
          <Chip href={statusHref("")} selected={!query.status}>
            All
          </Chip>
          {STATUSES.map((status) => (
            <Chip key={status} href={statusHref(status)} selected={query.status === status}>
              {FILTER_STATUS_LABELS[status] ?? getStatusLabel(status).replace(/^./, (letter) => letter.toUpperCase())}
            </Chip>
          ))}
        </Chips>
      </div>

      <div className="mt-8 mb-1 flex flex-wrap justify-between gap-2 text-small text-muted-foreground">
        <p>
          {jobs.length} {jobs.length === 1 ? "job" : "jobs"}
        </p>
        <Link href="/settings/job-search/watchlist" className="text-foreground underline-offset-4 hover:underline">
          Watchlist: {companies.length} companies{failing > 0 && `, ${failing} failing`}
        </Link>
      </div>

      {jobs.length === 0 ? (
        <EmptyState>
          {filtered ? "No jobs match this search." : "No jobs yet. Use “Fetch now” to look for some."}
        </EmptyState>
      ) : (
        <div className="-mx-2 overflow-x-auto sm:mx-0">
          <table className="w-full text-left">
            <thead className="border-b text-xs text-muted-foreground">
              <tr className="[&>th]:px-2 [&>th]:py-3 [&>th]:font-normal sm:[&>th]:px-3">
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
                    {job.tier === "priority" && <FreshTag />}
                  </>
                );
                return (
                  <tr key={job.id} className="relative align-top hover:bg-muted/60 [&>td]:px-2 [&>td]:py-4 sm:[&>td]:px-3">
                    <td>
                      {/* The link covers the whole row, so the row is clickable and works with a keyboard. */}
                      <Link href={`/jobs/${job.id}`} className="font-medium after:absolute after:inset-0">
                        {job.title}
                      </Link>
                      <p className="text-small text-muted-foreground">{job.company}</p>
                      {/* On a phone, the hidden columns fold in here. */}
                      <p className="line-clamp-1 text-small text-muted-foreground md:hidden">{location}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-small text-muted-foreground sm:hidden">
                        {posted}
                        <JobBadges job={job} />
                      </div>
                    </td>
                    <td className="hidden max-w-60 text-small md:table-cell">
                      <p className="line-clamp-2">{location}</p>
                    </td>
                    <td className="hidden text-small sm:table-cell">
                      <p className="flex flex-wrap items-center gap-1.5 whitespace-nowrap">{posted}</p>
                    </td>
                    <td className="text-small">
                      <Match score={job.fitScore} />
                    </td>
                    <td className="text-small">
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
        <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-3 text-small text-muted-foreground">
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
