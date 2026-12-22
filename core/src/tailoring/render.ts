import type { UsableProfile } from "../knowledge/usable";
import type { Contact, ResumeContent, ResumeLanguage } from "./types";

export const HEADINGS: Record<ResumeLanguage, Record<"summary" | "skills" | "experience" | "projects" | "education" | "languages", string>> = {
  en: {
    summary: "Summary",
    skills: "Skills",
    experience: "Experience",
    projects: "Projects",
    education: "Education",
    languages: "Languages",
  },
  fr: {
    summary: "Profil",
    skills: "Compétences",
    experience: "Expérience",
    projects: "Projets",
    education: "Formation",
    languages: "Langues",
  },
};

const MONTHS: Record<ResumeLanguage, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  fr: ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."],
};
const PRESENT: Record<ResumeLanguage, string> = { en: "Present", fr: "Présent" };

/** "2025-09" → "Sep 2025". The same format everywhere on the resume. */
export function formatMonth(month: string | null, language: ResumeLanguage): string {
  if (!month) return "";
  const [year, index] = month.split("-");
  return `${MONTHS[language][Number(index) - 1] ?? ""} ${year}`.trim();
}

/** "Sep 2025 – Apr 2026", "Sep 2025 – Present", or "" when the start isn't known. */
export function formatDates(start: string | null, end: string | null, language: ResumeLanguage): string {
  if (!start) return end ? formatMonth(end, language) : "";
  return `${formatMonth(start, language)} – ${end === null ? PRESENT[language] : formatMonth(end, language)}`;
}

/** Contact details from my profile. Links without "https://", as people type them. */
export function getContact(profile: UsableProfile): Contact {
  const { basics } = profile;
  const links = [basics.links.linkedin, basics.links.github, basics.links.portfolio]
    .filter((link): link is string => Boolean(link))
    .map((link) => link.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""));
  return {
    name: basics.name ?? "",
    email: basics.email ?? null,
    phone: basics.phone ?? null,
    location: basics.location ?? null,
    links,
  };
}

/** "Jean-Émile Côté" → "Jean-Emile-Cote-Resume.pdf". */
export function getPdfFileName(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${ascii || "Resume"}-Resume.pdf`;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const contactLine = (contact: Contact) =>
  [contact.location, contact.phone, contact.email, ...contact.links].filter(Boolean).join(" | ");

/** One column, standard fonts and headings, contact details in the body, no ligatures. */
export function renderResumeHtml(content: ResumeContent, contact: Contact): string {
  const h = HEADINGS[content.language];
  const e = escapeHtml;
  const bullets = (items: { text: string }[]) =>
    items.length === 0 ? "" : `<ul>${items.map((b) => `<li>${e(b.text)}</li>`).join("")}</ul>`;
  const line = (left: string, right: string) =>
    `<div class="line"><span>${left}</span><span class="dates">${e(right)}</span></div>`;

  const sections = [
    `<h2>${h.summary}</h2><p>${e(content.summary.text)}</p>`,
    content.skills.length > 0 ? `<h2>${h.skills}</h2><p>${e(content.skills.join(", "))}</p>` : "",
    content.experience.length > 0
      ? `<h2>${h.experience}</h2>${content.experience
          .map(
            (job) =>
              `<div class="item">${line(`<strong>${e(job.title)}</strong>, ${e(job.company)}${job.location ? ` (${e(job.location)})` : ""}`, formatDates(job.start, job.end, content.language))}${bullets(job.bullets)}</div>`,
          )
          .join("")}`
      : "",
    content.projects.length > 0
      ? `<h2>${h.projects}</h2>${content.projects
          .map(
            (project) =>
              `<div class="item">${line(`<strong>${e(project.name)}</strong>${project.stack.length > 0 ? ` (${e(project.stack.join(", "))})` : ""}`, "")}${bullets(project.bullets)}</div>`,
          )
          .join("")}`
      : "",
    content.education.length > 0
      ? `<h2>${h.education}</h2>${content.education
          .map(
            (school) =>
              `<div class="item">${line(`<strong>${e(school.credential)}</strong>, ${e(school.school)}${school.location ? ` (${e(school.location)})` : ""}`, formatDates(school.start, school.end, content.language))}</div>`,
          )
          .join("")}`
      : "",
    content.languages.length > 0 ? `<h2>${h.languages}</h2><p>${e(content.languages.join(", "))}</p>` : "",
  ];

  return `<!DOCTYPE html>
<html lang="${content.language}">
<head>
<meta charset="utf-8">
<title>${e(contact.name)}</title>
<style>
  @page { size: Letter; margin: 0.6in 0.7in; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: Arial, Calibri, Helvetica, sans-serif;
    font-size: 10.5pt;
    line-height: 1.3;
    color: #000;
    /* ATS parsers lose "fi" and "fl" when they're drawn as one glyph. */
    font-variant-ligatures: none;
    font-feature-settings: "liga" 0, "clig" 0, "dlig" 0;
    text-rendering: optimizeSpeed;
  }
  h1 { font-size: 18pt; margin: 0 0 2pt; font-weight: bold; }
  .contact { margin: 0 0 6pt; }
  h2 { font-size: 12pt; margin: 9pt 0 3pt; padding-bottom: 1pt; border-bottom: 0.75pt solid #000; text-transform: none; }
  p { margin: 0; }
  .item { margin-bottom: 4pt; break-inside: avoid; }
  .line { display: flex; justify-content: space-between; gap: 12pt; }
  .dates { white-space: nowrap; }
  ul { margin: 1pt 0 0; padding-left: 14pt; list-style-type: disc; }
  li { margin: 0 0 1pt; }
</style>
</head>
<body>
<h1>${e(contact.name)}</h1>
<p class="contact">${e(contactLine(contact))}</p>
${sections.filter(Boolean).join("\n")}
</body>
</html>`;
}

/** The same resume as plain text, for pasting into forms. */
export function renderResumeText(content: ResumeContent, contact: Contact): string {
  const h = HEADINGS[content.language];
  const list = (items: { text: string }[]) => items.map((b) => `• ${b.text}`).join("\n");
  const blocks = [
    `${contact.name}\n${contactLine(contact)}`,
    `${h.summary.toUpperCase()}\n${content.summary.text}`,
    content.skills.length > 0 ? `${h.skills.toUpperCase()}\n${content.skills.join(", ")}` : "",
    content.experience.length > 0
      ? `${h.experience.toUpperCase()}\n${content.experience
          .map((job) => `${job.title}, ${job.company}${job.location ? ` (${job.location})` : ""} | ${formatDates(job.start, job.end, content.language)}\n${list(job.bullets)}`)
          .join("\n\n")}`
      : "",
    content.projects.length > 0
      ? `${h.projects.toUpperCase()}\n${content.projects
          .map((p) => `${p.name}${p.stack.length > 0 ? ` (${p.stack.join(", ")})` : ""}\n${list(p.bullets)}`)
          .join("\n\n")}`
      : "",
    content.education.length > 0
      ? `${h.education.toUpperCase()}\n${content.education
          .map((s) => `${s.credential}, ${s.school} | ${formatDates(s.start, s.end, content.language)}`)
          .join("\n")}`
      : "",
    content.languages.length > 0 ? `${h.languages.toUpperCase()}\n${content.languages.join(", ")}` : "",
  ];
  return blocks.filter(Boolean).join("\n\n");
}
