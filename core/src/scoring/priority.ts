import type { Settings } from "../settings/schema";

type Freshness = Settings["freshness"];

export const TIERS = ["priority", "important", "normal", "low"] as const;
export type Tier = (typeof TIERS)[number];

/** When the job was posted, or when I first saw it if the date is missing or in the future. */
export const getPostedDate = (job: { postedAt: Date | null; firstSeenAt: Date }, now = new Date()) =>
  job.postedAt && job.postedAt <= now ? job.postedAt : job.firstSeenAt;

export function getTier(
  job: { postedAt: Date | null; firstSeenAt: Date },
  freshness: Freshness,
  now = new Date(),
): Tier {
  const hours = (now.getTime() - getPostedDate(job, now).getTime()) / 3_600_000;
  if (hours <= freshness.priorityMaxHours) return "priority";
  if (hours <= freshness.importantMaxHours) return "important";
  if (hours <= freshness.normalMaxHours) return "normal";
  return "low";
}

/** Fit × freshness weight × watchlist boost. Never stored, because it drops as a job ages. */
export const getPriority = (fitScore: number, tier: Tier, boost: number, freshness: Freshness) =>
  fitScore * freshness[`${tier}Weight`] * boost;
