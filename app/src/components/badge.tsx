export function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-block rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap text-muted-foreground first-letter:uppercase">
      {children}
    </span>
  );
}

/** Where a job stands. Once the employer has it, that matters more than my own label. */
export function JobBadges({
  job,
}: {
  job: { status: string; applicationStatus: string | null; closedAt: Date | null };
}) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {job.applicationStatus ? (
        <span className="inline-block rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground first-letter:uppercase">
          {job.applicationStatus}
        </span>
      ) : (
        (job.status !== "new" || !job.closedAt) && <Badge>{job.status}</Badge>
      )}
      {job.closedAt && <Badge>closed</Badge>}
    </span>
  );
}
