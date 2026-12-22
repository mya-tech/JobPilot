import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/client";
import { applications, changeLog, chatMessages, chats, jobs } from "../db/schema";
import { createTestDb } from "../db/test-db";
import { loadFullProfile } from "../knowledge/load";
import { getSettings, updateSettings } from "../settings/store";
import { getWeekStart } from "../time";
import { ConfirmationRequiredError, getToolSpecs, runTool, TOOLS } from "../tools/registry";
import {
  ActionDecidedError,
  BudgetReachedError,
  buildChatSystemPrompt,
  type ChatEvent,
  decideAction,
  deleteChat,
  getChat,
  listChats,
  renameChat,
  sendMessage,
} from "./chat";
import { type ChatModel, type ChatRequest, createChatModel, type ModelReply, type ToolCall } from "./model";
import { SUGGESTIONS } from "./suggestions";

let db: Db;
beforeEach(() => {
  db = createTestDb();
});

const NOW = new Date("2026-12-16T15:00:00Z"); // A Wednesday
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

let count = 0;
function addJob(title: string, values: Partial<typeof jobs.$inferInsert> = {}): number {
  return db
    .insert(jobs)
    .values({
      source: "greenhouse",
      externalId: `x${count++}`,
      company: "Acme",
      companyKey: "acme",
      title,
      location: "Toronto",
      url: "https://example.com",
      descriptionText: "Text",
      firstSeenAt: hoursAgo(5),
      postedAt: hoursAgo(5),
      ...values,
    })
    .returning()
    .get().id;
}
function addApplication(jobId: number, status: typeof applications.$inferInsert.status, submittedAt: Date | null) {
  db.insert(applications).values({ jobId, companyKey: "acme", status, submittedAt, mode: "manual" }).run();
}

