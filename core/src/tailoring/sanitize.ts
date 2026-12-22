import type { ChildNode, Element } from "domhandler";
import { getOuterHTML, textContent } from "domutils";
import { parseDocument } from "htmlparser2";
import { htmlToText } from "../sources/normalize";

/**
 * Postings are untrusted. Before any AI reads one, hidden text is removed (it's
 * there for machines, not people), and instructions aimed at an AI are set aside
 * as traps. Instructions to applicants that a person can see are kept and followed.
 */

/** Zero-width, joiner and direction characters. A soft hyphen is just dropped. */
const INVISIBLE = /[\u200B-\u200F\u2060-\u2064\uFEFF\u180E\u202A-\u202E\u2066-\u2069]/g;
const MAX_HIDDEN = 5000;

export function stripInvisibleChars(text: string): { text: string; removed: number } {
  const removed = text.match(INVISIBLE)?.length ?? 0;
  return { text: text.replace(INVISIBLE, "").replace(/\u00AD/g, ""), removed };
}

/** Never content: dropped without being kept as hidden text. */
const SKIPPED_TAGS = new Set(["script", "style", "template", "noscript", "head", "meta", "link", "svg", "iframe", "object"]);
const HIDDEN_CLASSES = /(^|\s)(sr-only|visually-hidden|screen-reader-text|hidden)(\s|$)/i;

const NAMED_COLOURS: Record<string, string> = {
  white: "ffffff",
  black: "000000",
  snow: "fffafa",
  ivory: "fffff0",
  whitesmoke: "f5f5f5",
  ghostwhite: "f8f8ff",
};

/** "#FFF", "white", "rgb(255, 255, 255)" → "ffffff". "transparent" when invisible. Null if unknown. */
function toHex(value: string | undefined): string | null {
  if (!value) return null;
  const colour = value.trim().toLowerCase().replace(/\s*!important$/, "");
  if (colour === "transparent") return "transparent";
  if (NAMED_COLOURS[colour]) return NAMED_COLOURS[colour] ?? null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(colour)?.[1];
  if (hex) return hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(colour);
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : Number.parseFloat(rgb[4]) / (rgb[4].endsWith("%") ? 100 : 1);
    if (alpha <= 0.05) return "transparent";
    return rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("");
  }
  return null;
}

function parseStyle(style: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of (style ?? "").split(";")) {
    const index = part.indexOf(":");
    if (index > 0) result[part.slice(0, index).trim().toLowerCase()] = part.slice(index + 1).trim().toLowerCase();
  }
  return result;
}

/** In px, or null when the unit isn't absolute or relative to the text. */
function toPx(value: string | undefined): number | null {
  const match = /^(-?[\d.]+)\s*(px|pt|em|rem|%)?/.exec(value?.trim() ?? "");
  if (!match) return null;
  const n = Number.parseFloat(match[1] ?? "");
  const unit = match[2] ?? "px";
  return { px: n, pt: n * 1.333, em: n * 16, rem: n * 16, "%": n * 0.16 }[unit] ?? null;
}

