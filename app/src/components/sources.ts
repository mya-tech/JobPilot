import type { JOB_SOURCES } from "@jobpilot/core/db/schema";

type Source = (typeof JOB_SOURCES)[number];

export const SOURCE_LABELS: Record<Source, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  smartrecruiters: "SmartRecruiters",
  workable: "Workable",
  recruitee: "Recruitee",
  bamboohr: "BambooHR",
  teamtailor: "Teamtailor",
  workday: "Workday",
  adzuna: "Adzuna",
  manual: "Manual",
};

/** "Greenhouse 3 · Adzuna 2", biggest first. */
export const describeBySource = (counts: Partial<Record<Source, number>> | undefined) =>
  Object.entries(counts ?? {})
    .filter(([, n]) => n > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([source, n]) => `${SOURCE_LABELS[source as Source]} ${n}`)
    .join(" · ");
