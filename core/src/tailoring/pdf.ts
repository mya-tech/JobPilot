import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Browser } from "playwright";
import { formatDates, HEADINGS } from "./render";
import type { Contact, ResumeContent } from "./types";

/**
 * Playwright's own Chromium when it's downloaded (npx playwright install chromium),
 * otherwise the Chrome installed on this computer.
 */
async function launch(): Promise<Browser> {
  const { chromium } = await import("playwright");
  try {
    return await chromium.launch();
  } catch {
    try {
      return await chromium.launch({ channel: "chrome" });
    } catch {
      throw new Error("No browser to make the PDF. Run `npx playwright install chromium`, or install Google Chrome.");
    }
  }
}

/** A text PDF, on US Letter, from the resume's HTML. */
export async function htmlToPdf(html: string): Promise<Buffer> {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    // The HTML is mine, with no scripts or links to load.
    await page.setContent(html, { waitUntil: "load" });
    return await page.pdf({ format: "Letter", preferCSSPageSize: true, printBackground: false, tagged: true });
  } finally {
    await browser.close();
  }
}

/** The text an ATS would read, through Mozilla's PDF.js, and the page count. */
export async function readPdfText(pdf: Uint8Array): Promise<{ text: string; pages: number }> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: false }).promise;
  const pages: string[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const { items } = await (await document.getPage(number)).getTextContent();
    pages.push(items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join(""));
  }
  await document.cleanup();
  return { text: pages.join("\n"), pages: document.numPages };
}

/** Ligature characters: an ATS may read "ﬁ" as nothing at all. */
const LIGATURES = /[\uFB00-\uFB06]/;
/** Spaces and line breaks don't matter, letters do: "fulfillment" read as "fullment" is a loss. */
const squash = (text: string) => text.normalize("NFC").replace(/\s+/g, "").toLowerCase();

/**
 * Checks that what the PDF reads back has everything the resume says: name,
 * email, headings, titles, dates and every bullet. Returns the problems.
 */
export function checkParseBack(content: ResumeContent, contact: Contact, text: string): string[] {
  const problems: string[] = [];
  if (LIGATURES.test(text)) problems.push("The PDF has ligature characters (like “ﬁ”) that ATS software can misread.");
  const found = squash(text);
  const expect = (label: string, value: string | null | undefined) => {
    if (value && !found.includes(squash(value))) problems.push(`${label} doesn't read back intact: “${value}”`);
  };
  const h = HEADINGS[content.language];
  expect("Name", contact.name);
  expect("Email", contact.email);
  expect("Heading", h.summary);
  expect("Summary", content.summary.text);
  if (content.skills.length > 0) expect("Heading", h.skills);
  for (const job of content.experience) {
    expect("Heading", h.experience);
    expect("Job title", job.title);
    expect("Company", job.company);
    expect("Dates", formatDates(job.start, job.end, content.language));
    for (const bullet of job.bullets) expect("Bullet", bullet.text);
  }
  for (const project of content.projects) {
    expect("Heading", h.projects);
    expect("Project", project.name);
    for (const bullet of project.bullets) expect("Bullet", bullet.text);
  }
  for (const school of content.education) {
    expect("Heading", h.education);
    expect("Credential", school.credential);
    expect("Dates", formatDates(school.start, school.end, content.language));
  }
  return [...new Set(problems)];
}

export async function savePdf(path: string, pdf: Buffer) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, pdf);
}
