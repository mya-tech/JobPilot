import type { Settings } from "../settings/schema";

type Freshness = Settings["freshness"];

export const TIERS = ["priority", "important", "normal", "low"] as const;
export type Tier = (typeof TIERS)[number];

/** When the job was posted, or when I first saw it if the date is missing or in the future. */
export const getPostedDate = (job: { postedAt: Date | null; firstSeenAt: Date }, now = new Date()) =>
  job.postedAt && job.postedAt <= now ? job.postedAt : job.firstSeenAt;

const DAY_MS = 24 * 3_600_000;

/** Older than the maximum age in the filters. */
export const isTooOld = (
  job: { postedAt: Date | null; firstSeenAt: Date },
  maxJobAgeDays: number,
  now = new Date(),
) => now.getTime() - getPostedDate(job, now).getTime() > maxJobAgeDays * DAY_MS;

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

/** A job I shortlisted is one I want, so it moves up. */
export const SHORTLIST_BOOST = 1.3;

/**
 * Fit × freshness weight × watchlist boost × shortlist boost. Never stored,
 * because it drops as a job ages.
 */
export const getPriority = (
  fitScore: number,
  tier: Tier,
  boost: number,
  freshness: Freshness,
  shortlisted = false,
) => fitScore * freshness[`${tier}Weight`] * boost * (shortlisted ? SHORTLIST_BOOST : 1);

/** "1–2 days" when both limits are whole days, else "24–36h". */
const formatRange = (from: number, to: number) =>
  from % 24 === 0 && to % 24 === 0 ? `${from / 24}–${to / 24} days` : `${from}–${to}h`;

/**
 * What each tier means, from the limits in Settings. Tiers only say how fresh a
 * job is: "Fresh <24h", "1–2 days", "2–7 days", "Older than 7 days".
 */
export function getTierLabels(freshness: Freshness): Record<Tier, string> {
  const { priorityMaxHours: p, importantMaxHours: i, normalMaxHours: n } = freshness;
  return {
    priority: `Fresh <${p}h`,
    important: formatRange(p, i),
    normal: formatRange(i, n),
    low: `Older than ${n % 24 === 0 ? `${n / 24} days` : `${n}h`}`,
  };
}

export const MATCH_LABELS = ["Strong", "Good", "Stretch", "Weak"] as const;
export type MatchLabel = (typeof MATCH_LABELS)[number];

/** The same bands as the scale in the scoring prompt. Null when not scored. */
export function getMatchLabel(score: number | null): MatchLabel | null {
  if (score === null) return null;
  if (score >= 85) return "Strong";
  if (score >= 70) return "Good";
  if (score >= 55) return "Stretch";
  return "Weak";
}

export type PriorityLevel = "High" | "Medium" | "Low";

type PriorityThresholds = Pick<
  Settings["scoring"],
  "priorityHighMin" | "priorityMediumMin" | "highMinMatch" | "mediumMinMatch"
>;

/**
 * High, Medium or Low from the priority number, then capped by the match score:
 * High needs a Good match or better, Medium a Stretch, so a Weak match is always
 * Low however fresh it is. Null when the job has no score, so no priority.
 */
export function getPriorityLevel(
  priority: number | null,
  match: number | null,
  { priorityHighMin, priorityMediumMin, highMinMatch, mediumMinMatch }: PriorityThresholds,
): PriorityLevel | null {
  if (priority === null || match === null) return null;
  if (priority >= priorityHighMin && match >= highMinMatch) return "High";
  if (priority >= priorityMediumMin && match >= mediumMinMatch) return "Medium";
  return "Low";
}
