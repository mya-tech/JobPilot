import { getChat } from "@jobpilot/core/chat";
import { SUGGESTIONS } from "@jobpilot/core/chat/suggestions";
import { getDb } from "@jobpilot/core/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Chat } from "../chat";

type Props = { params: Promise<{ id: string }> };

const load = async ({ params }: Props) => {
  const id = Number((await params).id);
  return Number.isSafeInteger(id) && id > 0 ? getChat(getDb(), id) : null;
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await load(props))?.chat.title ?? "Chat" };
}

export default async function ChatPage(props: Props) {
  const found = await load(props);
  if (!found) notFound();
  // Keyed by chat, so another chat starts with its own state.
  return (
    <Chat
      key={found.chat.id}
      chatId={found.chat.id}
      initialMessages={found.messages}
      greeting="Ready when you are"
      suggestions={SUGGESTIONS}
    />
  );
}
