import { createHash } from "node:crypto";

/** A very long posting would cost a lot for little. Nearly all are shorter once cleaned. */
const MAX_LENGTH = 8000;

// Checked first, so "Skills & Experience" or "Why this role" is never dropped.
const USEFUL_HEADING =
  /\b(role|job|position|responsibilit|dut(y|ies)|qualif|requirement|require|skills?|experience|looking for|who you are|about you|nice.to.haves?|bonus points|preferred|assets?|must.haves?|you.?ll|you will|you have|you bring|you are|you might|you may|good fit|should apply|successful|candidate|proficient|overview|opportunity|tech|stack|education|languages?|eligib|poste|mission|profil|exigences|comp[eé]tences|responsabilit|atouts|recherch|vous)/i;
const BOILERPLATE_HEADING =
  /\b(benefits?|perks|compensation|salary|pay (range|grade|transparency)|base pay|total rewards|rewards|equal|diversity|inclusion|inclusive|belonging|accommodations?|accessibility|about us|who we are|who are we|why (join|work|us)|privacy|fraud\w*|scams?|what we offer|we offer|our (culture|values|commitment|benefits|process|interview)|interview process|hiring process|life at|working at|avantages|r[eé]mun[eé]ration|[eé]quit[eé]|diversit[eé]|pourquoi|qui sommes|[aà] propos de nous)/i;
/** "About Acme". "About the role" is caught by the useful headings first. */
const ABOUT_COMPANY = /^(about|[aà] propos de) /i;

const BOILERPLATE_LINE =
  /equal.opportunit|without regard to|regardless of (race|age|gender)|sexual orientation|gender identity|protected veteran|reasonable accommodation|accommodations? (during|for|at any)|require (an )?accommodation|privacy (policy|notice|statement)|e-verify|criminal histor|^#li-|[eé]galit[eé] (d'acc[eè]s|des chances)|orientation sexuelle/i;
/** Kept even inside a dropped section. */
const IMPORTANT_LINE =
  /\d\+?\s*(years?|yrs?|ans)\b|bilingu|\bfrench\b|fran[cç]ais|new grad|recent grad|graduat|dipl[oô]m|(every|all|each)( \w+)? (qualifications?|requirements?)|apply anyway|encourage(d)? (you )?to apply|hybrid|in.office|on.?site|days? (a|per) week/i;

const isBullet = (line: string) => /^[*•\-–·]/.test(line);
const isHeading = (line: string) =>
  line.length <= 70 && !isBullet(line) && !/[.,;]$/.test(line) && /\p{L}/u.test(line);

/** Drops benefits, legal and "about us" text. Returns everything if too little would be left. */
export function cleanDescription(text: string): string {
  const lines = text.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const kept: string[] = [];
  let dropping = false;
  for (const line of lines) {
    if (isHeading(line)) {
      if (USEFUL_HEADING.test(line)) dropping = false;
      else if (BOILERPLATE_HEADING.test(line) || ABOUT_COMPANY.test(line)) dropping = true;
    }
    if (BOILERPLATE_LINE.test(line)) continue;
    if (!dropping || IMPORTANT_LINE.test(line)) kept.push(line);
  }
  const all = lines.join("\n");
  const cleaned = kept.join("\n");
  return (cleaned.length < all.length * 0.25 ? all : cleaned).slice(0, MAX_LENGTH);
}

/** Changes only when the words do, not when the spacing does. */
export const hashDescription = (text: string) =>
  createHash("sha256").update(text.replace(/\s+/g, " ").trim()).digest("hex");
