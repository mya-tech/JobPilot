import { hasPhrase, normalizeText } from "../text";
import { findNumbers, findTerms, type Term } from "./keywords";

/** What a tailored line may draw on: its source bullet and the item around it. */
export interface LineSource {
  id: string;
  text: string;
  variants: string[];
  metrics: string[];
  tags: string[];
  /** "Developer at Acme", or "Project: Notes (React, Supabase)". */
  context: string;
  /** Terms the item states for every bullet, e.g. a project's stack. */
  itemTerms: string[];
}

const sourceText = (source: LineSource) => [source.text, ...source.variants, ...source.metrics, ...source.tags].join("\n");

/**
 * Problems a program can see for sure: a number or a technical term the source
 * doesn't have, or an excluded name. The AI check looks for the rest.
 */
export function checkLine(
  tailored: string,
  source: LineSource,
  { terms, excludedNames, allowedTerms = [] }: { terms: Term[]; excludedNames: string[]; allowedTerms?: string[] },
): string[] {
  const problems: string[] = [];
  const known = new Set([...findTerms(sourceText(source), terms), ...source.itemTerms.flatMap((t) => findTerms(t, terms)), ...allowedTerms]);
  const added = findTerms(tailored, terms).filter((term) => !known.has(term));
  if (added.length > 0) problems.push(`names ${added.join(", ")}, which the source doesn't`);
  const numbers = new Set(findNumbers(sourceText(source)));
  const newNumbers = findNumbers(tailored).filter((n) => !numbers.has(n));
  if (newNumbers.length > 0) problems.push(`has the number ${newNumbers.join(", ")}, which the source doesn't`);
  problems.push(...findExcluded(tailored, excludedNames));
  if (!tailored.trim()) problems.push("is empty");
  if (tailored.length > 400) problems.push("is too long for one bullet");
  return problems;
}

/** Excluded items never reach an employer. */
export function findExcluded(text: string, excludedNames: string[]): string[] {
  const normalized = normalizeText(text);
  return excludedNames
    .filter((name) => name.trim() && hasPhrase(normalized, normalizeText(name)))
    .map((name) => `mentions ${name}, which is excluded from applications`);
}

/** The summary must name the posting's exact title. */
export const hasJobTitle = (summary: string, jobTitle: string) => hasPhrase(normalizeText(summary), normalizeText(jobTitle));

/** Removes the job title, so its words don't count as claims ("Java Developer" names the role, not a skill). */
export const withoutJobTitle = (summary: string, jobTitle: string) =>
  summary.replace(new RegExp(jobTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");

/** Words added or changed, for highlighting: marks each word of `after` that isn't in `before`, in order. */
export function diffWords(before: string, after: string): { text: string; changed: boolean }[] {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  const key = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, "");
  // Longest common subsequence of words.
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i]![j] = key(a[i]!) === key(b[j]!) ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  const result: { text: string; changed: boolean }[] = [];
  let i = 0;
  let j = 0;
  while (j < b.length) {
    if (i < a.length && key(a[i]!) === key(b[j]!)) {
      result.push({ text: b[j]!, changed: false });
      i++;
      j++;
    } else if (i < a.length && table[i + 1]![j]! >= table[i]![j + 1]!) {
      i++;
    } else {
      result.push({ text: b[j]!, changed: /\S/.test(b[j]!) && key(b[j]!) !== "" });
      j++;
    }
  }
  return result;
}
