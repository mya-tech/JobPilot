import type { Settings } from "../settings/schema";
import type { NormalizedJob } from "../sources/normalize";
import { hasPhrase, normalizeText } from "../text";

/** Makes "Full-Stack", "Front End" and "Software Development" read like the usual titles. */
const normalizeTitle = (title: string) =>
  normalizeText(title)
    .replace(/\b(full|front|back) (stack|end)\b/g, "$1$2")
    .replace(/\bengineering\b|\bengineers\b/g, "engineer")
    .replace(/\bdevelopment\b|\bdevelopers\b/g, "developer")
    .replace(/\bapplications\b/g, "application");

/** Allows up to two words in between, so "AI engineer" finds "AI/ML Platform Engineer". */
function titleMatches(title: string, keyword: string) {
  const words = normalizeTitle(keyword);
  return words !== "" && new RegExp(`\\b${words.replaceAll(" ", "(?: \\w+){0,2} ")}\\b`).test(title);
}

// "Quebec" alone usually means the province, so the city needs one of these.
const PLACE_ALIASES: Record<string, string[]> = {
  "quebec city": ["quebec city", "ville de quebec", "quebec qc", "quebec quebec"],
  canada: ["canada", "canadian", "ontario", "quebec"],
};
const isIn = (location: string, place: string) =>
  (PLACE_ALIASES[place] ?? [place]).some((name) => hasPhrase(location, name));

function locationMatches(location: string, remote: boolean, wanted: string) {
  const place = normalizeText(wanted);
  if (!place.startsWith("remote ")) return isIn(location, place);
  // "Remote Canada": a remote job open to that place. A location of just "Canada" counts too.
  const region = place.replace("remote ", "");
  const isRemote = remote || /\b(remote|distributed)\b/.test(location);
  return location === region || (isRemote && isIn(location, region));
}

export function matchesFilters(
  job: Pick<NormalizedJob, "title" | "location" | "remote">,
  filters: Settings["filters"],
): boolean {
  const title = normalizeTitle(job.title);
  const locations = (job.location ?? "").split(";").map(normalizeText);
  return (
    filters.titles.some((keyword) => titleMatches(title, keyword)) &&
    !filters.excludeKeywords.some((keyword) => hasPhrase(title, normalizeTitle(keyword))) &&
    filters.locations.some((wanted) => locations.some((l) => locationMatches(l, job.remote, wanted)))
  );
}
