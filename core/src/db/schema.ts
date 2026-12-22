import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type { FitDetails } from "../scoring/fit";

/** Job boards with a public API. */
export const BOARD_ATS = [
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
  "workable",
  "recruitee",
  "bamboohr",
  "teamtailor",
] as const;
export const ATS = [...BOARD_ATS, "workday", "other"] as const;
export const JOB_SOURCES = [...BOARD_ATS, "workday", "adzuna", "manual"] as const;
/**
 * "skipped" is my own choice. "filtered" (failed the filters) and "too_old" (older
 * than the maximum age) are set by Fetch and set or undone by "Re-apply filters".
 */
export const JOB_STATUSES = ["new", "shortlisted", "skipped", "filtered", "too_old"] as const;
/** Skipped automatically, and hidden unless I ask for them. */
export const AUTO_SKIPPED = ["filtered", "too_old"] as const;
export const APPLICATION_STATUSES = [
  "prepared",
  "dry_run",
  "submitted", // sent by JobPilot
  "manual", // waiting in the manual queue
  "applied", // sent by me
  "interview",
  "offer",
  "rejected",
] as const;
/** The employer has it. These block a second application to the same job. */
export const SENT_STATUSES = ["submitted", "applied", "interview", "offer", "rejected"] as const;
export const RUN_KINDS = ["fetch", "score", "pipeline", "digest"] as const;
export const ACTORS = ["ui", "worker", "mcp"] as const;

/** A moment in time, stored as UTC milliseconds. Use core/time to display it. */
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const createdAt = () =>
  timestamp("created_at")
    .notNull()
    .$defaultFn(() => new Date());

/** Always a single row (id = 1). Read and write it through settings/store.ts. */
export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  data: text("data", { mode: "json" }).$type<unknown>().notNull(),
  updatedAt: timestamp("updated_at").notNull(),
});

export const companies = sqliteTable("companies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Normalized name, used to match jobs to companies. */
  companyKey: text("company_key").notNull().unique(),
  ats: text("ats", { enum: ATS }),
  slug: text("slug"),
  /** Workday only, with its server number: "cibc.wd3". */
  tenant: text("tenant"),
  site: text("site"),
  careersUrl: text("careers_url"),
  boost: real("boost").notNull().default(1),
  lastFetchedAt: timestamp("last_fetched_at"),
  lastError: text("last_error"),
  /** When its job site last answered with a CAPTCHA. */
  blockedAt: timestamp("blocked_at"),
  /** Found by JobPilot from an Adzuna job, not added by me. I can remove it. */
  discoveredAt: timestamp("discovered_at"),
  createdAt: createdAt(),
});

export const BOARD_SEARCH_RESULTS = ["found", "not_found", "removed"] as const;

/**
 * One search per company for its own job board, so it isn't repeated every
 * fetch. "not_found" is tried again after 30 days; "removed" never.
 */
export const boardSearches = sqliteTable("board_searches", {
  companyKey: text("company_key").primaryKey(),
  result: text("result", { enum: BOARD_SEARCH_RESULTS }).notNull(),
  /** The watchlist company it led to, when found. */
  foundKey: text("found_key"),
  checkedAt: timestamp("checked_at").notNull(),
});

export const jobs = sqliteTable(
  "jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source", { enum: JOB_SOURCES }).notNull(),
    externalId: text("external_id").notNull(),
    company: text("company").notNull(),
    companyKey: text("company_key").notNull(),
    title: text("title").notNull(),
    location: text("location"),
    remote: integer("remote", { mode: "boolean" }).notNull().default(false),
    url: text("url").notNull(),
    applyUrl: text("apply_url"),
    descriptionText: text("description_text").notNull(),
    descriptionHtml: text("description_html"),
    /** Text removed by the trap sanitizer, kept for logging only. */
    hiddenText: text("hidden_text"),
    language: text("language"),
    ats: text("ats", { enum: ATS }),
    postedAt: timestamp("posted_at"),
    firstSeenAt: timestamp("first_seen_at")
      .notNull()
      .$defaultFn(() => new Date()),
    /** Set when the same job was already found through another source. */
    duplicateOfId: integer("duplicate_of_id").references((): AnySQLiteColumn => jobs.id),
    /** Set when the job disappears from its board, cleared if it comes back. */
    closedAt: timestamp("closed_at"),
    /** Years of experience asked for. Shown as a gap, not used as a filter. */
    yearsRequired: integer("years_required"),
    status: text("status", { enum: JOB_STATUSES }).notNull().default("new"),
    fitScore: integer("fit_score"),
    fitDetails: text("fit_details", { mode: "json" }).$type<FitDetails>(),
    /** Hash of the description the score is based on. A different one means score again. */
    scoredHash: text("scored_hash"),
    /** Jobs I add by link are kept whatever the filters say. */
    addedByMe: integer("added_by_me", { mode: "boolean" }).notNull().default(false),
    /** I pasted the full description, so a fetch doesn't put the excerpt back. */
    descriptionByMe: integer("description_by_me", { mode: "boolean" }).notNull().default(false),
    /**
     * The employer's page the full description was read from, for an Adzuna job.
     * A fetch then keeps this description and apply link.
     */
    descriptionUrl: text("description_url"),
    /** From Adzuna, in Canadian dollars: yearly, or hourly when small. */
    salaryMin: integer("salary_min"),
    salaryMax: integer("salary_max"),
    /** Adzuna estimated it because the posting didn't say. */
    salaryPredicted: integer("salary_predicted", { mode: "boolean" }),
  },
  (t) => [
    uniqueIndex("jobs_source_external_id").on(t.source, t.externalId),
    index("jobs_company_key").on(t.companyKey),
    index("jobs_first_seen_at").on(t.firstSeenAt),
  ],
);

