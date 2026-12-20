const NUMBER_WORDS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  deux: "2", trois: "3", quatre: "4", cinq: "5", sept: "7", huit: "8", neuf: "9", dix: "10",
};
const NUMBER_WORD = new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b`, "gi");

// "3+ years", "3-5 years", "five (5) years", "3 à 5 ans". Captures the lower number.
const YEARS =
  /(?<![\d.,$])(\d{1,2})\)?\s*(?:\+|plus\b)?\s*(?:(?:-|–|—|to|à|or|ou)\s*\d{1,2}\s*\+?\s*)?(?:years?|yrs?|ans|années?)(?![\p{L}])/giu;

/**
 * Years of experience asked for, or null. With several requirements ("5+ years in
 * software, 2+ in React") it's the highest. Only counts numbers near "experience"
 * in the same sentence, so "founded 12 years ago" is ignored.
 */
export function extractYearsRequired(text: string): number | null {
  const digits = text.replace(NUMBER_WORD, (word) => NUMBER_WORDS[word.toLowerCase()] ?? word);
  const years: number[] = [];
  for (const sentence of digits.split(/\n|[.!?;]\s/)) {
    for (const match of sentence.matchAll(YEARS)) {
      const nearby = sentence.slice(Math.max(0, match.index - 60), match.index + match[0].length + 100);
      const value = Number(match[1]);
      if (/exp[eé]rience/i.test(nearby) && value <= 20) years.push(value);
    }
  }
  return years.length > 0 ? Math.max(...years) : null;
}

/** Counts very common words. Enough to tell French from English in a job description. */
export function detectLanguage(text: string): "en" | "fr" {
  const count = (pattern: RegExp) => text.match(pattern)?.length ?? 0;
  const french = count(/\b(?:le|la|les|des|et|vous|nous|une|dans|pour)\b/gi);
  const english = count(/\b(?:the|and|you|we|of|to|our|with|for|is)\b/gi);
  return french > english ? "fr" : "en";
}

export const isInternshipTitle = (title: string) =>
  /\b(interns?|internship|co-?op|stagiaire)\b|^stage\b/i.test(title);
