import {
  getMatchLabel,
  getPriorityLevel,
  type MatchLabel,
} from "@jobpilot/core/scoring/priority";
import type { Settings } from "@jobpilot/core/settings/schema";

/** A light grey pill with muted text. Never coloured. */
export function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-block rounded-full bg-secondary px-2 py-px text-xs whitespace-nowrap text-muted-foreground first-letter:uppercase">
      {children}
    </span>
  );
}

/** Posted within the "Fresh" window. With the Match dot, the only colour in lists. */
export function FreshTag() {
  return (
    <span className="inline-block rounded-full bg-fresh/10 px-2 py-px text-xs font-medium whitespace-nowrap text-fresh">
      Fresh
    </span>
  );
}

const STATUS_LABELS: Record<string, string> = { filtered: "skipped (filter)", too_old: "skipped (too old)" };
export const getStatusLabel = (status: string) => STATUS_LABELS[status] ?? status;

/** Where a job stands. Once the employer has it, that matters more than my own label. */
export function JobBadges({
  job,
}: {
  job: { status: string; applicationStatus: string | null; closedAt: Date | null };
}) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {job.applicationStatus ? (
        <span className="inline-block rounded-full bg-secondary px-2 py-px text-xs font-medium whitespace-nowrap text-foreground first-letter:uppercase">
          {job.applicationStatus}
        </span>
      ) : (
        (job.status !== "new" || !job.closedAt) && <Badge>{getStatusLabel(job.status)}</Badge>
      )}
      {job.closedAt && <Badge>closed</Badge>}
    </span>
  );
}

const MATCH_DOTS: Record<MatchLabel, string> = {
  Strong: "bg-emerald-500",
  Good: "bg-sky-500",
  Stretch: "bg-amber-500",
  Weak: "bg-zinc-400 dark:bg-zinc-500",
};

/** "72 · Good" with a coloured dot, or "—" when not scored. The word carries the meaning, not the colour. */
export function Match({ score }: { score: number | null }) {
  const label = getMatchLabel(score);
  if (label === null) return <span className="text-muted-foreground" aria-label="Not scored">—</span>;
  return (
    // The label wraps under the number in narrow tables.
    <span className="inline-flex flex-wrap items-center gap-x-1.5 sm:flex-nowrap">
      <span className="inline-flex items-center gap-1.5">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${MATCH_DOTS[label]}`} />
        <span className="tabular-nums">{score}</span>
      </span>
      <span className="whitespace-nowrap text-muted-foreground">· {label}</span>
    </span>
  );
}

/** High, Medium or Low, with the number in a tooltip. "—" when not scored. */
export function Priority({
  priority,
  match,
  scoring,
}: {
  priority: number | null;
  match: number | null;
  scoring: Settings["scoring"];
}) {
  const level = getPriorityLevel(priority, match, scoring);
  if (level === null || priority === null) {
    return <span className="text-muted-foreground" aria-label="No priority, not scored">—</span>;
  }
  const number = Math.round(priority);
  return (
    <span
      title={`Priority ${number}`}
      aria-label={`${level} priority, ${number}`}
      className={level === "High" ? "font-medium" : level === "Low" ? "text-muted-foreground" : undefined}
    >
      {level}
    </span>
  );
}
