import { type ChatEvent, sendMessage } from "@jobpilot/core/chat";
import { createChatModel } from "@jobpilot/core/chat/model";
import { getDb } from "@jobpilot/core/db";
import { getSettings } from "@jobpilot/core/settings";
import { z } from "zod";

const bodySchema = z.object({ chatId: z.number().int().positive().optional(), text: z.string() });

/** One event per line, or { type: "error" } when the answer couldn't start. */
export type StreamEvent = ChatEvent | { type: "error"; message: string };

/**
 * Sends a message and streams the answer as JSON lines. Costs money. The answer is
 * saved even if the page is closed while it streams.
 */
export async function POST(request: Request) {
  // Other websites open in the browser must not be able to spend my money.
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Bad request" }, { status: 400 });

  const db = getDb();
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: StreamEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // The page was closed. The answer is still saved.
          open = false;
        }
      };
      try {
        const model = createChatModel(getSettings(db).ai);
        await sendMessage(db, { chatId: body.data.chatId, text: body.data.text, model, onEvent: send });
      } catch (error) {
        const message =
          error instanceof z.ZodError ? (error.issues[0]?.message ?? "Invalid message") : (error as Error).message;
        send({ type: "error", message });
      }
      if (open) controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
