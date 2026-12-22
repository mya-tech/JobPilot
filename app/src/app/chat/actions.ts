"use server";

import { ActionDecidedError, ChatNotFoundError, decideAction, deleteChat, renameChat } from "@jobpilot/core/chat";
import { getDb } from "@jobpilot/core/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const id = z.number().int().positive();

export async function renameChatAction(chatId: number, title: string): Promise<{ error?: string }> {
  try {
    renameChat(getDb(), id.parse(chatId), title);
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? "Invalid name" };
    if (error instanceof ChatNotFoundError) return { error: error.message };
    throw error;
  }
  revalidatePath("/", "layout");
  return {};
}

export async function deleteChatAction(chatId: number): Promise<void> {
  deleteChat(getDb(), id.parse(chatId));
  revalidatePath("/", "layout");
}

/** My answer on a confirm card. Only this runs an action the assistant proposed. */
export async function decideChatAction(messageId: number, actionId: string, decision: "confirm" | "cancel") {
  try {
    // Tailoring a resume runs here: it can take a minute.
    const message = await decideAction(getDb(), {
      messageId: id.parse(messageId),
      actionId: z.string().parse(actionId),
      decision: z.enum(["confirm", "cancel"]).parse(decision),
    });
    revalidatePath("/", "layout");
    return { message };
  } catch (error) {
    if (error instanceof ActionDecidedError || error instanceof ChatNotFoundError) return { error: error.message };
    throw error;
  }
}