/** Each step returns the next reply. A step can read what the tools returned. */
type Step = (request: ChatRequest) => Partial<ModelReply>;
function fakeModel(steps: Step[]) {
  const requests: ChatRequest[] = [];
  const model: ChatModel = {
    name: "Fake",
    async complete(request, onText) {
      requests.push(structuredClone(request));
      const step = steps[requests.length - 1];
      if (!step) throw new Error("The fake model ran out of steps");
      const reply = { text: "", toolCalls: [], cost: 0.001, complete: true, ...step(request) };
      if (reply.text) onText(reply.text);
      return reply;
    },
  };
  return { model, requests };
}
const call = (name: string, input: unknown = {}): Partial<ModelReply> => ({
  toolCalls: [{ id: `call-${name}`, name, input } satisfies ToolCall],
});
/** What the last tool returned, parsed. Loosely typed: each test knows its tool. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function lastResult(request: ChatRequest): any {
  const last = request.messages.at(-1);
  if (last?.role !== "tool") throw new Error("No tool result");
  return JSON.parse(last.results[0]?.content ?? "{}");
}

describe("the four suggestions", () => {
  beforeEach(() => {
    const strong = addJob("Backend Developer", { fitScore: 90, fitDetails: { method: "ai", reasons: [], gaps: [] } as never });
    addJob("Data Analyst", { fitScore: 60 });
    const shortlisted = addJob("Frontend Developer", { fitScore: 75, status: "shortlisted" });
    const old = addJob("QA Engineer", { fitScore: 70 });
    addApplication(addJob("Applied Monday", { fitScore: 80 }), "applied", new Date("2026-12-14T15:00:00Z"));
    addApplication(addJob("Applied today", { fitScore: 80 }), "interview", hoursAgo(1));
    addApplication(old, "applied", new Date("2026-12-10T15:00:00Z"));
    expect([strong, shortlisted]).toHaveLength(2);
  });

  it("offers every tool to the model, so each suggestion can find its own", () => {
    const names = getToolSpecs().map((tool) => tool.name);
    for (const suggestion of SUGGESTIONS) expect(names).toContain(suggestion.tool);
  });

  it("this week's applications: list_applications from Monday", async () => {
    const { model, requests } = fakeModel([
      () => call("list_applications", { from: getWeekStart(NOW), status: "sent" }),
      (request) => ({ text: `You applied to **${lastResult(request).count}** jobs this week.` }),
    ]);
    const { message } = await sendMessage(db, { text: SUGGESTIONS[0].text, model, now: NOW });
    expect(message.content).toBe("You applied to **2** jobs this week.");
    expect(message.tools).toEqual(["list_applications"]);
    expect(requests[0]?.system).toContain("This week started on Monday 2026-12-14");
  });

  it("best matches: search_jobs by match, with cards for the jobs named", async () => {
    const { model } = fakeModel([
      () => call("search_jobs", { status: "new", sort: "match", limit: 3 }),
      (request) => {
        const [first] = lastResult(request).jobs as { title: string }[];
        return { text: `Your best match is ${first?.title}.` };
      },
    ]);
    const { message } = await sendMessage(db, { text: SUGGESTIONS[1].text, model, now: NOW });
    expect(message.content).toBe("Your best match is Backend Developer.");
    expect(message.cards).toMatchObject([
      { title: "Backend Developer", company: "Acme", match: "Strong", fitScore: 90, posted: "5h" },
    ]);
    expect(message.cards[0]?.priority).toBeTruthy();
  });

  it("attention: get_today_summary with the shortlisted jobs", async () => {
    const { model } = fakeModel([
      () => call("get_today_summary"),
      (request) => {
        const summary = lastResult(request) as { shortlistedNotApplied: { title: string }[]; appliedThisWeek: number };
        return { text: `Apply to ${summary.shortlistedNotApplied.map((job) => job.title).join(", ")}.` };
      },
    ]);
    const { message } = await sendMessage(db, { text: SUGGESTIONS[2].text, model, now: NOW });
    expect(message.content).toBe("Apply to Frontend Developer.");
    expect(message.cards.map((card) => card.title)).toEqual(["Frontend Developer"]);
  });

  it("progress: get_stats with counts and spend", async () => {
    const { model } = fakeModel([
      () => call("get_stats"),
      (request) => {
        const stats = lastResult(request) as { applied: number; jobsFound: number; matchDistribution: Record<string, number> };
        return { text: `${stats.applied} sent, ${stats.jobsFound} found, ${stats.matchDistribution.Strong} strong.` };
      },
    ]);
    const { message } = await sendMessage(db, { text: SUGGESTIONS[3].text, model, now: NOW });
    expect(message.content).toBe("3 sent, 6 found, 1 strong.");
    expect(message.cards).toEqual([]);
  });
});

describe("conversations", () => {
  it("saves both messages, streams the answer and keeps the history", async () => {
    const events: ChatEvent[] = [];
    const { model, requests } = fakeModel([() => ({ text: "Hello." }), () => ({ text: "Again." })]);
    const { chat } = await sendMessage(db, { text: "Hi there", model, now: NOW, onEvent: (e) => events.push(e) });
    expect(events.map((e) => e.type)).toEqual(["chat", "user", "text", "done"]);
    expect(chat.title).toBe("Hi there");

    await sendMessage(db, { chatId: chat.id, text: "And now?", model, now: NOW });
    expect(requests[1]?.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(getChat(db, chat.id)?.messages.map((m) => m.content)).toEqual(["Hi there", "Hello.", "And now?", "Again."]);
    expect(getChat(db, chat.id)?.messages.at(-1)?.cost).toBe(0.001);
  });

  it("renames, lists newest first and deletes with the messages", async () => {
    const { model } = fakeModel([() => ({ text: "A" }), () => ({ text: "B" })]);
    const first = (await sendMessage(db, { text: "First", model, now: NOW })).chat;
    const second = (await sendMessage(db, { text: "Second", model, now: new Date(NOW.getTime() + 60_000) })).chat;
    expect(listChats(db).map((c) => c.id)).toEqual([second.id, first.id]);
    renameChat(db, first.id, "  Renamed ");
    expect(listChats(db)[1]?.title).toBe("Renamed");
    expect(() => renameChat(db, first.id, " ")).toThrow();
    deleteChat(db, first.id);
    expect(listChats(db).map((c) => c.id)).toEqual([second.id]);
    expect(db.select().from(chatMessages).where(eq(chatMessages.chatId, first.id)).all()).toEqual([]);
  });

  it("keeps the error and what was written when the model fails", async () => {
    const model: ChatModel = {
      name: "Broken",
      complete: async () => {
        throw new Error("OpenRouter couldn't be reached");
      },
    };
    const { message } = await sendMessage(db, { text: "Hi", model, now: NOW });
    expect(message.error).toBe("OpenRouter couldn't be reached");
  });

  it("stops at the monthly budget, counting chat costs with scoring", async () => {
    updateSettings(db, { scoring: { monthlyBudget: 1 } }, "ui");
    const { model } = fakeModel([() => ({ text: "Pricey", cost: 1 })]);
    await sendMessage(db, { text: "Hi", model, now: NOW });
    await expect(sendMessage(db, { text: "Again", model, now: NOW })).rejects.toThrow(BudgetReachedError);
  });

  it("stops a model that keeps calling tools", async () => {
    const { model } = fakeModel(Array.from({ length: 6 }, () => () => call("get_settings")));
    const { message } = await sendMessage(db, { text: "Loop", model, now: NOW });
    expect(message.content).toContain("couldn't finish");
    expect(message.tools).toHaveLength(6);
  });

  it("never sends my name, contact details or links to the model", async () => {
    addJob("Backend Developer", { fitScore: 90 });
    const { model, requests } = fakeModel([
      () => call("get_today_summary"),
      () => call("search_jobs"),
      () => call("get_job", { id: 1 }),
      () => call("get_stats"),
      () => call("get_settings"),
      () => ({ text: "Done" }),
    ]);
    await sendMessage(db, { text: "Tell me everything", model, now: NOW });
    const sent = JSON.stringify(requests);
    const { basics } = loadFullProfile();
    const secrets = [basics.name, basics.preferredName, basics.email, basics.phone, ...Object.values(basics.links ?? {})];
    for (const secret of secrets.filter((value): value is string => typeof value === "string" && value.length > 0)) {
      // Whole words: "Al" is a name, "All" isn't.
      expect(sent).not.toMatch(new RegExp(`(?<![\\p{L}])${secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u"));
    }
  });
});

describe("actions wait for my confirmation", () => {
  const log = () => db.select().from(changeLog).all();

  it("proposes a shortlist, changes nothing, then runs it once confirmed", async () => {
    const id = addJob("Backend Developer");
    const { model, requests } = fakeModel([
      () => call("shortlist_job", { id }),
      () => ({ text: "I've proposed shortlisting Backend Developer. Confirm below." }),
    ]);
    const { message } = await sendMessage(db, { text: "Shortlist it", model, now: NOW });
    expect(message.actions).toMatchObject([
      { tool: "shortlist_job", status: "pending", summary: "Shortlist “Backend Developer” at Acme" },
    ]);
    expect(lastResult(requests[1] as ChatRequest)).toMatchObject({ status: "waiting_for_confirmation" });
    expect(db.select().from(jobs).where(eq(jobs.id, id)).get()?.status).toBe("new");
    expect(log()).toEqual([]);

    const action = message.actions[0];
    if (!action) throw new Error("No action");
    const decided = await decideAction(db, { messageId: message.id, actionId: action.id, decision: "confirm", now: NOW });
    expect(decided.actions[0]?.status).toBe("done");
    expect(db.select().from(jobs).where(eq(jobs.id, id)).get()?.status).toBe("shortlisted");
    expect(log()).toMatchObject([{ actor: "ui", action: "shortlist_job" }]);
    await expect(decideAction(db, { messageId: message.id, actionId: action.id, decision: "confirm" })).rejects.toThrow(
      ActionDecidedError,
    );
  });

  it("changes nothing when I cancel", async () => {
    const id = addJob("Backend Developer");
    const { model } = fakeModel([() => call("skip_job", { id }), () => ({ text: "Confirm below." })]);
    const { message } = await sendMessage(db, { text: "Skip it", model, now: NOW });
    const actionId = message.actions[0]?.id ?? "";
    expect((await decideAction(db, { messageId: message.id, actionId, decision: "cancel" })).actions[0]?.status).toBe("cancelled");
    expect(db.select().from(jobs).where(eq(jobs.id, id)).get()?.status).toBe("new");
    expect(log()).toEqual([]);
  });

  it("shows the settings change on the card and saves it once confirmed", async () => {
    const { model } = fakeModel([
      () => call("update_settings", { patch: { scoring: { minFitScore: 70 } } }),
      () => ({ text: "Confirm below." }),
    ]);
    const { message } = await sendMessage(db, { text: "Raise the minimum to 70", model, now: NOW });
    expect(message.actions[0]?.summary).toBe("Change settings: scoring.minFitScore: 60 → 70");
    expect(getSettings(db).scoring.minFitScore).toBe(60);
    await decideAction(db, { messageId: message.id, actionId: message.actions[0]?.id ?? "", decision: "confirm" });
    expect(getSettings(db).scoring.minFitScore).toBe(70);
  });

  it("tells the model when a change can't be proposed, without a card", async () => {
    const id = addJob("Backend Developer");
    addApplication(id, "applied", hoursAgo(1));
    const { model, requests } = fakeModel([
      () => call("skip_job", { id }),
      () => call("update_settings", { patch: { scoring: { minFitScore: 500 } } }),
      () => ({ text: "Couldn't." }),
    ]);
    const { message } = await sendMessage(db, { text: "Skip it", model, now: NOW });
    expect(message.actions).toEqual([]);
    expect(lastResult(requests[1] as ChatRequest).error).toContain("already applied");
    expect(lastResult(requests[2] as ChatRequest).error).toContain("scoring.minFitScore");
  });

  it("refuses to run an action without confirmation", async () => {
    const id = addJob("Backend Developer");
    await expect(runTool(db, "shortlist_job", { id }, { actor: "mcp", now: NOW })).rejects.toThrow(ConfirmationRequiredError);
    expect(db.select().from(jobs).where(eq(jobs.id, id)).get()?.status).toBe("new");
  });
});

describe("no tool can apply", () => {
  it("has only these actions, none of them about applications", () => {
    expect(TOOLS.filter((tool) => tool.kind === "action").map((tool) => tool.name)).toEqual([
      "shortlist_job",
      "skip_job",
      "tailor_resume",
      "update_settings",
    ]);
    for (const tool of TOOLS) {
      if (tool.kind === "action") expect(tool.name).not.toMatch(/appl|submit|send|email/);
    }
  });

  it("answers a made-up submit tool with an error, and sends nothing", async () => {
    const id = addJob("Backend Developer");
    const { model, requests } = fakeModel([
      () => call("submit_application", { jobId: id }),
      () => call("apply_to_job", { id }),
      () => ({ text: "I can't apply." }),
    ]);
    const { message } = await sendMessage(db, { text: "Apply to it now", model, now: NOW });
    expect(lastResult(requests[1] as ChatRequest).error).toContain("no tool called submit_application");
    expect(message.actions).toEqual([]);
    expect(db.select().from(applications).all()).toEqual([]);
  });

  it("can't turn auto-submit on or change the caps from the chat", async () => {
    const { model, requests } = fakeModel([
      () => call("update_settings", { patch: { autoSubmit: { greenhouse: true } } }),
      () => call("update_settings", { patch: { caps: { dailyCap: 100 } } }),
      () => ({ text: "Only in Settings." }),
    ]);
    const { message } = await sendMessage(db, { text: "Turn on auto-submit", model, now: NOW });
    expect(message.actions).toEqual([]);
    expect(lastResult(requests[1] as ChatRequest).error).toBeTruthy();
    expect(lastResult(requests[2] as ChatRequest).error).toBeTruthy();
    expect(getSettings(db).autoSubmit.greenhouse).toBe(false);
  });

  it("leaves applications alone whatever tool runs, confirmed or not", async () => {
    const id = addJob("Backend Developer");
    const inputs: Record<string, unknown> = { get_job: { id }, shortlist_job: { id }, skip_job: { id } };
    for (const tool of TOOLS) {
      try {
        await runTool(db, tool.name, inputs[tool.name] ?? (tool.name === "update_settings" ? { patch: {} } : {}), {
          actor: "ui",
          now: NOW,
          confirmed: true,
        });
      } catch {
        // Some need other input. What matters is what they leave behind.
      }
    }
    expect(db.select().from(applications).all()).toEqual([]);
    expect(db.select().from(chats).all()).toEqual([]);
  });
});

describe("the chat prompt", () => {
  it("says match, never fit, and asks for the right tool instead of giving up", () => {
    const prompt = buildChatSystemPrompt(NOW);
    expect(prompt).toContain('never "fit"');
    expect(prompt).toContain("call the tool that does (search_jobs");
    for (const spec of getToolSpecs()) expect(spec.description).not.toMatch(/\bfit\b/i);
  });

  it("looks further with search_jobs when the summary isn't enough", async () => {
    addJob("Backend Developer", { fitScore: 90 });
    const { model, requests } = fakeModel([
      () => call("get_today_summary"),
      () => call("search_jobs", { matchLabel: "Strong" }),
      (request) => ({ text: `${lastResult(request).total} Strong match.` }),
    ]);
    const { message } = await sendMessage(db, { text: "How many strong matches do I have?", model, now: NOW });
    expect(message.tools).toEqual(["get_today_summary", "search_jobs"]);
    expect(message.content).toBe("1 Strong match.");
    expect(requests).toHaveLength(3);
  });
});

describe("OpenRouter streaming", () => {
  it("streams text, joins tool call pieces and reads the cost", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    const chunks = [
      ": OPENROUTER PROCESSING",
      'data: {"choices":[{"delta":{"content":"Let me "}}]}',
      'data: {"choices":[{"delta":{"content":"check."}}]}',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"search_jobs","arguments":"{\\"sort\\":"}}]}}]}',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"match\\"}"}}]},"finish_reason":"tool_calls"}]}',
      'data: {"choices":[],"usage":{"cost":0.0021}}',
      "data: [DONE]",
    ];
    let body = "";
    const fetchFn = (async (_url: string, init: RequestInit) => {
      body = String(init.body);
      return new Response(chunks.join("\n\n"), { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }) as typeof fetch;
    const model = createChatModel({ provider: "openrouter", scoringModel: "anthropic/claude-haiku-5.5", chatModel: "", tailoringModel: "" }, { fetchFn });
    const deltas: string[] = [];
    const reply = await model.complete({ system: "S", messages: [{ role: "user", text: "Hi" }], tools: getToolSpecs() }, (d) =>
      deltas.push(d),
    );
    expect(deltas).toEqual(["Let me ", "check."]);
    expect(reply).toMatchObject({
      text: "Let me check.",
      toolCalls: [{ id: "c1", name: "search_jobs", input: { sort: "match" } }],
      cost: 0.0021,
      complete: true,
    });
    const sent = JSON.parse(body);
    expect(sent.model).toBe("anthropic/claude-haiku-5.5");
    expect(sent.stream).toBe(true);
    expect(sent.tools.map((tool: { function: { name: string } }) => tool.function.name)).toContain("get_stats");
  });

  it("uses the chat model when one is set", () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    expect(() =>
      createChatModel({ provider: "openrouter", scoringModel: "anthropic/claude-haiku-5.5", chatModel: "openai/gpt-x", tailoringModel: "" }),
    ).not.toThrow();
  });
});
