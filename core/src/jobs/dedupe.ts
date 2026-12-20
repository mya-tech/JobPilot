import { normalizeText } from "../text";

interface Comparable {
  title: string;
  location: string | null;
}

/** "Software Engineer II" and "Senior Software Engineer" are different jobs. */
const LEVEL =
  /^(junior|jr|intermediate|senior|sr|staff|principal|lead|manager|director|intern|internship|coop|co|op|student|grad|graduate|entry|associate|i|ii|iii|iv|v|\d+)$/;

const words = (text: string) => new Set(normalizeText(text).split(" ").filter(Boolean));
const levels = (title: Set<string>) => [...title].filter((w) => LEVEL.test(w)).sort().join(" ");

const REGION = /^(canada|can|ontario|on|quebec|qc|british columbia|bc|alberta|ab|manitoba|mb)$/;

/** The cities: "Toronto, ON, Canada" → "toronto". Regions only count when there is no city. */
function places(location: string | null): string[] {
  const parts = (location ?? "")
    .replace(/\(.*?\)/g, "")
    .split(/[;,]/)
    .map((part) =>
      normalizeText(part)
        .replace(/\b(remote|hybrid)\b/g, "")
        .trim(),
    );
  const cities = parts.filter((part) => part !== "" && !REGION.test(part));
  return cities.length > 0 ? cities : parts;
}

/**
 * Strict on purpose: showing a job twice is annoying, but hiding a different job
 * means missing it.
 */
export function isSameJob(a: Comparable, b: Comparable): boolean {
  const [titleA, titleB] = [words(a.title), words(b.title)];
  const shared = [...titleA].filter((w) => titleB.has(w)).length;
  const similarity = shared / (titleA.size + titleB.size - shared);
  const placesB = places(b.location);
  return (
    similarity >= 0.8 &&
    levels(titleA) === levels(titleB) &&
    places(a.location).some((place) => placesB.includes(place))
  );
}
