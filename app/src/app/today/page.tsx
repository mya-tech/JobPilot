import { getDb } from "@jobpilot/core/db";
import type { ListedJob } from "@jobpilot/core/jobs";
import { getRunProgress } from "@jobpilot/core/runs";
import { getMissingKey } from "@jobpilot/core/scoring/providers";
import { getSettings } from "@jobpilot/core/settings";
import { getLastScoring } from "@jobpilot/core/scoring";
import { formatAge } from "@jobpilot/core/time";
import { getToday } from "@jobpilot/core/today";
import { ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TierBadge } from "@/components/badge";
import { formatCost } from "@/components/money";
import { EmptyState, Page } from "@/components/page";
import { ReviewButtons } from "@/components/review-buttons";
import { ScoreButton } from "@/components/score-button";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Today" };

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-xl border p-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1">
        <span className="text-2xl font-semibold">{value}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </dd>
    </div>
  );
}

function TopJob({ job }: { job: ListedJob }) {
  const { reasons = [], gaps = [] } = job.fitDetails ?? {};
  return (
    <li className="flex gap-4 rounded-xl border p-4">
      <div className="w-10 shrink-0 text-center">
        <p className="text-2xl font-semibold">{job.fitScore}</p>
        <p className="text-xs text-muted-foreground">fit</p>
      </div>
      <div className="min-w-0 flex-1">
        <Link href={`/jobs/${job.id}`} className="font-medium hover:underline">
          {job.title}
        </Link>
        <p className="text-sm text-muted-foreground">
          {job.company} · {job.location ?? "Unknown location"}
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <TierBadge tier={job.tier} /> {formatAge(job.postedAt ?? job.firstSeenAt)} old · Priority score{" "}
          {Math.round(job.priority ?? 0)}
        </p>
        <ul className="mt-2 space-y-1 text-sm">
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
        <div className="mt-3 flex flex-wrap gap-2">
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

  return (
    <Page
      title="Today"
      description="The best jobs you haven't reviewed yet."
      actions={<ScoreButton initial={getRunProgress(db, "score")} missingKey={getMissingKey(getSettings(db).ai)} />}
    >
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="New 🔴 jobs" value={today.newPriority} />
        <Stat label="Good matches" value={today.aboveThreshold} hint={`Fit of ${today.minFitScore} or more`} />
        <Stat label="Applied this week" value={today.appliedThisWeek} hint="Since Monday" />
        <Stat
          label="Scoring this month"
          value={today.spentThisMonth > 0 && today.spentThisMonth < 0.01 ? "<$0.01" : formatCost(today.spentThisMonth)}
          hint={`of ${formatCost(today.monthlyBudget)}`}
        />
      </dl>

      <div className="mt-8 mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold">Top jobs</h2>
        <p className="text-sm text-muted-foreground">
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
            <TopJob key={job.id} job={job} />
          ))}
        </ol>
      )}
    </Page>
  );
}
