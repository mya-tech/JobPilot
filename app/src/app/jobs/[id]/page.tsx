import { getApplication } from "@jobpilot/core/applications";
import { getDb } from "@jobpilot/core/db";
import { getDuplicates, getJob } from "@jobpilot/core/jobs";
import { formatAge, formatDate, formatDateTime, toDateInput } from "@jobpilot/core/time";
import { ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobBadges } from "@/components/badge";
import { Page } from "@/components/page";
import { ReviewButtons } from "@/components/review-buttons";
import { Button } from "@/components/ui/button";
import { EditJob } from "./edit-job";
import { Fit } from "./fit";
import { MarkApplied } from "./mark-applied";
import { UndoApplied } from "./undo-applied";

function findJob(id: string) {
  const job = /^\d+$/.test(id) ? getJob(getDb(), Number(id)) : undefined;
  return job ?? notFound();
}

export async function generateMetadata({ params }: PageProps<"/jobs/[id]">): Promise<Metadata> {
  const job = findJob((await params).id);
  return { title: `${job.title} at ${job.company}` };
}

export default async function JobPage({ params }: PageProps<"/jobs/[id]">) {
  const job = findJob((await params).id);
  const duplicates = getDuplicates(getDb(), job.id);
  const application = getApplication(getDb(), job.id);

  const details = [
    ["Location", job.location ?? "Unknown"],
    ["Remote", job.remote ? "Yes" : "No"],
    [
      "Posted",
      job.postedAt ? `${formatDateTime(job.postedAt)} (${formatAge(job.postedAt)} ago)` : "Unknown",
    ],
    ["First seen", formatDateTime(job.firstSeenAt)],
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
      <div className="space-y-5">
        <section className="rounded-xl border p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <JobBadges job={{ ...job, applicationStatus: application?.status ?? null }} />
            {!application && !job.duplicateOfId && (
              <div className="flex flex-wrap gap-2">
                <ReviewButtons jobId={job.id} status={job.status} title={job.title} />
              </div>
            )}
          </div>
          <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[8rem_1fr]">
            {details.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {job.duplicateOfId && (
            <p className="mt-4 text-sm">
              This is a copy of{" "}
              <Link href={`/jobs/${job.duplicateOfId}`} className="underline underline-offset-4">
                the same job from a better source
              </Link>
              . Use that one to apply.
            </p>
          )}
          {duplicates.length > 0 && (
            <p className="mt-4 text-sm">
              Also found on:{" "}
              {duplicates.map((duplicate) => (
                <a
                  key={duplicate.id}
                  href={duplicate.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mr-2 underline underline-offset-4"
                >
                  {duplicate.source}
                </a>
              ))}
            </p>
          )}
        </section>

        {job.fitScore !== null && job.fitDetails && <Fit score={job.fitScore} details={job.fitDetails} />}

        {!job.duplicateOfId && (
          <section className="rounded-xl border p-5">
            <h2 className="mb-3 text-base font-semibold">Application</h2>
            {application ? (
              <div className="text-sm">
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
          </section>
        )}

        {job.source === "manual" && (
          <section className="rounded-xl border p-5">
            <h2 className="mb-3 text-base font-semibold">Job details</h2>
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
          </section>
        )}

        {job.source !== "manual" && (
          <section className="rounded-xl border p-5">
            <h2 className="text-base font-semibold">Description</h2>
            {job.source === "adzuna" && (
              <p className="mt-1 text-sm text-muted-foreground">
                Adzuna only shares an excerpt. Open the posting to read all of it.
              </p>
            )}
            {/* Plain text on purpose: the posting's HTML is untrusted. */}
            <div className="mt-3 break-words whitespace-pre-wrap">
              {job.descriptionText || "This posting has no description."}
            </div>
          </section>
        )}
      </div>
    </Page>
  );
}
