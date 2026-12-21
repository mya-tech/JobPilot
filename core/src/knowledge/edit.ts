import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Db } from "../db/client";
import { type ACTORS, changeLog } from "../db/schema";
import { getDataDir } from "../paths";
import { getKnowledgeDir, KnowledgeError } from "./load";
import {
  answersSchema,
  awardSchema,
  basicsSchema,
  bilingualSchema,
  bulletSchema,
  educationSchema,
  experienceSchema,
  languageSchema,
  profileSchema,
  projectSchema,
  skillsSchema,
  storiesSchema,
  storySchema,
  summarySchema,
} from "./schema";

export const KNOWLEDGE_FILES = ["profile", "answers", "stories"] as const;
export type KnowledgeFile = (typeof KNOWLEDGE_FILES)[number];

const SCHEMAS: Record<KnowledgeFile, z.ZodType> = {
  profile: profileSchema,
  answers: answersSchema,
  stories: storiesSchema,
};

/** Old versions kept per file. */
export const MAX_BACKUPS = 20;

export const getBackupDir = () => join(getDataDir(), "backups");

/** One problem with a field. `path` is dotted and relative to what was sent, e.g. "bullets.1.text". */
export interface FieldIssue {
  path: string;
  message: string;
}

/** The change would make the file invalid, so nothing was saved. */
export class KnowledgeValidationError extends Error {
  constructor(readonly issues: FieldIssue[]) {
    super(`Not saved: ${issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join("; ")}`);
  }
}

export interface EditOptions {
  /** Where profile.json, answers.json and stories.json are. */
  dir?: string;
  backupDir?: string;
  actor?: (typeof ACTORS)[number];
  now?: Date;
}

type Raw = Record<string, unknown>;
type Path = (string | number)[];

const isRecord = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toIssues = (error: z.ZodError, strip: Path = []): FieldIssue[] =>
  error.issues.map(({ path, message }) => {
    const inside = strip.every((key, i) => path[i] === key);
    return { path: z.core.toDotPath(inside ? path.slice(strip.length) : path), message };
  });

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new KnowledgeValidationError(toIssues(result.error));
  return result.data;
}

export interface Backup {
  file: KnowledgeFile;
  /** The file name in the backup folder. */
  name: string;
  /** When the version it holds was replaced. */
  savedAt: Date;
  bytes: number;
}

/** Newest first. The time comes from the name, which is the time of the save. */
export function listBackups(backupDir = getBackupDir()): Backup[] {
  // A folder known only at run time: the comments stop Next from bundling the whole project for it.
  if (!existsSync(/* turbopackIgnore: true */ backupDir)) return [];
  return readdirSync(/* turbopackIgnore: true */ backupDir)
    .flatMap((name) => {
      const match = /^(profile|answers|stories)-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.json$/.exec(name);
      if (!match) return [];
      const [, file, day, h, m, sec, ms] = match;
      return [
        {
          file: file as KnowledgeFile,
          name,
          savedAt: new Date(`${day}T${h}:${m}:${sec}.${ms}Z`),
          bytes: statSync(join(backupDir, name)).size,
        },
      ];
    })
    .sort((a, b) => b.savedAt.getTime() - a.savedAt.getTime());
}

