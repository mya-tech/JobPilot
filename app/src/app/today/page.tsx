import { getDb } from "@jobpilot/core/db";
import type { ListedJob } from "@jobpilot/core/jobs";
import { getRunProgress } from "@jobpilot/core/runs";
import { getMissingKey } from "@jobpilot/core/scoring/providers";
import { getSettings } from "@jobpilot/core/settings";
import type { Settings } from "@jobpilot/core/settings/schema";
import { getTierLabels } from "@jobpilot/core/scoring/priority";
import { getLastScoring } from "@jobpilot/core/scoring";
import { formatAge } from "@jobpilot/core/time";
import { getToday } from "@jobpilot/core/today";
import { ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FreshTag, Match, Priority } from "@/components/badge";
import { formatLocation } from "@/components/location";
import { formatCost } from "@/components/money";
import { EmptyState, Page, SectionTitle } from "@/components/page";
import { UsageBar } from "@/components/usage-bar";
import { ReviewButtons } from "@/components/review-buttons";
import { ScoreButton } from "@/components/score-button";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Today" };

function Stat({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: string | number;
  hint?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border px-4 py-3.5">
      <dt className="text-small text-muted-foreground">{label}</dt>
      <dd className="mt-1">
        <span className="text-title font-normal tabular-nums">{value}</span>
        {hint && <span className="block text-small text-muted-foreground">{hint}</span>}
        {children}
      </dd>
    </div>
  );
}

function TopJob({ job, scoring }: { job: ListedJob; scoring: Settings["scoring"] }) {
  const details = job.fitDetails;
  const domain = details?.method === "ai" && details.domainMatch ? [`Same field: ${details.domainMatch}`] : [];
  const reasons = [...domain, ...(details?.reasons ?? [])];
  const gaps = details?.gaps ?? [];
  return (
    <li className="rounded-2xl border p-5">
      <div className="min-w-0">
        <Link href={`/jobs/${job.id}`} className="font-medium hover:underline">
          {job.title}
        </Link>
        <p className="text-small text-muted-foreground">
          {job.company} · {formatLocation(job)}
        </p>
        <dl className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-small">
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Match</dt>
            <dd>
              <Match score={job.fitScore} />
            </dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Priority</dt>
            <dd>
              <Priority priority={job.priority} match={job.fitScore} scoring={scoring} />
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">Posted</dt>
            <dd className="flex items-center gap-1.5">
              {formatAge(job.postedAt ?? job.firstSeenAt)} ago {job.tier === "priority" && <FreshTag />}
            </dd>
          </div>
        </dl>
        <ul className="mt-3 space-y-1 text-small">
          {reasons.slice(0, 2).map((reason) => (
            <li key={reason}>
              <span aria-label="Reason">✓</span> {reason}
            </li>
          ))}
          {gaps.slice(0, 1).map((gap) => (
            <li key={gap} className="text-muted-foreground">
              <span aria-label="Gap">△</span> {gap}
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <ReviewButtons jobId={job.id} status={job.status} title={job.title} />
          <Button asChild size="sm" variant="ghost">
            <a href={job.url} target="_blank" rel="noreferrer">
              Open <ExternalLinkIcon aria-hidden />
            </a>
          </Button>
        </div>
      </div>
    </li>
  );
}

export default function TodayPage() {
  const db = getDb();
  const today = getToday(db);
  const lastScoring = getLastScoring(db);
  const { freshness, ai, scoring } = getSettings(db);

  return (
    <Page
      title="Today"
      description="The best jobs you haven't reviewed yet."
      actions={<ScoreButton initial={getRunProgress(db, "score")} missingKey={getMissingKey(ai)} />}
    >
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Fresh new jobs" value={today.newPriority} hint={`Posted ${getTierLabels(freshness).priority.replace("Fresh ", "")} ago`} />
        <Stat label="Good matches" value={today.aboveThreshold} hint={`Match of ${today.minFitScore} or more`} />
        <Stat label="Applied this week" value={today.appliedThisWeek} hint="Since Monday" />
        <Stat
          label="Scoring this month"
          value={today.spentThisMonth > 0 && today.spentThisMonth < 0.01 ? "<$0.01" : formatCost(today.spentThisMonth)}
          hint={`of ${formatCost(today.monthlyBudget)}`}
        >
          {/* Black is what's left, like a usage limit. */}
          <span className="mt-2.5 block">
            <UsageBar
              label="Scoring budget left this month"
              value={Math.max(0, today.monthlyBudget - today.spentThisMonth)}
              max={today.monthlyBudget}
            />
          </span>
        </Stat>
      </dl>

      {today.shortlisted.length > 0 && (
        <>
          <SectionTitle className="mt-12 mb-4">Shortlisted, not applied yet</SectionTitle>
          <ol className="space-y-3">
            {today.shortlisted.map((job) => (
              <TopJob key={job.id} job={job} scoring={scoring} />
            ))}
          </ol>
        </>
      )}

      <div className="mt-12 mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <SectionTitle>Top unreviewed jobs</SectionTitle>
        <p className="text-small text-muted-foreground">
          {today.unscored > 0 && `${today.unscored} not scored yet`}
          {today.unscored > 0 && lastScoring && " · "}
          {lastScoring &&
            `Last run: ${lastScoring.ai + lastScoring.free} scored for ${formatCost(lastScoring.cost)}`}
        </p>
      </div>
      {today.top.length === 0 ? (
        <EmptyState>
          {today.unscored > 0 ? "Nothing is scored yet. Use “Score jobs” to rank them." : "No new jobs to review."}
        </EmptyState>
      ) : (
        <ol className="space-y-3">
          {today.top.map((job) => (
            <TopJob key={job.id} job={job} scoring={scoring} />
          ))}
        </ol>
      )}
    </Page>
  );
}
