/** Shorter than this, a description is probably an excerpt. */
export const PARTIAL_UNDER = 800;

/** Adzuna only gives an excerpt, and some boards give very little. Unless I pasted the full text. */
export const isPartial = (job: { source: string; descriptionLength: number; descriptionByMe: boolean }) =>
  !job.descriptionByMe && (job.source === "adzuna" || job.descriptionLength < PARTIAL_UNDER);

export const isJobPartial = (job: { source: string; descriptionText: string; descriptionByMe: boolean }) =>
  isPartial({ ...job, descriptionLength: job.descriptionText.length });