/** Keeps the last MAX_BACKUPS copies of this file. Timestamps sort by name. */
function backUp(path: string, file: KnowledgeFile, backupDir: string, now: Date) {
  mkdirSync(backupDir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  copyFileSync(path, join(backupDir, `${file}-${stamp}.json`));
  const copies = readdirSync(backupDir)
    .filter((name) => name.startsWith(`${file}-`) && name.endsWith(".json"))
    .sort();
  for (const old of copies.slice(0, -MAX_BACKUPS)) rmSync(join(backupDir, old));
}

/**
 * Reads the file as it is on disk, applies `change`, and saves the result only if
 * the whole file is still valid: first a backup, then the new file, then a
 * change_log row. Synchronous, so two saves can't interleave. `scope` is the path
 * of what was edited, so issues come back relative to it.
 */
export function editKnowledgeFile(
  db: Db,
  file: KnowledgeFile,
  change: (raw: unknown) => { value: unknown; scope?: Path },
  { dir = getKnowledgeDir(), backupDir = getBackupDir(), actor = "ui", now = new Date() }: EditOptions = {},
): void {
  const path = join(dir, `${file}.json`);
  let before: unknown;
  try {
    before = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new KnowledgeError(`${path} is missing. Copy ${file}.example.json to ${file}.json first.`);
    }
    throw new KnowledgeError(`${path} is not valid JSON, so it can't be edited here: ${(error as Error).message}`);
  }

  const { value: after, scope = [] } = change(structuredClone(before));
  const result = SCHEMAS[file].safeParse(after);
  if (!result.success) throw new KnowledgeValidationError(toIssues(result.error, scope));

  backUp(path, file, backupDir, now);
  const temp = `${path}.tmp`;
  writeFileSync(temp, `${JSON.stringify(after, null, 2)}\n`);
  renameSync(temp, path);
  db.insert(changeLog).values({ actor, action: `edit_${file}`, before, after }).run();
}

// --- Ids ---

const slug = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/, "") || "item";

/** Every id in the profile, bullets included. Ids must be unique across the file. */
function collectIds(value: unknown, ids = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((child) => collectIds(child, ids));
  else if (isRecord(value)) {
    if (typeof value.id === "string") ids.add(value.id);
    Object.values(value).forEach((child) => collectIds(child, ids));
  }
  return ids;
}

/**
 * Ids of deleted items and bullets, kept in the profile under a note key so they
 * are never given to something else: an old tailored resume still points at them.
 */
const DELETED_IDS = "_deletedIds";

function retireIds(profile: Raw, ids: Iterable<string>) {
  const deleted = Array.isArray(profile[DELETED_IDS]) ? (profile[DELETED_IDS] as unknown[]) : [];
  profile[DELETED_IDS] = [...new Set([...deleted.filter((id) => typeof id === "string"), ...ids])];
}

