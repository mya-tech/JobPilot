/** Shorter than this, a description is probably an excerpt. */
export const PARTIAL_UNDER = 800;

interface Described {
  source: string;
  descriptionByMe: boolean;
  /** The employer's page the full description came from. */
  descriptionUrl?: string | null;
}

/**
 * Adzuna only gives an excerpt, and some boards give very little. Unless I pasted
 * the full text, or it was read from the employer's page.
 */
export const isPartial = (job: Described & { descriptionLength: number }) =>
  !job.descriptionByMe && !job.descriptionUrl && (job.source === "adzuna" || job.descriptionLength < PARTIAL_UNDER);

export const isJobPartial = (job: Described & { descriptionText: string }) =>
  isPartial({ ...job, descriptionLength: job.descriptionText.length });
