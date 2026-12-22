import { getApplication } from "@jobpilot/core/applications";
import { getDb } from "@jobpilot/core/db";
import { getDuplicates, getJob, getJobPriority, isPartial } from "@jobpilot/core/jobs";
import { getBoardSearch } from "@jobpilot/core/fetch/discover";
import { getPriorityLevel } from "@jobpilot/core/scoring/priority";
import { getSettings } from "@jobpilot/core/settings";
import { getResumeText, listResumeVersions } from "@jobpilot/core/tailoring";
import { analyzeDescription } from "@jobpilot/core/tailoring/sanitize";
import { formatAge, formatDate, formatDateTime, toDateInput } from "@jobpilot/core/time";
import { ExternalLinkIcon, ShieldAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, JobBadges } from "@/components/badge";
import { CopyButton } from "@/components/copy-button";
import { Card, Page, SectionTitle } from "@/components/page";
import { Row, Rows } from "@/components/rows";
import { ReviewButtons } from "@/components/review-buttons";
import { Button } from "@/components/ui/button";
import { EditJob } from "./edit-job";
import { Fit } from "./fit";
import { MarkApplied } from "./mark-applied";
import { PasteDescription } from "./paste-description";
import { PasteLink } from "./paste-link";
import { type ShownVersion, TailoredResume } from "./resume";
import { ScoreJob } from "./score-job";
import { UndoApplied } from "./undo-applied";

/** Where the full description could come from. Adzuna's own links are never opened. */
function describeSearch(
  job: { source: string; company: string },
  search: ReturnType<typeof getBoardSearch>,
): string {
  if (job.source !== "adzuna") return "The job board only gives this much. The score is less reliable.";
  if (!search) return `Adzuna only shares an excerpt. The next fetch looks for ${job.company}'s own job board to get the full text.`;
  if (search.result === "removed") return `Adzuna only shares an excerpt, and you removed ${job.company}'s board from the watchlist.`;
  if (search.result === "found") return `Adzuna only shares an excerpt. ${job.company}'s board was found, but not this job on it.`;
  return `Adzuna only shares an excerpt. No public board was found for ${job.company} on ${formatDate(search.checkedAt)}. JobPilot looks again after 30 days.`;
}

/** Adzuna's salaries for Canadian searches are in Canadian dollars. */
function formatSalary(job: { salaryMin: number | null; salaryMax: number | null; salaryPredicted: boolean | null }) {
  const amounts = [job.salaryMin, job.salaryMax].filter((value): value is number => value !== null && value > 0);
  if (amounts.length === 0) return null;
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  const hourly = high < 500;
  const number = (value: number) => value.toLocaleString("en-CA", { maximumFractionDigits: hourly ? 2 : 0 });
  const range = low === high ? `CA$${number(low)}` : `CA$${number(low)}–${number(high)}`;
  return `${range} ${hourly ? "an hour" : "a year"}${job.salaryPredicted ? " (estimated by Adzuna)" : ""}`;
}

/** Why the resume can't be tailored to this job yet, or null. */
function tailorBlock(job: { duplicateOfId: number | null; descriptionText: string }) {
  if (job.duplicateOfId) return "Tailor on the main copy of this job.";
  if (job.descriptionText.trim().length < 100) return "Get the full description first.";
  return null;
}

