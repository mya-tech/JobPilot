import type { z } from "zod";
import type { Db } from "../db/client";
import type { ACTORS } from "../db/schema";
import type { MatchLabel, PriorityLevel } from "../scoring/priority";

export type Actor = (typeof ACTORS)[number];

export interface ToolContext {
  /** Who runs it, for the change log: "ui" from the chat, "mcp" from Claude. */
  actor: Actor;
  now: Date;
}

/**
 * One thing the assistant can do, shared by the chat and the MCP server.
 * "read" tools only look. "action" tools change something, and only run once I've
 * confirmed: runTool refuses them otherwise.
 */
export interface ToolDef<S extends z.ZodType> {
  name: string;
  /** Read by the model to pick a tool. */
  description: string;
  input: S;
  kind: "read" | "action";
  /** Async for the slow ones, such as tailoring. */
  run(db: Db, input: z.infer<S>, context: ToolContext): unknown;
  /**
   * For actions: what the confirm card says, e.g. "Shortlist Backend Developer at Acme".
   * Throws an Error with a message for the model when the change can't be made.
   */
  describe?(db: Db, input: z.infer<S>): string;
}

export type Tool = ToolDef<z.ZodType>;

/** A job as the assistant shows it: a compact card that links to its page. */
export interface JobCard {
  id: number;
  title: string;
  company: string;
  location: string | null;
  remote: boolean;
  /** 0–100, null until scored. */
  fitScore: number | null;
  match: MatchLabel | null;
  priority: PriorityLevel | null;
  /** "5h" or "3d" since it was posted, or found when the date isn't known. */
  posted: string;
  status: string;
  /** Set when an application was sent, e.g. "applied" or "interview". */
  applicationStatus: string | null;
  closed: boolean;
}