function takenIds(profile: Raw): Set<string> {
  const ids = collectIds(profile);
  const deleted = profile[DELETED_IDS];
  if (Array.isArray(deleted)) for (const id of deleted) if (typeof id === "string") ids.add(id);
  return ids;
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/** The next "<prefix>-<n>", e.g. "tdsb-5" after "tdsb-4". */
function nextNumberedId(prefix: string, taken: Set<string>): string {
  const pattern = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)$`);
  const highest = Math.max(0, ...[...taken].map((id) => Number(pattern.exec(id)?.[1] ?? 0)));
  const id = `${prefix}-${highest + 1}`;
  taken.add(id);
  return id;
}

/**
 * Keys starting with "_" are my notes: they stay on the item they were on.
 * Array items are matched by id when they have one, otherwise by position.
 */
function keepNotes(old: unknown, next: unknown): unknown {
  if (Array.isArray(next)) {
    if (!Array.isArray(old)) return next;
    return next.map((child, i) => {
      const match =
        isRecord(child) && typeof child.id === "string"
          ? old.find((o) => isRecord(o) && o.id === child.id)
          : old[i];
      return keepNotes(match, child);
    });
  }
  if (!isRecord(next) || !isRecord(old)) return next;
  const notes = Object.entries(old).filter(([key]) => key.startsWith("_"));
  const fields = Object.entries(next).map(([key, child]) => [key, keepNotes(old[key], child)]);
  return Object.fromEntries([...notes, ...fields]);
}

// --- Lists of items with ids ---

const withOptionalId = <T extends z.ZodObject>(schema: T) => schema.extend({ id: z.string().min(1).optional() });
const bulletInput = withOptionalId(bulletSchema);

const ITEM_INPUTS = {
  summaries: withOptionalId(summarySchema),
  awards: withOptionalId(awardSchema),
  education: withOptionalId(educationSchema),
  experience: withOptionalId(experienceSchema).extend({ bullets: z.array(bulletInput) }),
  projects: withOptionalId(projectSchema).extend({ bullets: z.array(bulletInput) }),
};

export const LIST_SECTIONS = ["summaries", "education", "experience", "projects", "awards"] as const;
export type ListSection = (typeof LIST_SECTIONS)[number];

/** The id of a new item, from its name. */
function newItemId(section: ListSection | "stories", item: Raw, taken: Set<string>): string {
  const text = (key: string) => (typeof item[key] === "string" ? (item[key] as string) : "");
  switch (section) {
    case "experience":
      return uniqueId(`exp-${slug(text("company"))}`, taken);
    case "projects":
      return uniqueId(`proj-${slug(text("name"))}`, taken);
    case "education":
      return uniqueId(`edu-${slug(text("school"))}`, taken);
    case "summaries": {
      const [tag] = Array.isArray(item.tags) ? (item.tags as string[]) : [];
      return uniqueId(`sum-${slug(tag ?? "summary")}`, taken);
    }
    case "awards":
      return nextNumberedId("award", taken);
    case "stories":
      return nextNumberedId("story", taken);
  }
}

/**
 * Bullets keep the id they were created with. New ones (no id) get the next
 * number after their siblings, e.g. "tdsb-5". An id the item didn't have is refused.
 */
function assignBulletIds(bullets: { id?: string }[], old: unknown, itemId: string, taken: Set<string>) {
  const oldIds = (Array.isArray(old) ? old : []).flatMap((b) => (isRecord(b) && typeof b.id === "string" ? [b.id] : []));
  const sibling = oldIds.find((id) => /-\d+$/.test(id));
  const prefix = sibling ? sibling.replace(/-\d+$/, "") : itemId.replace(/^(exp|proj)-/, "");
  const seen = new Set<string>();
  const issues: FieldIssue[] = [];
  const result = bullets.map((bullet, i) => {
    if (bullet.id === undefined) return { ...bullet, id: nextNumberedId(prefix, taken) };
    if (!oldIds.includes(bullet.id) || seen.has(bullet.id)) {
      issues.push({ path: `bullets.${i}`, message: "Unknown bullet. Reload the page and try again." });
    }
    seen.add(bullet.id);
    return bullet;
  });
  if (issues.length > 0) throw new KnowledgeValidationError(issues);
  return result;
}

const listAt = (raw: Raw, key: string): unknown[] => {
  const list = raw[key];
  if (list === undefined) return (raw[key] = []) as unknown[];
  if (!Array.isArray(list)) throw new KnowledgeValidationError([{ path: "", message: `"${key}" is not a list in the file` }]);
  return list;
};

const fileRecord = (raw: unknown): Raw => {
  if (!isRecord(raw)) throw new KnowledgeValidationError([{ path: "", message: "The file is not a JSON object" }]);
  return raw;
};

function indexOf(list: unknown[], id: string): number {
  const index = list.findIndex((item) => isRecord(item) && item.id === id);
  if (index < 0) throw new KnowledgeValidationError([{ path: "", message: "This item no longer exists. Reload the page." }]);
  return index;
}

/**
 * Adds the item (no id) or replaces the one with its id. Returns the id.
 * `list` and `taken` belong to the raw file being edited.
 */
function upsert(list: unknown[], item: Raw & { id?: string }, makeId: () => string, prepare: (item: Raw, old: unknown) => Raw) {
  const index = item.id === undefined ? list.length : indexOf(list, item.id);
  const old = list[index];
  const id = item.id ?? makeId();
  list[index] = keepNotes(old, prepare({ ...item, id }, old));
  return { id, index };
}

const move = (list: unknown[], id: string, offset: -1 | 1) => {
  const from = indexOf(list, id);
  const to = from + offset;
  if (to < 0 || to >= list.length) return;
  [list[from], list[to]] = [list[to], list[from]];
};

// --- Profile ---

/** Adds or updates an item of a profile section. Returns its id. */
export function saveProfileItem(db: Db, section: ListSection, input: unknown, options?: EditOptions): string {
  const item = parse(ITEM_INPUTS[section], input) as Raw & { id?: string };
  let id = "";
  editKnowledgeFile(
    db,
    "profile",
    (raw) => {
      const profile = fileRecord(raw);
      const list = listAt(profile, section);
      const taken = takenIds(profile);
      const saved = upsert(
        list,
        item,
        () => newItemId(section, item, taken),
        (next, old) => {
          if (!Array.isArray(next.bullets)) return next;
          const bullets = assignBulletIds(next.bullets, isRecord(old) ? old.bullets : undefined, next.id as string, taken);
          const kept = new Set(bullets.map((b) => b.id));
          retireIds(profile, [...collectIds(isRecord(old) ? old.bullets : [])].filter((id) => !kept.has(id)));
          return { ...next, bullets };
        },
      );
      id = saved.id;
      return { value: profile, scope: [section, saved.index] };
    },
    options,
  );
  return id;
}

export function deleteProfileItem(db: Db, section: ListSection, id: string, options?: EditOptions): void {
  editKnowledgeFile(
    db,
    "profile",
    (raw) => {
      const profile = fileRecord(raw);
      const list = listAt(profile, section);
      const [removed] = list.splice(indexOf(list, id), 1);
      retireIds(profile, collectIds(removed));
      return { value: profile };
    },
    options,
  );
}

export function moveProfileItem(db: Db, section: ListSection, id: string, offset: -1 | 1, options?: EditOptions): void {
  editKnowledgeFile(
    db,
    "profile",
    (raw) => {
      const profile = fileRecord(raw);
      move(listAt(profile, section), id, offset);
      return { value: profile };
    },
    options,
  );
}

/** Replaces a part of the profile that isn't a list of items: basics, languages or skills. */
function saveProfilePart(db: Db, key: "basics" | "languages" | "skills", schema: z.ZodType, input: unknown, options?: EditOptions) {
  const value = parse(schema, input);
  editKnowledgeFile(
    db,
    "profile",
    (raw) => {
      const profile = fileRecord(raw);
      profile[key] = keepNotes(profile[key], value);
      return { value: profile, scope: [key] };
    },
    options,
  );
}

export const saveBasics = (db: Db, basics: unknown, options?: EditOptions) =>
  saveProfilePart(db, "basics", basicsSchema, basics, options);
export const saveLanguages = (db: Db, languages: unknown, options?: EditOptions) =>
  saveProfilePart(db, "languages", z.array(languageSchema), languages, options);
export const saveSkills = (db: Db, skills: unknown, options?: EditOptions) =>
  saveProfilePart(db, "skills", skillsSchema, skills, options);

// --- Answers ---

/** Only the answer changes: the questions and their options are set in the file. */
export function saveAnswer(db: Db, key: string, input: unknown, options?: EditOptions): void {
  const answer = parse(bilingualSchema, input);
  editKnowledgeFile(
    db,
    "answers",
    (raw) => {
      const answers = fileRecord(raw);
      const entry = answers[key];
      if (!isRecord(entry)) throw new KnowledgeValidationError([{ path: "", message: "This question no longer exists. Reload the page." }]);
      entry.answer = answer;
      return { value: answers, scope: [key, "answer"] };
    },
    options,
  );
}

// --- Stories ---

const storiesList = (raw: unknown): unknown[] => {
  if (!Array.isArray(raw)) throw new KnowledgeValidationError([{ path: "", message: "stories.json is not a list" }]);
  return raw;
};

export function saveStory(db: Db, input: unknown, options?: EditOptions): string {
  const story = parse(withOptionalId(storySchema), input) as Raw & { id?: string };
  let id = "";
  editKnowledgeFile(
    db,
    "stories",
    (raw) => {
      const list = storiesList(raw);
      const taken = collectIds(list);
      const saved = upsert(list, story, () => newItemId("stories", story, taken), (next) => next);
      id = saved.id;
      return { value: list, scope: [saved.index] };
    },
    options,
  );
  return id;
}

export function deleteStory(db: Db, id: string, options?: EditOptions): void {
  editKnowledgeFile(
    db,
    "stories",
    (raw) => {
      const list = storiesList(raw);
      list.splice(indexOf(list, id), 1);
      return { value: list };
    },
    options,
  );
}

export function moveStory(db: Db, id: string, offset: -1 | 1, options?: EditOptions): void {
  editKnowledgeFile(
    db,
    "stories",
    (raw) => {
      const list = storiesList(raw);
      move(list, id, offset);
      return { value: list };
    },
    options,
  );
}
