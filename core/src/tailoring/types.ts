import type { Trap } from "./sanitize";

export type ResumeLanguage = "en" | "fr";

/** A tailored line and the line of my profile it comes from. */
export interface TailoredBullet {
  sourceId: string;
  text: string;
  /** The source bullet as written in my profile, for the side-by-side view. */
  original: string;
  /** How well the source matches the posting. The least relevant go first when space runs out. */
  relevance: number;
}

/** Everything a tailored resume says, except contact details (read from my profile when rendering). */
export interface ResumeContent {
  language: ResumeLanguage;
  jobTitle: string;
  company: string;
  summary: { sourceId: string; text: string; original: string };
  experience: {
    id: string;
    company: string;
    title: string;
    location: string | null;
    /** YYYY-MM. */
    start: string | null;
    /** YYYY-MM, or null for Present. */
    end: string | null;
    bullets: TailoredBullet[];
  }[];
  projects: { id: string; name: string; stack: string[]; bullets: TailoredBullet[] }[];
  education: {
    id: string;
    school: string;
    credential: string;
    location: string | null;
    start: string | null;
    end: string | null;
  }[];
  /** Job-relevant first, only from my profile. */
  skills: string[];
  /** Spoken languages, e.g. "French (native)". */
  languages: string[];
  coverLetter: string | null;
  keywords: { found: string[]; missing: string[] };
  applicantInstructions: string[];
  traps: Trap[];
  /** Set once the PDF was made. */
  pdf: { ok: boolean; problems: string[]; pages: number; fileName: string } | null;
}

/** From my profile, added when rendering. Never sent to the AI. */
export interface Contact {
  name: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  links: string[];
}