/** Instructions aimed at AI found in the posting. Shown, never followed. */
function TrapBadge({ traps }: { traps: { where: "hidden" | "visible"; text: string }[] }) {
  return (
    <details className="relative text-small font-normal">
      <summary
        className="flex cursor-pointer list-none items-center gap-1 rounded-full bg-destructive/10 px-2 py-px text-xs text-destructive"
        title="Instructions aimed at AI were found and ignored"
      >
        <ShieldAlertIcon aria-hidden className="size-3.5" />
        {traps.length === 1 ? "1 trap" : `${traps.length} traps`}
      </summary>
      <div className="absolute left-0 z-10 mt-2 w-80 space-y-2 rounded-2xl border bg-background p-4 shadow-lg">
        <p className="text-muted-foreground">Instructions aimed at AI. They&apos;re ignored and never reach the AI as instructions.</p>
        <ul className="list-disc space-y-1 pl-5">
          {traps.map((trap) => (
            <li key={trap.text}>
              <span className="text-muted-foreground">{trap.where === "hidden" ? "Hidden: " : "Visible: "}</span>
              {trap.text}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

function findJob(id: string) {
  const job = /^\d+$/.test(id) ? getJob(getDb(), Number(id)) : undefined;
  return job ?? notFound();
}

export async function generateMetadata({ params }: PageProps<"/jobs/[id]">): Promise<Metadata> {
  const job = findJob((await params).id);
  return { title: `${job.title} at ${job.company}` };
}

export default async function JobPage({ params, searchParams }: PageProps<"/jobs/[id]">) {
  const job = findJob((await params).id);
  const picked = Number((await searchParams).resume);
  const versions = listResumeVersions(getDb(), job.id);
  const current = versions.find((version) => version.id === picked) ?? versions[0] ?? null;
  const shown: ShownVersion | null = current && {
    id: current.id,
    status: current.status,
    issues: current.issues,
    content: current.content,
    pdfReady: current.pdfPath !== null && current.content?.pdf?.ok === true,
    model: current.model,
    cost: current.cost,
    date: formatDateTime(current.createdAt),
    text: current.status === "ready" ? getResumeText(current) : "",
  };
  const { traps } = analyzeDescription(job);
  const salary = formatSalary(job);
  const duplicates = getDuplicates(getDb(), job.id);
  const application = getApplication(getDb(), job.id);
  const partial = isPartial({ ...job, descriptionLength: job.descriptionText.length });
  const priority = getJobPriority(getDb(), job);
  const priorityLine = priority !== null && (
    <p className="mt-1 text-small">
      <span>
        Priority {Math.round(priority)} · {getPriorityLevel(priority, job.fitScore, getSettings(getDb()).scoring)}
      </span>
      <span className="block text-muted-foreground">
        Priority combines match, freshness, shortlist and watchlist.
      </span>
    </p>
  );

  const details = [
    ["Location", job.location ?? "Unknown"],
    ["Remote", job.remote ? "Yes" : "No"],
    [
      "Posted",
      job.postedAt ? `${formatDateTime(job.postedAt)} (${formatAge(job.postedAt)} ago)` : "Unknown",
    ],
    ["First seen", formatDateTime(job.firstSeenAt)],
    ...(salary ? [["Salary", salary]] : []),
    ["Experience", job.yearsRequired === null ? "Not stated" : `${job.yearsRequired} years or more`],
    ["Language", job.language === "fr" ? "French" : "English"],
    ["Source", job.source === "manual" ? "added by hand" : job.source],
    ...(job.closedAt ? [["Closed", formatDateTime(job.closedAt)]] : []),
  ];

  return (
    <Page
      title={job.title}
      description={job.company}
      actions={
        <Button asChild>
          <a href={job.url} target="_blank" rel="noreferrer">
            Open posting <ExternalLinkIcon aria-hidden />
          </a>
        </Button>
      }
    >
      <div className="space-y-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <JobBadges job={{ ...job, applicationStatus: application?.status ?? null }} />
          {!application && !job.duplicateOfId && (
            <div className="flex flex-wrap gap-2">
              <ReviewButtons jobId={job.id} status={job.status} title={job.title} />
            </div>
          )}
        </div>

        {(job.duplicateOfId || duplicates.length > 0) && (
          <div className="-mt-4 space-y-1 text-small text-muted-foreground">
            {job.duplicateOfId && (
              <p>
                This is a copy of <Link href={`/jobs/${job.duplicateOfId}`} className="text-brand underline-offset-4 hover:underline">the same job from a better source</Link>. Use that one to apply.
              </p>
            )}
            {duplicates.length > 0 && (
              <p>
                Also found on:{" "}
                {duplicates.map((duplicate) => (
                  <a key={duplicate.id} href={duplicate.url} target="_blank" rel="noreferrer" className="mr-2 text-brand underline-offset-4 hover:underline">
                    {duplicate.source}
                  </a>
                ))}
              </p>
            )}
          </div>
        )}

        <Rows title="Details">
          {details.map(([label, value]) => (
            <Row key={label} label={label} className="py-3">
              <span className="text-muted-foreground">{value}</span>
            </Row>
          ))}
        </Rows>

        {!job.duplicateOfId &&
          (job.fitDetails ? (
            <Fit
              jobId={job.id}
              score={job.fitScore}
              details={job.fitDetails}
              priority={priorityLine}
              // Scores from before confidence was stored: judge by the description now.
              lowConfidence={
                job.fitDetails.method === "ai" &&
                (job.fitDetails.confidence === "low" || (job.fitDetails.confidence === undefined && partial))
              }
            >
              <ScoreJob jobId={job.id} scored />
            </Fit>
          ) : (
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <SectionTitle>Match</SectionTitle>
                <p className="text-small text-muted-foreground">Not scored yet.</p>
              </div>
              <ScoreJob jobId={job.id} scored={false} />
            </Card>
          ))}

        {!job.duplicateOfId && (
          <Card>
            <SectionTitle className="mb-3">Application</SectionTitle>
            {application ? (
              <div className="text-small">
                <p>
                  Applied{application.submittedAt && ` on ${formatDate(application.submittedAt)}`}
                  {application.mode === "manual" && ", by you"}.
                </p>
                {application.note && (
                  <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{application.note}</p>
                )}
                {application.mode === "manual" && application.status === "applied" && <UndoApplied jobId={job.id} />}
              </div>
            ) : (
              <MarkApplied jobId={job.id} today={toDateInput(new Date())} />
            )}
          </Card>
        )}

        {!job.duplicateOfId && (
          <TailoredResume
            jobId={job.id}
            canTailor={tailorBlock(job)}
            version={shown}
            versions={versions.map((version, index) => ({
              id: version.id,
              selected: version.id === current?.id,
              label: `${formatDateTime(version.createdAt)}${version.parentId ? " · your edit" : ""}${version.status === "failed" ? " · stopped" : ""}${index === 0 ? " · latest" : ""}`,
            }))}
          />
        )}

        {job.source === "manual" && (
          <Card>
            <SectionTitle className="mb-3">Job details</SectionTitle>
            <EditJob
              jobId={job.id}
              details={{
                title: job.title,
                company: job.company,
                location: job.location ?? "",
                remote: job.remote,
                description: job.descriptionText,
              }}
            />
          </Card>
        )}

        {job.source !== "manual" && (
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <h2 className="flex flex-wrap items-center gap-2 text-base font-medium">
                Description {partial && <Badge>Partial description</Badge>}
                {job.descriptionByMe && <Badge>Pasted by you</Badge>}
                {job.descriptionUrl && <Badge>From {new URL(job.descriptionUrl).hostname}</Badge>}
                {traps.length > 0 && <TrapBadge traps={traps} />}
              </h2>
              <CopyButton text={job.descriptionText} />
            </div>
            {partial && !job.duplicateOfId && (
              <div className="mt-4 space-y-2 text-small text-muted-foreground">
                <p>{describeSearch(job, getBoardSearch(getDb(), job.companyKey))}</p>
                <details>
                  <summary className="cursor-pointer text-foreground">Can&apos;t wait? Get the full description yourself</summary>
                  <div className="mt-3 space-y-4">
                    <PasteLink jobId={job.id} />
                    <div className="space-y-2">
                      <p className="text-xs">If the link doesn&apos;t work, copy the text from the posting instead.</p>
                      <PasteDescription jobId={job.id} />
                    </div>
                  </div>
                </details>
              </div>
            )}
            {/* Plain text on purpose: the posting's HTML is untrusted. */}
            <div className="mt-5 leading-7 break-words whitespace-pre-wrap">
              {job.descriptionText || "This posting has no description."}
            </div>
          </section>
        )}
      </div>
    </Page>
  );
}
