import type { UsableProfile } from "../knowledge/usable";

/** Entry-level postings often name no technology at all, and they're the ones I want most. */
const ENTRY_LEVEL =
  /\b(junior|jr|entry.level|early.career|new grads?|(new|recent) graduates?|interns?|internship|co-?op|stagiaire|d[eé]butant|nouveaux dipl[oô]m[eé]s)\b/i;
/** Too short to tell, e.g. an Adzuna excerpt. Those always go to the AI. */
const MIN_LENGTH = 1200;

/** "AWS (EC2, S3)" → AWS, EC2, S3. "LLM agents" → LLM agents, LLM. */
function toTerms(name: string): string[] {
  const parts = name
    .split(/[(),/&]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const acronyms = name.match(/(?<![.\w])[A-Z]{2,}(?=s?\b)/g) ?? [];
  // One letter, like "C", would match almost anything.
  return [...parts, ...acronyms].filter((term) => term.length > 1);
}

function toPattern(term: string) {
  const escaped = term
    .replace(/(?<!\.j)s$/, "")
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    // "Node.js", "NodeJS" and "Node" are the same thing.
    .replace(/\\\.js$/i, "(?:\\.?js)?")
    .replace(/[\s-]+/g, "[\\s-]?");
  const start = /^\w/.test(term) ? "(?<![\\p{L}\\p{N}])" : "";
  // "REST" is a skill, "rest" isn't.
  const flags = /^[A-Z]+$/.test(term) ? "u" : "iu";
  return new RegExp(`${start}${escaped}s?(?![\\p{L}\\p{N}+#])`, flags);
}

/** My skills that the text mentions. Free, so it runs before the AI. */
export function findSkills(text: string, profile: UsableProfile): string[] {
  const names = [
    ...Object.values(profile.skills).flatMap((group) => group.map(({ name }) => name)),
    ...profile.projects.flatMap(({ stack }) => stack),
  ];
  const found = new Map<string, string>();
  for (const term of names.flatMap(toTerms)) {
    if (toPattern(term).test(text)) found.set(term.toLowerCase(), term);
  }
  return [...found.values()];
}

/**
 * False when none of my skills are mentioned, so a score would be low anyway. One
 * match is enough for the AI: a wrongly buried job costs me more than a call does.
 */
export const isWorthScoring = (description: string, profile: UsableProfile) =>
  description.length < MIN_LENGTH ||
  ENTRY_LEVEL.test(description) ||
  findSkills(description, profile).length > 0;
