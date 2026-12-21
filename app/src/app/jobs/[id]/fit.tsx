import type { FitDetails } from "@jobpilot/core/scoring/fit";
import { getMatchLabel } from "@jobpilot/core/scoring/priority";
import { Badge } from "@/components/badge";
import { Card, SectionTitle } from "@/components/page";
import { RetryScore } from "./retry-score";

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="font-medium">{title}</h3>
      <ul className="mt-1.5 list-disc space-y-1.5 pl-5 text-muted-foreground marker:text-muted-foreground/60">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** The match score, its reasons and gaps, and the priority it gives. */
export function Fit({
  jobId,
  score,
  details,
  priority,
  lowConfidence = false,
  children,
}: {
  jobId: number;
  score: number | null;
  details: FitDetails;
  /** "Priority 74 · High", shown under the title. */
  priority: React.ReactNode;
  /** Scored from an excerpt. */
  lowConfidence?: boolean;
  /** Actions shown next to the title. */
  children?: React.ReactNode;
}) {
  if (details.method === "failed") {
    return (
      <Card>
        <SectionTitle>Match score failed</SectionTitle>
        <p className="mt-1 text-small text-muted-foreground">
          The AI gave an unusable answer twice. It isn&apos;t tried again by itself, so it can&apos;t keep costing money.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <RetryScore jobId={jobId} />
          {children}
        </div>
      </Card>
    );
  }
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle>
          Match: {score}/100{getMatchLabel(score) && ` · ${getMatchLabel(score)}`}
        </SectionTitle>
        {children}
      </div>
      {priority}
      {lowConfidence && (
        <p className="mt-2 text-small text-muted-foreground">
          Low confidence: scored from an excerpt. It&apos;s scored again when the full description is found.
        </p>
      )}
      <div className="mt-5 space-y-5 text-small">
        {details.method === "ai" && (
          <div className="flex flex-wrap gap-1">
            <Badge>{details.roleLevel === "intern" ? "internship" : details.roleLevel}</Badge>
            {details.yearsRequired !== null && <Badge>{details.yearsRequired}+ years</Badge>}
            {details.isBilingual && <Badge>English and French</Badge>}
          </div>
        )}
        <List
          title="Why it matches"
          items={[...(details.method === "ai" && details.domainMatch ? [`Same field: ${details.domainMatch}`] : []), ...details.reasons]}
        />
        <List title="Gaps" items={details.gaps} />
        {details.method === "ai" && <List title="Good to know (doesn't change the score)" items={details.notes ?? []} />}
        {details.method === "ai" && <List title="Required, and missing from your profile" items={details.mustHaveMissing} />}
        {details.method === "precheck" && (
          <p className="text-muted-foreground">Scored by the free keyword check, without AI.</p>
        )}
      </div>
    </Card>
  );
}