/** One row per job. It moves through the statuses instead of being duplicated. */
export const applications = sqliteTable(
  "applications",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: integer("job_id")
      .notNull()
      .references(() => jobs.id),
    companyKey: text("company_key").notNull(),
    mode: text("mode", { enum: ["auto", "manual"] }),
    status: text("status", { enum: APPLICATION_STATUSES }).notNull().default("prepared"),
    /** Why it could not be submitted automatically. */
    manualReason: text("manual_reason"),
    submittedAt: timestamp("submitted_at"),
    /** Copy of everything the employer received, frozen at submit time. */
    snapshot: text("snapshot", { mode: "json" }).$type<unknown>(),
    pdfPath: text("pdf_path"),
    createdAt: createdAt(),
  },
  (t) => [
    // "Never apply twice", with the same list as SENT_STATUSES. Covers the statuses after submitting too, otherwise
    // a job that reached "interview" could be applied to again.
    uniqueIndex("applications_one_sent_per_job")
      .on(t.jobId)
      .where(sql`status IN ('submitted', 'applied', 'interview', 'offer', 'rejected')`),
    index("applications_job_id").on(t.jobId),
    index("applications_status").on(t.status),
    index("applications_company_submitted").on(t.companyKey, t.submittedAt),
  ],
);

export const applicationEvents = sqliteTable(
  "application_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    applicationId: integer("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    status: text("status", { enum: APPLICATION_STATUSES }).notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("application_events_application_id").on(t.applicationId)],
);

export const runs = sqliteTable(
  "runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: RUN_KINDS }).notNull(),
    /** The slot this run was due at. Empty when started by hand. */
    scheduledFor: timestamp("scheduled_for"),
    startedAt: timestamp("started_at").notNull(),
    finishedAt: timestamp("finished_at"),
    status: text("status", { enum: ["running", "ok", "failed"] }).notNull(),
    stats: text("stats", { mode: "json" }).$type<unknown>(),
    error: text("error"),
  },
  // A scheduled slot runs once, even if catch-up and cron overlap.
  (t) => [uniqueIndex("runs_kind_scheduled_for").on(t.kind, t.scheduledFor)],
);

export const changeLog = sqliteTable("change_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actor: text("actor", { enum: ACTORS }).notNull(),
  action: text("action").notNull(),
  before: text("before", { mode: "json" }).$type<unknown>(),
  after: text("after", { mode: "json" }).$type<unknown>(),
  createdAt: createdAt(),
});

/** A conversation with JobPilot's assistant, listed under "Recent". */
export const chats = sqliteTable(
  "chats",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    createdAt: createdAt(),
    /** The last message, for the order of "Recent". */
    updatedAt: timestamp("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("chats_updated_at").on(t.updatedAt)],
);

export const CHAT_ROLES = ["user", "assistant"] as const;

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    chatId: integer("chat_id")
      .notNull()
      .references(() => chats.id, { onDelete: "cascade" }),
    role: text("role", { enum: CHAT_ROLES }).notNull(),
    content: text("content").notNull(),
    /** Jobs shown as cards under an answer. See chat/types.ts. */
    cards: text("cards", { mode: "json" }).$type<unknown>(),
    /** Changes the assistant proposed, each waiting for my confirmation. */
    actions: text("actions", { mode: "json" }).$type<unknown>(),
    /** Names of the tools the answer used. */
    tools: text("tools", { mode: "json" }).$type<string[]>(),
    /** Set when the answer failed. */
    error: text("error"),
    /** US dollars. Counted in the monthly budget. */
    cost: real("cost").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("chat_messages_chat_id").on(t.chatId)],
);

export const RESUME_STATUSES = ["ready", "failed"] as const;

/** Every tailored resume, kept for the history of what each employer received. */
export const resumeVersions = sqliteTable(
  "resume_versions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: integer("job_id")
      .notNull()
      .references(() => jobs.id),
    /** "failed": the honesty check didn't pass twice. Nothing to export. */
    status: text("status", { enum: RESUME_STATUSES }).notNull(),
    /** See tailoring/types.ts. Null when it failed. */
    content: text("content", { mode: "json" }).$type<unknown>(),
    /** Why it failed, or why the PDF isn't offered. */
    issues: text("issues", { mode: "json" }).$type<string[]>(),
    /** Only set when the PDF passed the read-back check. */
    pdfPath: text("pdf_path"),
    model: text("model").notNull(),
    /** US dollars, failed attempts included. Counted in the monthly budget. */
    cost: real("cost").notNull().default(0),
    /** The version this one edits. */
    parentId: integer("parent_id"),
    createdAt: createdAt(),
  },
  (t) => [index("resume_versions_job_id").on(t.jobId)],
);