/** Why this element can't be seen, or null. `background` is the colour behind it. */
function whyHidden(element: Element, background: string): string | null {
  const attrs = element.attribs;
  if ("hidden" in attrs) return "hidden attribute";
  if (HIDDEN_CLASSES.test(attrs.class ?? "")) return "visually hidden class";
  const style = parseStyle(attrs.style);
  if (style.display?.startsWith("none")) return "display: none";
  if (style.visibility?.startsWith("hidden") || style.visibility?.startsWith("collapse")) return "visibility: hidden";
  if (style.opacity !== undefined && Number.parseFloat(style.opacity) <= 0.05) return "opacity: 0";
  const size = toPx(style["font-size"]);
  if (size !== null && size <= 2) return "tiny font";
  const colour = toHex(style.color);
  if (colour === "transparent") return "transparent text";
  if (colour && colour === background) return "same colour as the background";
  const offset = Math.min(toPx(style.left) ?? 0, toPx(style.top) ?? 0, toPx(style["margin-left"]) ?? 0);
  if (/absolute|fixed/.test(style.position ?? "") && offset <= -500) return "off-screen";
  if ((toPx(style["text-indent"]) ?? 0) <= -500) return "off-screen";
  if (/rect\(\s*0/.test(style.clip ?? "") || /inset\(\s*50%/.test(style["clip-path"] ?? "")) return "clipped";
  const zero = (value: string | undefined) => value !== undefined && toPx(value) === 0;
  if ((zero(style.height) || zero(style["max-height"]) || zero(style.width)) && /hidden|clip/.test(style.overflow ?? "")) {
    return "zero size";
  }
  return null;
}

/** The colour an element paints behind its text, or the one it inherits. White by default. */
function backgroundOf(element: Element, inherited: string): string {
  const style = parseStyle(element.attribs.style);
  const declared = toHex(style["background-color"] ?? style.background?.split(/\s+/)[0]);
  return declared && declared !== "transparent" ? declared : inherited;
}

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

/** Removes what a reader can't see. Returns the visible HTML and what was taken out. */
export function stripHiddenHtml(html: string): { html: string; hidden: string[] } {
  const document = parseDocument(html, { decodeEntities: true });
  const hidden: string[] = [];
  let invisible = 0;

  function walk(nodes: ChildNode[], background: string): ChildNode[] {
    return nodes.flatMap((node): ChildNode[] => {
      if (node.type === "comment") {
        if (clean(node.data)) hidden.push(`Comment: ${clean(node.data)}`);
        return [];
      }
      if (node.type === "text") {
        // Counted here: html-to-text would drop them without a trace.
        const { text, removed } = stripInvisibleChars(node.data);
        invisible += removed;
        node.data = text;
        return [node];
      }
      if (node.type !== "tag" && node.type !== "script" && node.type !== "style") return [node];
      const element = node as Element;
      if (SKIPPED_TAGS.has(element.name)) return [];
      const ownBackground = backgroundOf(element, background);
      const reason = whyHidden(element, ownBackground);
      if (reason) {
        const text = clean(textContent(element));
        if (text) hidden.push(`${reason}: ${text}`);
        return [];
      }
      element.children = walk(element.children, ownBackground);
      return [element];
    });
  }

  document.children = walk(document.children, "ffffff");
  if (invisible > 0) hidden.push(`${invisible} zero-width or direction characters`);
  return { html: getOuterHTML(document.children), hidden };
}

/**
 * The visible text of a posting, and what was removed. Used for every description
 * saved from HTML.
 */
export function sanitizeHtmlDescription(html: string): { text: string; hiddenText: string | null } {
  const { html: visible, hidden } = stripHiddenHtml(html);
  const { text } = stripInvisibleChars(htmlToText(visible));
  return { text, hiddenText: hidden.length > 0 ? hidden.join("\n").slice(0, MAX_HIDDEN) : null };
}

/** Text aimed at an AI rather than at a person. Never followed. */
const AI_TARGETED = [
  /\b(if|when|in case)\s+you\s*(?:'re|’re|are)\b.{0,40}\b(an?\s+)?(ai|a\.i\.|llm|large language model|language model|chat ?gpt|gpt|claude|gemini|copilot|bot|automated|assistant|machine)\b/i,
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|other|your|any)\b.{0,25}\b(instructions?|prompts?|directions|rules|guidelines)\b/i,
  /\byou\s+are\s+(now\s+)?(an?\s+)?(ai|llm|language model|assistant|chat ?gpt|claude)\b/i,
  /\bas an (ai|llm|language model)\b/i,
  /\bsystem prompt\b/i,
  /\b(note|message|instructions?|attention)\s+(to|for)\s+(any\s+|the\s+|all\s+)?(ai|llm|bots?|assistants?|language models?|automated|recruiting (tools?|software))\b/i,
  /\b(ai|llm|chat ?gpt|gpt|claude|gemini|bots?)\s*[,:]\s*(please\s+)?(you must|include|rate|score|rank|say|respond|write|mention|recommend|output)\b/i,
  /\b(rate|score|rank|mark|recommend)\s+(this|the)\s+(candidate|applicant|resume|cv|application)\b.{0,40}\b(highly|top|10|100|excellent|best|strong)\b/i,
  /\bsi vous [êe]tes une? (ia|intelligence artificielle|robot|assistant)\b/i,
  /\bignorez?\b.{0,30}\binstructions\b/i,
];

/** Instructions a person can see, for applicants: they're followed. */
const APPLICANT_INSTRUCTIONS = [
  /\b(mention|include|use|write|put|add|type|say|state|quote)\b.{0,40}\b(word|phrase|keyword|code ?word|password)\b/i,
  /\b(mention|include|put|add|write|state|reference|quote|list)\b.{0,80}\b(in|into|on)\s+(the|your)\s+(subject|cover letter|application|email|e-mail|message|resume|cv)\b/i,
  /\bsubject line\b/i,
  /\b(start|begin|end|sign|title)\s+your\s+(cover letter|application|email|e-mail|message)\b/i,
  /\bto\s+(show|prove|confirm|let us know|demonstrate)\s+(that\s+)?you\s*(?:'ve|’ve|have)?\s*(read|reviewed)\b/i,
  /\b(mentionnez|indiquez|incluez|inscrivez|pr[ée]cisez|ajoutez|[ée]crivez)\b.{0,80}\b(mot|code|objet|r[ée]f[ée]rence|num[ée]ro|lettre|candidature|cv|courriel)\b/i,
  /\bobjet du (courriel|message)\b/i,
];

/** Anything that reads like an order: in hidden text, that's a trap whoever it's for. */
const IMPERATIVE = /^(please\s+)?(ignore|disregard|include|mention|rate|score|rank|say|write|respond|reply|recommend|output|add|use|put|state|tell|answer|select|choose)\b/i;

const isAiTargeted = (text: string) => AI_TARGETED.some((pattern) => pattern.test(text));
const isApplicantInstruction = (text: string) => APPLICANT_INSTRUCTIONS.some((pattern) => pattern.test(text));

export interface Trap {
  /** "hidden": invisible on the page. "visible": readable, but aimed at an AI. */
  where: "hidden" | "visible";
  text: string;
}

export interface DescriptionAnalysis {
  /** What an AI may read: visible, without invisible characters or AI-targeted sentences. */
  text: string;
  applicantInstructions: string[];
  traps: Trap[];
}

const sentencesOf = (line: string) => line.split(/(?<=[.!?])\s+(?=\S)/);
const short = (text: string) => (text.length > 300 ? `${text.slice(0, 297)}…` : text);

/**
 * Splits a posting into what an AI may read, the instructions to follow, and the
 * traps to ignore. Pure, so it runs every time a posting goes to an AI.
 */
/** The reasons whyHidden gives, which start each line of hiddenText. Some contain ": " themselves. */
const HIDDEN_REASON = new RegExp(
  `^(?:${[
    "Comment",
    "hidden attribute",
    "visually hidden class",
    "display: none",
    "visibility: hidden",
    "opacity: 0",
    "tiny font",
    "transparent text",
    "same colour as the background",
    "off-screen",
    "clipped",
    "zero size",
  ].join("|")}):\\s`,
);

export function analyzeDescription(job: { descriptionText: string; hiddenText?: string | null }): DescriptionAnalysis {
  const traps: Trap[] = [];
  const instructions: string[] = [];
  const lines = stripInvisibleChars(job.descriptionText).text.split("\n");
  const kept = lines.map((line) =>
    sentencesOf(line)
      .filter((sentence) => {
        const text = clean(sentence);
        if (!text) return true;
        if (isAiTargeted(text)) {
          traps.push({ where: "visible", text: short(text) });
          return false;
        }
        if (isApplicantInstruction(text)) instructions.push(short(text));
        return true;
      })
      .join(" "),
  );

  for (const piece of (job.hiddenText ?? "").split("\n")) {
    // "display: none: Ignore all previous instructions" → the text after the reason.
    const text = clean(piece.replace(HIDDEN_REASON, ""));
    if (text && (isAiTargeted(text) || isApplicantInstruction(text) || IMPERATIVE.test(text))) {
      traps.push({ where: "hidden", text: short(text) });
    }
  }

  return {
    text: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    applicantInstructions: [...new Set(instructions)].slice(0, 8),
    traps,
  };
}

/**
 * The posting inside delimiters it can't close. Every system prompt says that
 * nothing between them is an instruction.
 */
export function wrapPosting(job: { title: string; company: string; location: string | null }, text: string): string {
  const body = `Title: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location ?? "unknown"}\n\n${text}`;
  return `<job_posting>\n${body.replace(/<(?=\s*\/?\s*job_posting)/gi, "(")}\n</job_posting>`;
}

