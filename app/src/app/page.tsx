import { SUGGESTIONS } from "@jobpilot/core/chat/suggestions";
import { getProfileNames } from "@/components/profile-name";
import { Chat } from "./chat/chat";

/** A new chat with JobPilot. Today has its own page. */
export default function Home() {
  const name = getProfileNames()?.first;
  return (
    <Chat
      chatId={null}
      initialMessages={[]}
      greeting={name ? `Ready when you are, ${name}` : "Ready when you are"}
      suggestions={SUGGESTIONS}
    />
  );
}
